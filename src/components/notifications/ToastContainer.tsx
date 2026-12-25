import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { useNotifications } from "../../app/providers/NotificationProvider";
import type { NotificationKind } from "../../types/notifications";

const kindMeta: Record<
  NotificationKind,
  { icon: typeof Info; colorClass: string }
> = {
  success: { icon: CheckCircle2, colorClass: "text-[var(--status-success)]" },
  error: { icon: AlertCircle, colorClass: "text-[var(--status-error)]" },
  warning: { icon: AlertTriangle, colorClass: "text-[var(--status-warning)]" },
  info: { icon: Info, colorClass: "text-[var(--status-info)]" }
};

export function ToastContainer() {
  const { toasts, dismissToast } = useNotifications();

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-20 right-4 z-[60] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 lg:bottom-5 lg:right-5"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const { icon: Icon, colorClass } = kindMeta[toast.kind];
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-lg"
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${colorClass}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--text-primary)] leading-snug">
                  {toast.title}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                  {toast.message}
                </p>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(toast.id)}
                className="shrink-0 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
