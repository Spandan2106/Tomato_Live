import { randomUUID } from "node:crypto";
import { PoolClient } from "pg";
import pool from "../config/database";
import { UserRole } from "../types/auth.types";
import { generateAccessToken } from "../utils/jwt.utils";
import { EvaluatorActorsInput } from "../validators/eval-actor.validator";

interface EvaluatorActor {
  id: string;
  token: string;
  capacity?: number;
}

export interface EvaluatorActorsResponse {
  riders: EvaluatorActor[];
  restaurants: EvaluatorActor[];
  customers: EvaluatorActor[];
}

type ActorRole = "RIDER" | "RESTAURANT" | "CUSTOMER";

const createActor = async (
  client: PoolClient,
  role: ActorRole,
  name: string,
  input: EvaluatorActorsInput
): Promise<string> => {
  const id = randomUUID();
  await client.query(
    `INSERT INTO users (id, name, email, role, is_active)
     VALUES ($1, $2, $3, $4, TRUE)`,
    [id, name, `eval-${role.toLowerCase()}-${id}@example.invalid`, role]
  );

  if (role === "RIDER") {
    if (!input.near || input.rider_capacity === undefined) {
      throw new Error("Validated rider coordinates and capacity are required");
    }
    await client.query(
      `INSERT INTO riders (
         id, availability_status, max_capacity, approved,
         latest_latitude, latest_longitude, last_location_at
       )
       VALUES ($1, 'AVAILABLE', $2, TRUE, $3, $4, clock_timestamp())`,
      [id, input.rider_capacity, input.near.lat, input.near.lng]
    );
  }

  return id;
};

const withToken = (id: string, role: UserRole, capacity?: number): EvaluatorActor => ({
  id,
  token: generateAccessToken({ userId: id, role }),
  ...(capacity !== undefined ? { capacity } : {})
});

export const provisionEvaluatorActors = async (
  input: EvaluatorActorsInput
): Promise<EvaluatorActorsResponse> => {
  const client = await pool.connect();
  const riderIds: string[] = [];
  const restaurantIds: string[] = [];
  const customerIds: string[] = [];

  try {
    await client.query("BEGIN");

    for (let index = 0; index < input.riders; index++) {
      riderIds.push(await createActor(
        client,
        "RIDER",
        `Evaluator Rider ${index + 1}`,
        input
      ));
    }
    for (let index = 0; index < input.restaurants; index++) {
      restaurantIds.push(await createActor(
        client,
        "RESTAURANT",
        `Evaluator Restaurant ${index + 1}`,
        input
      ));
    }
    for (let index = 0; index < input.customers; index++) {
      customerIds.push(await createActor(
        client,
        "CUSTOMER",
        `Evaluator Customer ${index + 1}`,
        input
      ));
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  return {
    riders: riderIds.map(id => withToken(id, "RIDER", input.rider_capacity)),
    restaurants: restaurantIds.map(id => withToken(id, "RESTAURANT")),
    customers: customerIds.map(id => withToken(id, "CUSTOMER"))
  };
};
