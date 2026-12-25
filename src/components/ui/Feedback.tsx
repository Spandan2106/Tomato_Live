import React from "react";
import { AlertCircle, CheckCircle2, Clock, Inbox, RotateCw, Truck, XCircle } from "lucide-react";
import { cn } from "../../utils/cn";
import { Button } from "./Button";
import type { OrderStatus } from "../../types/orders";
import type { ServiceHealthState } from "../../types/health";
import { ORDER_STATUS_LABELS } from "../../utils/format";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-[var(--bg-subtle)]", className)}
      aria-hidden="true"
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center px-6 py-12",
        className
      )}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-muted)]">
        {icon ?? <Inbox className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "Unable to load data",
  message,
  onRetry,
  className
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center text-center px-6 py-10",
        className
      )}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--status-error)]">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">{message}</p>
      {onRetry ? (
        <Button
          variant="secondary"
          size="sm"
          className="mt-4"
          leftIcon={<RotateCw className="h-3.5 w-3.5" />}
          onClick={onRetry}
        >
          Try again
        </Button>
      ) : null}
    </div>
  );
}

/** Clean unboxed semantic status text with icon (no pill boxes) */
export function OrderStatusText({ status, className }: { status: OrderStatus; className?: string }) {
  const label = ORDER_STATUS_LABELS[status] ?? status;

  if (status === "DELIVERED") {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-success)] whitespace-nowrap", className)}>
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (status === "CANCELLED") {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-error)] whitespace-nowrap", className)}>
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (status === "PICKED_UP" || status === "ASSIGNED") {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-info)] whitespace-nowrap", className)}>
        <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-warning)] whitespace-nowrap", className)}>
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function HealthStatusText({ state, className }: { state: ServiceHealthState; className?: string }) {
  if (state === "healthy") {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-success)]", className)}>
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Healthy</span>
      </span>
    );
  }
  if (state === "degraded") {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-warning)]", className)}>
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Degraded</span>
      </span>
    );
  }
  if (state === "unavailable") {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-error)]", className)}>
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Unavailable</span>
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]", className)}>
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Unknown</span>
    </span>
  );
}

export function InlineAlert({
  kind = "info",
  title,
  message,
  action,
  className
}: {
  kind?: "info" | "warning" | "error" | "success";
  title?: string;
  message: string;
  action?: React.ReactNode;
  className?: string;
}) {
  const palette = {
    info: "bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-primary)]",
    warning: "bg-[#fef3c7]/60 border-[#fcd34d]/70 text-[#78350f] dark:bg-[#78350f]/20 dark:border-[#b45309]/40 dark:text-[#fde68a]",
    error: "bg-[#fee2e2]/60 border-[#fca5a5]/70 text-[#7f1d1d] dark:bg-[#7f1d1d]/20 dark:border-[#b91c1c]/40 dark:text-[#fecaca]",
    success: "bg-[#dcfce7]/60 border-[#86efac]/70 text-[#14532d] dark:bg-[#14532d]/20 dark:border-[#15803d]/40 dark:text-[#bbf7d0]"
  }[kind];

  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={cn(
        "flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between rounded-lg border px-4 py-3 text-sm",
        palette,
        className
      )}
    >
      <div className="min-w-0">
        {title ? <p className="font-medium leading-snug">{title}</p> : null}
        <p className={cn("text-xs leading-relaxed opacity-90", title && "mt-0.5")}>{message}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
