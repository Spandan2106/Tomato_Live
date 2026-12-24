import { Queue } from "bullmq";
import redisConnection from "../config/redis";
import type { DispatchJobData } from "../types/dispatch/dispatch.types";

export const DISPATCH_QUEUE_NAME = "tomato-dispatch";

const dispatchQueue = new Queue<DispatchJobData>(
  DISPATCH_QUEUE_NAME,
  {
    connection: redisConnection,

    defaultJobOptions: {
      attempts: 5,

      backoff: {
        type: "exponential",
        delay: 1000
      },

      removeOnComplete: {
        age: 86400,
        count: 1000
      },

      removeOnFail: {
        age: 604800
      }
    }
  }
);

export default dispatchQueue;
