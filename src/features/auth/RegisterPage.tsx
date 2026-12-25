import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { AuthLayout } from "./AuthLayout";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { InlineAlert } from "../../components/ui/Feedback";
import { useAuth } from "../../app/providers/AuthProvider";
import { ApiError } from "../../services/api/client";
import { validateEmail, validatePassword } from "../../utils/validation";

export function RegisterPage() {
  const { registerCustomer } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
  }>({});

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const nextErrors: typeof fieldErrors = {};
    if (!name.trim()) {
      nextErrors.name = "Full name is required.";
    } else if (name.trim().length > 120) {
      nextErrors.name = "Name must not exceed 120 characters.";
    }

    const emailErr = validateEmail(email);
    if (emailErr) nextErrors.email = emailErr;

    const pwErr = validatePassword(password);
    if (pwErr) nextErrors.password = pwErr;

    if (confirmPassword !== password) {
      nextErrors.confirmPassword = "Passwords do not match.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await registerCustomer({ name, email, password });
      navigate("/customer", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError("Too many registration attempts. Please try again later.");
        } else {
          setError(err.userMessage);
        }
      } else {
        setError("Unable to create your account right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create a customer account"
      subtitle="Public registration creates customer accounts only. Riders and administrators are provisioned by your operations team."
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-[var(--accent-text)] hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? <InlineAlert kind="error" message={error} /> : null}

        <Input
          label="Full name"
          type="text"
          name="name"
          autoComplete="name"
          placeholder="Jordan Patel"
          value={name}
          error={fieldErrors.name}
          onChange={(e) => setName(e.target.value)}
          disabled={submitting}
        />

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
          autoComplete="new-password"
          placeholder="At least 8 characters"
          hint="8 characters minimum, up to 72 UTF-8 bytes."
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

        <Input
          label="Confirm password"
          type={showPassword ? "text" : "password"}
          name="confirmPassword"
          autoComplete="new-password"
          placeholder="Re-enter your password"
          value={confirmPassword}
          error={fieldErrors.confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          disabled={submitting}
        />

        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Create customer account
        </Button>
      </form>
    </AuthLayout>
  );
}
