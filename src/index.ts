import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { prisma } from "./db.js";

async function main() {
  const config = loadConfig();
  const app = await buildApp({ prisma, config });
  let stopping = false;

  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await app.close();
    await prisma.$disconnect();
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
  await app.listen({ port: config.PORT, host: config.HOST });
}

main().catch((error: unknown) => {
  console.error("Failed to start fssa-auto-apply API server:", error);
  process.exitCode = 1;
});
