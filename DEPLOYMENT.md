# Local testing and Cloud Run deployment

The repository currently has a Fastify API entry point at `src/index.ts`, which compiles to `dist/index.js`. It does not yet contain a dedicated worker entry point or an `npm test` script. Deploy the worker and run the full Vitest suite only after those are added and the corresponding outbox/RBAC changes are merged.

## Local PostgreSQL and Redis

Start isolated test services:

```bash
docker compose -f docker-compose.test.yml up -d --wait
export DATABASE_URL="postgresql://fssa_test:fssa_test_password@localhost:5433/fssa_auto_apply_test"
export REDIS_URL="redis://localhost:6380"
export AUTH_MODE="static_dev"
```

After the Prisma schema and initial migration are ready, generate the baseline and run the repository's tests:

```bash
npx prisma migrate dev --name init_fssa_engine
npm test
```

The current checkout does not define an `npm test` script; add/configure Vitest as part of the test implementation before relying on this command. Stop and remove the disposable test services when finished:

```bash
docker compose -f docker-compose.test.yml down
```

## Container image

The `Dockerfile` builds the existing TypeScript API and runs it as a non-root user on port `8080`. It also retains the Prisma CLI in the image so a Cloud Run migration job can execute `prisma migrate deploy`. The default command is `node dist/index.js`.

Build and run locally:

```bash
docker build -t fssa-auto-apply:local .
docker run --rm -p 8080:8080 \
  -e DATABASE_URL="$DATABASE_URL" \
  fssa-auto-apply:local
```

There is no `dist/worker.js` in the current repository. Do not deploy the worker command below until the worker entry point and its health/lifecycle behavior exist.

## Google Cloud setup

The following are templates for an operator to run after the code and infrastructure prerequisites are ready. Replace all placeholders; do not commit secret values or put production credentials in shell history. Create each Secret Manager secret and add its version through an approved secure input method.

```bash
export PROJECT_ID="beast-system-511916"
export REGION="us-central1"
export RUNTIME_SA="fssa-runtime@${PROJECT_ID}.iam.gserviceaccount.com"
export CLOUDSQL_INSTANCE="${PROJECT_ID}:${REGION}:INSTANCE_NAME"

gcloud secrets create fssa-database-url --project="$PROJECT_ID" --replication-policy=automatic
gcloud secrets create fssa-redis-url --project="$PROJECT_ID" --replication-policy=automatic
gcloud secrets create beast3-router-hmac-secret --project="$PROJECT_ID" --replication-policy=automatic
gcloud secrets create beast3-relayer-hmac-secret --project="$PROJECT_ID" --replication-policy=automatic
gcloud secrets create fssa-oidc-audience --project="$PROJECT_ID" --replication-policy=automatic
gcloud secrets create fssa-bootstrap-admin-email --project="$PROJECT_ID" --replication-policy=automatic
```

Grant access to only the secrets each runtime needs (for example, grant the API and worker service accounts access to database/Redis and outbound webhook secrets, and grant the API access to the OIDC/bootstrap settings):

```bash
gcloud secrets add-iam-policy-binding fssa-database-url \
  --project="$PROJECT_ID" --member="serviceAccount:${RUNTIME_SA}" \
  --role="roles/secretmanager.secretAccessor"
```

Repeat the binding for the other required secret names. Use identical HMAC secret values in the corresponding sender and receiver services. Configure `DATABASE_URL` for the Cloud SQL connection and `REDIS_URL` for the managed Redis endpoint; if Redis is private, configure the Cloud Run VPC connector/network access.

### Migration job

After merging the schema changes and committing `prisma/migrations/`, build the image and run migrations before serving traffic:

```bash
gcloud run jobs deploy fssa-auto-apply-migrate \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --source=. \
  --service-account="$RUNTIME_SA" \
  --add-cloudsql-instances="$CLOUDSQL_INSTANCE" \
  --set-secrets="DATABASE_URL=fssa-database-url:latest" \
  --command="npx" \
  --args="prisma,migrate,deploy"

gcloud run jobs execute fssa-auto-apply-migrate \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --wait
```

### API service

Deploy only after the relevant environment parsing, OIDC, and outbox code has landed and the required Secret Manager versions exist. Replace the router and relayer URLs with the actual service URLs.

```bash
gcloud run deploy fssa-auto-apply-api \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --source=. \
  --service-account="$RUNTIME_SA" \
  --add-cloudsql-instances="$CLOUDSQL_INSTANCE" \
  --min-instances=1 \
  --max-instances=5 \
  --set-env-vars="NODE_ENV=production,AUTH_MODE=oidc,OIDC_ISSUER=https://accounts.google.com,BEAST3_DIVISION_ROUTER_URL=https://YOUR_ROUTER_URL/api/v1/events/ingress,BEAST3_RELAYER_BRIDGE_URL=https://YOUR_RELAYER_URL/api/v1/anchors/attest" \
  --set-secrets="DATABASE_URL=fssa-database-url:latest,REDIS_URL=fssa-redis-url:latest,BEAST3_ROUTER_HMAC_SECRET=beast3-router-hmac-secret:latest,BEAST3_RELAYER_HMAC_SECRET=beast3-relayer-hmac-secret:latest,OIDC_AUDIENCE=fssa-oidc-audience:latest,BOOTSTRAP_ADMIN_EMAIL=fssa-bootstrap-admin-email:latest"
```

### Worker

The repository does not currently have a worker process. Once one is implemented, deploy its actual compiled entry point and configure it for always-allocated CPU and the required network access. The following command is illustrative only; `dist/worker.js` must exist and the process must meet Cloud Run's service lifecycle/health requirements first:

```bash
gcloud run deploy fssa-auto-apply-worker \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --source=. \
  --service-account="$RUNTIME_SA" \
  --add-cloudsql-instances="$CLOUDSQL_INSTANCE" \
  --min-instances=1 \
  --max-instances=2 \
  --no-cpu-throttling \
  --command="node" \
  --args="dist/worker.js" \
  --set-env-vars="NODE_ENV=production,AUTH_MODE=oidc,OIDC_ISSUER=https://accounts.google.com,BEAST3_DIVISION_ROUTER_URL=https://YOUR_ROUTER_URL/api/v1/events/ingress,BEAST3_RELAYER_BRIDGE_URL=https://YOUR_RELAYER_URL/api/v1/anchors/attest" \
  --set-secrets="DATABASE_URL=fssa-database-url:latest,REDIS_URL=fssa-redis-url:latest,BEAST3_ROUTER_HMAC_SECRET=beast3-router-hmac-secret:latest,BEAST3_RELAYER_HMAC_SECRET=beast3-relayer-hmac-secret:latest,OIDC_AUDIENCE=fssa-oidc-audience:latest,BOOTSTRAP_ADMIN_EMAIL=fssa-bootstrap-admin-email:latest"
```
