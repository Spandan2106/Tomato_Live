import { Check, X } from "lucide-react";
import { ORDER_LIFECYCLE_STEPS, type OrderStatus } from "../../types/orders";
import { ORDER_STATUS_LABELS } from "../../utils/format";
import { cn } from "../../utils/cn";

export function OrderProgressTimeline({ status }: { status: OrderStatus }) {
  if (status === "CANCELLED") {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-4 py-3.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--status-error)]">
          <X className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">Order Cancelled</p>
          <p className="text-xs text-[var(--text-secondary)]">
            This order was cancelled before pickup and any pending dispatch offers or assignments
            were released.
          </p>
        </div>
      </div>
    );
  }

  const currentIdx = ORDER_LIFECYCLE_STEPS.indexOf(status);

  return (
    <ol className="grid grid-cols-1 gap-4 sm:grid-cols-5 sm:gap-2" aria-label="Order progress">
      {ORDER_LIFECYCLE_STEPS.map((step, index) => {
        const completed = currentIdx > index || status === "DELIVERED";
        const active = currentIdx === index && status !== "DELIVERED";

        return (
          <li key={step} className="relative flex sm:flex-col items-center sm:items-start gap-3 sm:gap-2">
            <div className="flex w-auto sm:w-full items-center">
              <div
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums transition-colors",
                  completed
                    ? "border-[var(--status-success)] bg-[var(--status-success)] text-white dark:text-[#0d0e11]"
                    : active
                      ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                      : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                )}
              >
                {completed ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : index + 1}
              </div>
              {index < ORDER_LIFECYCLE_STEPS.length - 1 ? (
                <div
                  aria-hidden="true"
                  className={cn(
                    "hidden sm:block h-px flex-1 mx-2",
                    currentIdx > index ? "bg-[var(--status-success)]" : "bg-[var(--border-subtle)]"
                  )}
                />
              ) : null}
            </div>
            <div className="min-w-0">
              <p
                className={cn(
                  "text-xs font-medium leading-tight",
                  completed || active
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                {ORDER_STATUS_LABELS[step]}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {completed ? "Completed" : active ? "Current stage" : "Pending"}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
