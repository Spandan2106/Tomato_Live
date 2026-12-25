import { Link } from "react-router-dom";
import { ShieldAlert, Compass } from "lucide-react";
import { getDefaultRouteForRole, useAuth } from "../../app/providers/AuthProvider";
import { Button } from "../../components/ui/Button";

export function ForbiddenPage() {
  const { user, logout } = useAuth();
  const homePath = user ? getDefaultRouteForRole(user.role) : "/login";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-6 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--status-error)]">
        <ShieldAlert className="h-6 w-6" aria-hidden="true" />
      </div>
      <p className="font-mono text-xs font-medium text-[var(--text-muted)]">HTTP 403</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
        Access denied
      </h1>
      <p className="mt-2 max-w-md text-sm text-[var(--text-secondary)]">
        Your account ({user?.role ?? "unknown"}) does not have permission to open this workspace.
        All role permissions are enforced by the Tomato Live API.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link to={homePath}>
          <Button>Return to workspace</Button>
        </Link>
        <Button variant="secondary" onClick={() => logout()}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const { user } = useAuth();
  const homePath = user ? getDefaultRouteForRole(user.role) : "/login";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-6 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-muted)]">
        <Compass className="h-6 w-6" aria-hidden="true" />
      </div>
      <p className="font-mono text-xs font-medium text-[var(--text-muted)]">HTTP 404</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
        Page not found
      </h1>
      <p className="mt-2 max-w-md text-sm text-[var(--text-secondary)]">
        The address you opened does not match an available page in Tomato Live.
      </p>
      <Link to={homePath} className="mt-6">
        <Button>Go back home</Button>
      </Link>
    </div>
  );
}
