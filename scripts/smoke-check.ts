const baseUrl = (process.env["SERVICE_URL"] ?? "http://127.0.0.1:3000").replace(/\/+$/, "");

async function checkEndpoint(path: string, expectedStatuses: number[]): Promise<void> {
  const response = await fetch(`${baseUrl}${path}`);
  if (!expectedStatuses.includes(response.status)) {
    throw new Error(`SMOKE_FAILED ${path}: status=${response.status}`);
  }
}

async function main(): Promise<void> {
  await checkEndpoint("/health", [200]);
  await checkEndpoint("/api/v1", [200]);
  await checkEndpoint("/api/v1/actions/transitions", [401, 404]);

  console.log(
    JSON.stringify({
      status: "ok",
      target: baseUrl,
      disclaimer: "Independent BEAST 3.0 development runtime; not an official FSSA service.",
    }),
  );
}

main().catch((err: unknown) => {
  const name = err instanceof Error ? err.name : "UNKNOWN_ERROR";
  console.error(JSON.stringify({ status: "fail", error: name }));
  process.exitCode = 1;
});
