import { Queue } from "bullmq";
import redisConnection from "../config/redis";
import type { DispatchJobData } from "../types/dispatch/dispatch.types";

export default dispatchQueue;
