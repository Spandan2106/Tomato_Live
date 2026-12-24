import { Queue } from "bullmq";
import redisConnection from "../config/redis";
import type { DispatchJobData } from "../types/dispatch/dispatch.types";

export const DISPATCH_QUEUE_NAME = "tomato-dispatch";

const dispatchQueue = new Queue<DispatchJobData>(
export default dispatchQueue;
