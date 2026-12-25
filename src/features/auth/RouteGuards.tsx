import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { getDefaultRouteForRole, useAuth } from "../../app/providers/AuthProvider";
import type { UserRole } from "../../types/auth";
import { ForbiddenPage } from "./StatusPages";

function FullscreenLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
      <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" aria-hidden="true" />
      <p className="text-sm">Verifying session…</p>
    </div>
  );
}

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <FullscreenLoader />;
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  return <>{children}</>;
}

export function RoleGuard({
  allowedRoles,
  children
}: {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}) {
  const { user, isLoading, isAuthenticated } = useAuth();
  const location = useLocation();

  if (isLoading) return <FullscreenLoader />;
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  if (!allowedRoles.includes(user.role)) {
    return <ForbiddenPage />;
  }
  return <>{children}</>;
}

export function GuestOnlyGuard({ children }: { children: React.ReactNode }) {
  const { user, isLoading, isAuthenticated } = useAuth();

  if (isLoading) return <FullscreenLoader />;
  if (isAuthenticated && user) {
    return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
  }
  return <>{children}</>;
}
