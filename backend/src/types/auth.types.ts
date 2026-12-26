export type UserRole = "CUSTOMER" | "RIDER" | "ADMIN" | "RESTAURANT";

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  role: "CUSTOMER" | "RIDER";
  maxCapacity?: number;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface JwtPayload {
  userId: string;
  role: UserRole;
}