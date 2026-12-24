import { Queue } from "bullmq";
import IORedis from "ioredis";
import {
  DISPATCH_JOB_ATTEMPTS,
  DISPATCH_QUEUE_NAME
} from "./dispatch-name";
import type { DispatchJobData } from "../types/dispatch/dispatch.types";

const redisUrl = process.env.REDIS_URL;
if (!redisUrl) throw new Error("REDIS_URL is not configured");

// Producers must fail promptly so the outbox can retry later.
export const producerConnection = new IORedis(redisUrl, {
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false
});
producerConnection.on("error", () => console.error("Dispatch producer connection error"));

const dispatchQueue = new Queue<DispatchJobData>(
  DISPATCH_QUEUE_NAME,
  {
    connection: producerConnection,

    defaultJobOptions: {
      attempts: DISPATCH_JOB_ATTEMPTS,

      backoff: {
        type: "exponential",
        delay: 1000
      },

      removeOnComplete: {
        age: 86400,
        count: 1000
      },

      removeOnFail: false
    }
  }
);

export default dispatchQueue;
