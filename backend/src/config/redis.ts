import IORedis from "ioredis";

const redisUrl = process.env.REDIS_URL;

if (!redisUrl) {
  throw new Error("REDIS_URL is not configured");
}

const redisConnection = new IORedis(redisUrl, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true
});

redisConnection.on("connect", () => {
  console.log("Redis connection established");
});

redisConnection.on("error", (error) => {
  console.error("Redis connection error:", error.message);
});

export default redisConnection;
