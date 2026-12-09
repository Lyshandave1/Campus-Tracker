import { createApp } from "./app.js";
import { initializeSchema } from "./db/init.js";

const rawPort = process.env.PORT;
if (!rawPort) {
  throw new Error(
    "Missing required environment variable: PORT. Configure it in .env."
  );
}

const port = Number(rawPort);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}".`);
}

async function startServer() {
  await initializeSchema();
  const app = createApp();

  app.listen(port, "0.0.0.0", () => {
    console.log(
      `[CampusTrack] Attendance API server running on http://localhost:${port}`
    );
  });
}

startServer().catch((error) => {
  console.error("[CampusTrack] Fatal startup error:", error);
  process.exit(1);
});
