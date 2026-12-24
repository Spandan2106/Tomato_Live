
import "dotenv/config";

import { Worker, Job } from "bullmq";
import redisConnection from "../config/redis";
import { DISPATCH_QUEUE_NAME } from "../queues/dispatch.queue";
import type { DispatchJobData } from "../types/dispatch/dispatch.types";
import {
  prepareOrderForDispatch
} from "../repositories/dispatch/dispatch.repository";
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

    const preparation = await prepareOrderForDispatch(
      orderId,
      jobId,
      attemptNumber
    );

    if (preparation === "ORDER_NOT_FOUND") {
      throw new Error(`Order not found: ${orderId}`);
    }

    if (preparation === "SKIPPED") {
      return { orderId, result: "SKIPPED" };
    }

    const dispatchResult = await dispatchOrder(
      orderId,
      jobId,
      attemptNumber
    );

    return {
      orderId,
      result:
        dispatchResult.offerCount > 0
          ? "OFFERS_CREATED"
          : "NO_RIDER",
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

  process.exit(0);
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
