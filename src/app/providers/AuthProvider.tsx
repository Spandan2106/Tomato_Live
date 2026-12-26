import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getCurrentUserApi,
  loginApi,
  registerCustomerApi
} from "../../services/api/endpoints";
import { ApiError, setUnauthorizedHandler } from "../../services/api/client";
import { clearStoredToken, getStoredToken, setStoredToken } from "../../utils/storage";
import type { AuthenticatedUser, LoginRequest } from "../../types/auth";
import { useNotifications } from "./NotificationProvider";

interface AuthContextValue {
  user: AuthenticatedUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
  login: (payload: LoginRequest) => Promise<AuthenticatedUser>;
  registerCustomer: (payload: {
    name: string;
    email: string;
    password: string;
  }) => Promise<AuthenticatedUser>;
  logout: (reason?: string) => void;
  refreshUser: () => Promise<AuthenticatedUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const { setActiveUserId, notify } = useNotifications();
  const sessionVersionRef = useRef(0);

  const logout = useCallback(
    (reason?: string) => {
      sessionVersionRef.current += 1;
      clearStoredToken();
      setUser(null);
      setIsLoading(false);
      setActiveUserId(null);
      queryClient.clear();
      if (reason) {
        setSessionExpiredMessage(reason);
      }
    },
    [queryClient, setActiveUserId]
  );

  useEffect(() => {
    setUnauthorizedHandler((rejectedToken) => {
      if (getStoredToken() === rejectedToken) {
        logout("Your session has expired. Please sign in again.");
      }
    });
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  const hydrateUser = useCallback(async () => {
    const sessionVersion = sessionVersionRef.current;
    const token = getStoredToken();
    if (!token) {
      if (sessionVersion !== sessionVersionRef.current) return null;
      queryClient.clear();
      setUser(null);
      setActiveUserId(null);
      setIsLoading(false);
      return null;
    }

    try {
      const response = await getCurrentUserApi();
      if (
        sessionVersion !== sessionVersionRef.current ||
        getStoredToken() !== token
      ) {
        return null;
      }
      setUser(response.data);
      setActiveUserId(response.data.id);
      return response.data;
    } catch (error) {
      if (
        sessionVersion === sessionVersionRef.current &&
        getStoredToken() === token &&
        error instanceof ApiError &&
        (error.status === 401 || error.status === 403)
      ) {
        logout(
          error.status === 401
            ? "Your previous session expired. Please sign in again."
            : undefined
        );
      }
      return null;
    } finally {
      if (sessionVersion === sessionVersionRef.current) {
        setIsLoading(false);
      }
    }
  }, [logout, queryClient, setActiveUserId]);

  useEffect(() => {
    void hydrateUser();
  }, [hydrateUser]);

  const login = useCallback(
    async (payload: LoginRequest) => {
      const response = await loginApi({
        email: payload.email.trim().toLowerCase(),
        password: payload.password
      });
      sessionVersionRef.current += 1;
      queryClient.clear();
      setStoredToken(response.data.accessToken);
      setUser(response.data.user);
      setIsLoading(false);
      setActiveUserId(response.data.user.id);
      setSessionExpiredMessage(null);
      notify({
        kind: "success",
        category: "account",
        title: "Signed in",
        message: `Welcome back, ${response.data.user.name}.`,
        toastOnly: true
      });
      return response.data.user;
    },
    [notify, queryClient, setActiveUserId]
  );

  const registerCustomer = useCallback(
    async (payload: { name: string; email: string; password: string }) => {
      const response = await registerCustomerApi({
        name: payload.name.trim(),
        email: payload.email.trim().toLowerCase(),
        password: payload.password,
        role: "CUSTOMER"
      });
      sessionVersionRef.current += 1;
      queryClient.clear();
      setStoredToken(response.data.accessToken);
      setUser(response.data.user);
      setIsLoading(false);
      setActiveUserId(response.data.user.id);
      setSessionExpiredMessage(null);
      notify({
        kind: "success",
        category: "account",
        title: "Account created",
        message: "Your customer account is ready to place and track orders.",
        dedupeKey: `account-created-${response.data.user.id}`
      });
      return response.data.user;
    },
    [notify, queryClient, setActiveUserId]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      sessionExpiredMessage,
      clearSessionExpiredMessage: () => setSessionExpiredMessage(null),
      login,
      registerCustomer,
      logout,
      refreshUser: hydrateUser
    }),
    [user, isLoading, sessionExpiredMessage, login, registerCustomer, logout, hydrateUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function getDefaultRouteForRole(role: AuthenticatedUser["role"]): string {
  switch (role) {
    case "RIDER":
      return "/rider";
    case "ADMIN":
      return "/admin";
    case "CUSTOMER":
    default:
      return "/customer";
  }
}
