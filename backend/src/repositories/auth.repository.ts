
        data.passwordHash
      ]
    );

    if (data.role === "RIDER") {
      await client.query(
        `INSERT INTO riders (id, max_capacity)
         VALUES ($1, $2)`,
        [userId, data.maxCapacity]
      );
    }

    await client.query("COMMIT");

    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

export const findUserByEmail = async (
  email: string
): Promise<UserRecord | undefined> => {
  const result = await pool.query(
    `SELECT id, name, email, role, password_hash, is_active
     FROM users
     WHERE LOWER(email) = LOWER($1)
     LIMIT 1`,
    [email]
  );

  return result.rows[0];
};
