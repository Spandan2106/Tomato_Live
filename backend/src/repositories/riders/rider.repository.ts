import { PoolClient } from "pg";
import pool from "../../config/database";
import { UpdateRiderLocationInput } from "../../types/riders/rider.types";

export type SaveRiderLocationResult =
  | "UPDATED"
  | "RIDER_NOT_FOUND"
  | "STALE_LOCATION";

export const saveRiderLocation = async (
  riderId: string,
  input: UpdateRiderLocationInput
): Promise<SaveRiderLocationResult> => {
  const client: PoolClient = await pool.connect();

  try {
    await client.query("BEGIN");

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
      const riderResult = await client.query(
        "SELECT id FROM riders WHERE id = $1",
        [riderId]
      );

      await client.query("ROLLBACK");

      return riderResult.rowCount === 0
        ? "RIDER_NOT_FOUND"
        : "STALE_LOCATION";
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

    return "UPDATED";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
