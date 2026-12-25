
import { Router } from "express";
import pool from "../config/database";
import redisConnection from "../config/redis";

const router = Router();

router.get("/db", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT NOW() AS database_time, current_database() AS database_name"
    );

    res.status(200).json({
      success: true,
      message: "PostgreSQL connection successful",
      database: result.rows[0].database_name,
      databaseTime: result.rows[0].database_time
    });
  } catch (error) {
    console.error("Database health check failed:", error);

    res.status(503).json({
      success: false,
      message: "PostgreSQL connection failed"
    });
  }
});

router.get("/ready", async (req, res) => {
  const [database, redis] = await Promise.allSettled([
    pool.query("SELECT 1"),
    redisConnection.ping()
  ]);
  const dependencies = {
    postgres: database.status === "fulfilled" ? "ok" : "unavailable",
    redis: redis.status === "fulfilled" ? "ok" : "unavailable"
  };
  const ready = database.status === "fulfilled" && redis.status === "fulfilled";

  if (!ready) {
    console.error("Readiness check failed:", dependencies);
  }

  res.status(ready ? 200 : 503).json({
    success: ready,
    dependencies
  });
});

export default router;
