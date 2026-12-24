import "dotenv/config";

import { publishPendingOutboxEvents } from "../services/dispatch/outbox-publisher.service";
import dispatchQueue, { producerConnection } from "../queues/dispatch.queue";
import pool from "../config/database";

const POLL_INTERVAL_MS = 2000;

let isRunning = true;
let isPublishing = false;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const runPublisher = async (): Promise<void> => {
  while (isRunning) {
    if (!isPublishing) {
      isPublishing = true;

      try {
        await publishPendingOutboxEvents();
      } catch (error) {
        console.error("Outbox publisher error:", error);
      } finally {
        isPublishing = false;
      }
    }

    await sleep(POLL_INTERVAL_MS);
  }
};

const shutdown = async (): Promise<void> => {
  console.log("Shutting down outbox publisher...");

  isRunning = false;

  while (isPublishing) {
    await sleep(100);
  }

  await dispatchQueue.close();
  producerConnection.disconnect();
  await pool.end();

  console.log("Outbox publisher stopped.");
  process.exit(0);
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

runPublisher().catch((error) => {
  console.error("Publisher process failed:", error);
  process.exit(1);
});
