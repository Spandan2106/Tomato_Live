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
