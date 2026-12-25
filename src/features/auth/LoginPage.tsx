import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { AuthLayout } from "./AuthLayout";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { InlineAlert } from "../../components/ui/Feedback";
import { getDefaultRouteForRole, useAuth } from "../../app/providers/AuthProvider";
import { ApiError } from "../../services/api/client";
import { validateEmail } from "../../utils/validation";

export function LoginPage() {
  const { login, sessionExpiredMessage, clearSessionExpiredMessage } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    clearSessionExpiredMessage();
    setError(null);

    const emailErr = validateEmail(email);
    const pwErr = password ? null : "Password is required.";
    if (emailErr || pwErr) {
      setFieldErrors({ email: emailErr ?? undefined, password: pwErr ?? undefined });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const user = await login({ email, password });
      const target =
        fromPath && fromPath.startsWith(getDefaultRouteForRole(user.role))
          ? fromPath
          : getDefaultRouteForRole(user.role);
      navigate(target, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError("Too many sign-in attempts. Please wait a few minutes before retrying.");
        } else {
          setError(err.userMessage);
        }
      } else {
        setError("Unable to sign in right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in to Tomato Live"
      subtitle="Access your customer orders, rider dispatch workspace, or operations console."
      footer={
        <>
          New customer?{" "}
          <Link to="/register" className="font-medium text-[var(--accent-text)] hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {sessionExpiredMessage ? (
          <InlineAlert kind="warning" message={sessionExpiredMessage} />
        ) : null}
        {error ? <InlineAlert kind="error" message={error} /> : null}

        <Input
          label="Email address"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          error={fieldErrors.email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={submitting}
        />

        <Input
          label="Password"
          type={showPassword ? "text" : "password"}
          name="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          value={password}
          error={fieldErrors.password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={submitting}
          rightSlot={
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((prev) => !prev)}
              className="rounded-md p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          }
        />

        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Sign in
        </Button>

        <p className="pt-2 text-xs leading-relaxed text-[var(--text-muted)]">
          Rider and administrator accounts are provisioned by operations and cannot be created
          through public sign-up.
        </p>
      </form>
    </AuthLayout>
  );
}
