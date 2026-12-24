import "dotenv/config";
import pool from "../config/database";

import {
  expireOffersAndScheduleRedispatch,
  recoverStaleDispatchAttempts
} from "../repositories/dispatch/offer-expiration.repository";
import {
  createWorkerShutdown,
  registerWorkerShutdown
} from "./worker-shutdown";

const POLL_INTERVAL_MS = 2000;

let isRunning = true;
let isProcessing = false;

const sleep = (ms: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, ms));

const runExpirationWorker = async (): Promise<void> => {
  console.log("Offer expiration worker started");

  while (isRunning) {
    if (!isProcessing) {
      isProcessing = true;

      try {
        const scheduled =
          await expireOffersAndScheduleRedispatch();
        await recoverStaleDispatchAttempts();

        if (scheduled > 0) {
          console.log(
            `Scheduled ${scheduled} redispatch event(s)`
          );
        }
      } catch (error) {
        console.error("Offer expiration worker error:", error);
      } finally {
        isProcessing = false;
      }
    }

    await sleep(POLL_INTERVAL_MS);
  }
};

const shutdown = createWorkerShutdown("offer expiration worker", [
  {
    description: "expiration loop",
    run: async () => {
      isRunning = false;
      while (isProcessing) {
        await sleep(100);
      }
    }
  },
  { description: "PostgreSQL pool", run: () => pool.end() }
]);

registerWorkerShutdown(shutdown);

runExpirationWorker().catch(error => {
  console.error("Expiration worker failed:", error);
  process.exit(1);
});
