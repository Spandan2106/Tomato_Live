import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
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

  const logout = useCallback(
    (reason?: string) => {
      clearStoredToken();
      setUser(null);
      setActiveUserId(null);
      queryClient.clear();
      if (reason) {
        setSessionExpiredMessage(reason);
      }
    },
    [queryClient, setActiveUserId]
  );

  useEffect(() => {
    setUnauthorizedHandler(() => {
      const hadToken = Boolean(getStoredToken());
      if (hadToken) {
        logout("Your session has expired. Please sign in again.");
      }
    });
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  const hydrateUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setActiveUserId(null);
      setIsLoading(false);
      return null;
    }

    try {
      const response = await getCurrentUserApi();
      setUser(response.data);
      setActiveUserId(response.data.id);
      return response.data;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        clearStoredToken();
        setUser(null);
        setActiveUserId(null);
        if (error.status === 401) {
          setSessionExpiredMessage("Your previous session expired. Please sign in again.");
        }
      }
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [setActiveUserId]);

  useEffect(() => {
    void hydrateUser();
  }, [hydrateUser]);

  const login = useCallback(
    async (payload: LoginRequest) => {
      const response = await loginApi({
        email: payload.email.trim().toLowerCase(),
        password: payload.password
      });
      setStoredToken(response.data.accessToken);
      setUser(response.data.user);
      setActiveUserId(response.data.user.id);
      setSessionExpiredMessage(null);
      queryClient.clear();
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
      setStoredToken(response.data.accessToken);
      setUser(response.data.user);
      setActiveUserId(response.data.user.id);
      setSessionExpiredMessage(null);
      queryClient.clear();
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
