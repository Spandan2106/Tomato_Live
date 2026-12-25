export type UserRole = "CUSTOMER" | "RIDER" | "ADMIN";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  is_active?: boolean;
  created_at?: string;
}

export interface AuthPayload {
  user: AuthenticatedUser;
  accessToken: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterCustomerRequest {
  name: string;
  email: string;
  password: string;
  role: "CUSTOMER";
}

export interface ApiEnvelope<T> {
  success: boolean;
  message?: string;
  data: T;
}
