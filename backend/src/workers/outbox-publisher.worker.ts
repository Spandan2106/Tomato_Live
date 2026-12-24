import "dotenv/config";

import { publishPendingOutboxEvents } from "../services/dispatch/outbox-publisher.service";
import dispatchQueue, { producerConnection } from "../queues/dispatch.queue";
import pool from "../config/database";
import {
  createWorkerShutdown,
  registerWorkerShutdown
} from "./worker-shutdown";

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

const shutdown = createWorkerShutdown("outbox publisher", [
  {
    description: "publisher loop",
    run: async () => {
      isRunning = false;
      while (isPublishing) {
        await sleep(100);
      }
    }
  },
  { description: "dispatch queue", run: () => dispatchQueue.close() },
  { description: "producer Redis connection", run: () => producerConnection.disconnect() },
  { description: "PostgreSQL pool", run: () => pool.end() }
]);

registerWorkerShutdown(shutdown);

runPublisher().catch((error) => {
  console.error("Publisher process failed:", error);
  process.exit(1);
});
