
import "dotenv/config";

import { Worker, Job } from "bullmq";
import redisConnection from "../config/redis";
import {
  DISPATCH_JOB_ATTEMPTS,
  DISPATCH_QUEUE_NAME
} from "../queues/dispatch-name";
import pool from "../config/database";
import type { DispatchJobData } from "../types/dispatch/dispatch.types";
import { dispatchOrder } from "../services/dispatch/dispatch-order.service";
import { persistTerminalDispatchJobFailure } from "../services/dispatch/dispatch-job-failure.service";
import {
  createWorkerShutdown,
  registerWorkerShutdown
} from "./worker-shutdown";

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

  if (!job || job.attemptsMade < (job.opts.attempts ?? DISPATCH_JOB_ATTEMPTS)) {
    return;
  }

  void persistTerminalDispatchJobFailure(job, error).catch((recordError) => {
    console.error(
      `Failed to persist terminal dispatch failure ${job?.id}; publisher will reconcile it:`,
      recordError
    );
  });
});

const shutdown = createWorkerShutdown("dispatch worker", [
  { description: "dispatch worker", run: () => dispatchWorker.close() },
  { description: "Redis connection", run: () => redisConnection.quit() },
  { description: "PostgreSQL pool", run: () => pool.end() }
]);

registerWorkerShutdown(shutdown);
