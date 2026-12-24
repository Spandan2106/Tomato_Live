
import "dotenv/config";

import { Worker, Job } from "bullmq";
import redisConnection from "../config/redis";
import { DISPATCH_QUEUE_NAME } from "../queues/dispatch-name";
import pool from "../config/database";
import type { DispatchJobData } from "../types/dispatch/dispatch.types";
import { dispatchOrder } from "../services/dispatch/dispatch-order.service";

const dispatchWorker = new Worker<DispatchJobData>(
  DISPATCH_QUEUE_NAME,
  async (job: Job<DispatchJobData>) => {
    const { outboxId, orderId } = job.data;

    if (!outboxId || !orderId) {
      throw new Error("Invalid dispatch job data");
    }

    const jobId = String(job.id);
    const attemptNumber = job.attemptsMade + 1;

    console.log(`Processing order ${orderId}`);

    const dispatchResult = await dispatchOrder(
      orderId,
      jobId,
      attemptNumber
    );

    return {
      orderId,
      result: dispatchResult.result,
      offerCount: dispatchResult.offerCount
    };
  },
  {
    connection: redisConnection,
    concurrency: 10
  }
);

dispatchWorker.on("completed", (job, result) => {
  console.log(`Dispatch job completed: ${job?.id}`, result);
});

dispatchWorker.on("failed", (job, error) => {
  console.error(`Dispatch job failed: ${job?.id}`, error.message);
});

const shutdown = async (): Promise<void> => {
  console.log("Shutting down dispatch worker...");

  await dispatchWorker.close();
  await redisConnection.quit();
  await pool.end();

  process.exit(0);
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
