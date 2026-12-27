import { PoolClient } from "pg";
import pool from "../../config/database";
import { UpdateRiderLocationInput } from "../../types/riders/rider.types";
import { scheduleOrdersForAvailableRider } from "../dispatch/redispatch.repository";
import { RIDER_LOCATION_FRESHNESS_SECONDS } from "../../constants/rider-location";

export type SaveRiderLocationResult =
  | "UPDATED"
  | "RIDER_NOT_FOUND"
  | "STALE_LOCATION";

export const saveRiderLocation = async (
  riderId: string,
  input: UpdateRiderLocationInput
): Promise<SaveRiderLocationResult> => {
  const client: PoolClient = await pool.connect();
  let transactionCommitted = false;

  try {
    await client.query("BEGIN");

    const riderState = await client.query(
      `SELECT availability_status
       FROM riders
       WHERE id = $1
       FOR UPDATE`,
      [riderId]
    );

    if (riderState.rowCount === 0) {
      await client.query("ROLLBACK");
      return "RIDER_NOT_FOUND";
    }

    const updateResult = await client.query(
      `UPDATE riders
       SET latest_latitude = $1,
           latest_longitude = $2,
           last_location_at = $3
       WHERE id = $4
         AND (
           last_location_at IS NULL
           OR last_location_at < $3
         )
       RETURNING id`,
      [
        input.latitude,
        input.longitude,
        input.recordedAt,
        riderId
      ]
    );

    if (updateResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "STALE_LOCATION";
    }

    await client.query(
      `INSERT INTO rider_locations
       (rider_id, latitude, longitude, recorded_at)
       VALUES ($1, $2, $3, $4)`,
      [
        riderId,
        input.latitude,
        input.longitude,
        input.recordedAt
      ]
    );

    await client.query("COMMIT");
    transactionCommitted = true;

    if (riderState.rows[0].availability_status === "AVAILABLE") {
      const dispatchClient = await pool.connect();
      try {
        await scheduleOrdersForAvailableRider(dispatchClient, riderId);
      } finally {
        dispatchClient.release();
      }
    }

    return "UPDATED";
  } catch (error) {
    if (!transactionCommitted) {
      await client.query("ROLLBACK");
    }
    throw error;
  } finally {
    client.release();
  }
};

// this function updates the availability status of a rider. It checks if the rider exists and if they have any active assignments before allowing the status change. If the rider does not exist, it returns "RIDER_NOT_FOUND". If the rider has active assignments, it returns "ACTIVE_ASSIGNMENT_EXISTS". If the update is successful, it returns "UPDATED".

export type UpdateRiderAvailabilityResult =
  | "UPDATED"
  | "RIDER_NOT_FOUND"
  | "CAPACITY_FULL"
  | "LOCATION_REQUIRED"
  | "ACTIVE_ASSIGNMENT_EXISTS";

export const updateRiderAvailability = async (
  riderId: string,
  status: "AVAILABLE" | "OFFLINE"
): Promise<UpdateRiderAvailabilityResult> => {
  const client: PoolClient = await pool.connect();
  let transactionCommitted = false;

  try {
    await client.query("BEGIN");

    const riderResult = await client.query(
      `SELECT id, current_load, max_capacity, availability_status,
              latest_latitude, latest_longitude,
              (
                latest_latitude IS NOT NULL
                AND latest_longitude IS NOT NULL
                AND last_location_at >= clock_timestamp() - (${RIDER_LOCATION_FRESHNESS_SECONDS} * INTERVAL '1 second')
              ) AS location_fresh
       FROM riders
       WHERE id = $1
       FOR UPDATE`,
      [riderId]
    );

    if (riderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "RIDER_NOT_FOUND";
    }

    if (status === "AVAILABLE" &&
        Number(riderResult.rows[0].current_load) >= Number(riderResult.rows[0].max_capacity)) {
      await client.query("ROLLBACK");
      return "CAPACITY_FULL";
    }

    if (status === "AVAILABLE" && !riderResult.rows[0].location_fresh) {
      await client.query("ROLLBACK");
      return "LOCATION_REQUIRED";
    }

    if (status === "OFFLINE") {
      const activeAssignment = await client.query(
        `SELECT id
         FROM assignments
         WHERE rider_id = $1
           AND status = 'ACTIVE'
         LIMIT 1`,
        [riderId]
      );

      const currentLoad = Number(riderResult.rows[0].current_load);

      if (activeAssignment.rowCount! > 0 || currentLoad > 0) {
        await client.query("ROLLBACK");
        return "ACTIVE_ASSIGNMENT_EXISTS";
      }
    }

    await client.query(
      `UPDATE riders
       SET availability_status = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [status, riderId]
    );

    await client.query("COMMIT");
    transactionCommitted = true;

    if (status === "AVAILABLE") {
      const dispatchClient = await pool.connect();
      try {
        await scheduleOrdersForAvailableRider(dispatchClient, riderId);
      } finally {
        dispatchClient.release();
      }
    }

    return "UPDATED";
  } catch (error) {
    if (!transactionCommitted) {
      await client.query("ROLLBACK");
    }
    throw error;
  } finally {
    client.release();
  }
};

export type UpdateRiderCapacityResult =
  | "UPDATED"
  | "RIDER_NOT_FOUND"
  | "CAPACITY_BELOW_CURRENT_LOAD";

export const updateRiderCapacity = async (
  riderId: string,
  maxCapacity: number
): Promise<UpdateRiderCapacityResult> => {
  const client: PoolClient = await pool.connect();

  try {
    await client.query("BEGIN");

    const riderResult = await client.query(
      `SELECT current_load
       FROM riders
       WHERE id = $1
       FOR UPDATE`,
      [riderId]
    );

    if (riderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "RIDER_NOT_FOUND";
    }

    const currentLoad = Number(riderResult.rows[0].current_load);

    if (maxCapacity < currentLoad) {
      await client.query("ROLLBACK");
      return "CAPACITY_BELOW_CURRENT_LOAD";
    }

    await client.query(
      `UPDATE riders
       SET max_capacity = $1,
           availability_status = CASE
             WHEN availability_status = 'BUSY' AND current_load < $1 THEN 'AVAILABLE'
             WHEN availability_status = 'AVAILABLE' AND current_load >= $1 THEN 'BUSY'
             ELSE availability_status END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [maxCapacity, riderId]
    );

    await client.query("COMMIT");

    return "UPDATED";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
