import pool from "../../config/database";

export interface OutboxEvent {
  id: string;
