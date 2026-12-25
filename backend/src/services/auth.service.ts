
import {
  RegisterInput,
  LoginInput,
  AuthenticatedUser
} from "../types/auth.types";

import {
  createUser,
  findUserByEmail
} from "../repositories/auth.repository";

import {
  hashPassword,
  comparePassword
} from "../utils/password.utils";

import { generateAccessToken } from "../utils/jwt.utils";

export class AuthServiceError extends Error {
  constructor(
    message: string,
    public statusCode: number
  ) {
    super(message);
    this.name = "AuthServiceError";
  }
}

export const registerUser = async (input: RegisterInput) => {
  const name = input.name?.trim();
  const email = input.email?.trim().toLowerCase();
  const password = input.password;

  if (!name || !email || !password) {
    throw new AuthServiceError("All required fields must be provided", 400);
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AuthServiceError("Invalid email address", 400);
  }

  if (password.length < 8) {
    throw new AuthServiceError(
      "Password must contain at least 8 characters",
      400
    );
  }

  if (!["CUSTOMER", "RIDER"].includes(input.role)) {
    throw new AuthServiceError("Invalid registration role", 400);
  }

  if (
    input.role === "RIDER" &&
    (!Number.isFinite(input.maxCapacity) || (input.maxCapacity ?? 0) <= 0)
  ) {
    throw new AuthServiceError(
      "Rider maxCapacity must be greater than zero",
      400
      "Public registration is limited to customer accounts",
      403
    );
  }

  const passwordHash = await hashPassword(password);

  const user = await createUser({
    name,
    email,
    passwordHash,
    role: input.role,
    maxCapacity: input.maxCapacity
  });

  const accessToken = generateAccessToken({
    userId: user.id,
    role: user.role
  });

  return {
    user,
    accessToken
  };
};

export const loginUser = async (input: LoginInput) => {
  const email = input.email?.trim().toLowerCase();
  const password = input.password;

  if (!email || !password) {
    throw new AuthServiceError(
      "Email and password are required",
      400
    );
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new AuthServiceError("Invalid email or password", 401);
  }

  const user = await findUserByEmail(email);

  if (!user || !user.is_active || !user.password_hash) {
    throw new AuthServiceError("Invalid email or password", 401);
  }

  const passwordMatches = await comparePassword(
    password,
    user.password_hash
  );

  if (!passwordMatches) {
    throw new AuthServiceError("Invalid email or password", 401);
  }

  const authenticatedUser: AuthenticatedUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role
  };

  const accessToken = generateAccessToken({
    userId: user.id,
    role: user.role
  });

  return {
    user: authenticatedUser,
    accessToken
  };
};
