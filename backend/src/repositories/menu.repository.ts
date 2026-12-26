import pool from "../config/database";

export const getAvailableMenuItems = async () => {
  const result = await pool.query(
    `SELECT id, name, description, price, capacity_units
     FROM menu_items WHERE is_available ORDER BY name, id`
  );
  return result.rows.map(row => ({
    id: row.id, name: row.name, description: row.description,
    price: Number(row.price), capacityUnits: Number(row.capacity_units)
  }));
};
