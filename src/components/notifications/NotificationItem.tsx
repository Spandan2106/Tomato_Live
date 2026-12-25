import { Link } from "react-router-dom";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { AppNotification, NotificationKind } from "../../types/notifications";
import { formatRelativeTime } from "../../utils/format";
import { cn } from "../../utils/cn";

const kindIcons: Record<NotificationKind, { icon: typeof Info; cls: string }> = {
  success: { icon: CheckCircle2, cls: "text-[var(--status-success)]" },
  error: { icon: AlertCircle, cls: "text-[var(--status-error)]" },
  warning: { icon: AlertTriangle, cls: "text-[var(--status-warning)]" },
  info: { icon: Info, cls: "text-[var(--status-info)]" }
};

export function NotificationItem({
  item,
  onRead,
  onNavigate
}: {
  item: AppNotification;
  onRead: (id: string) => void;
  onNavigate?: () => void;
}) {
  const { icon: Icon, cls } = kindIcons[item.kind];

  return (
    <div
      className={cn(
        "flex items-start gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5 transition-colors",
        !item.read ? "bg-[var(--accent-soft)]/50" : "bg-transparent hover:bg-[var(--bg-subtle)]/50"
      )}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", cls)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium text-[var(--text-primary)] leading-snug">
            {item.title}
          </p>
          <span className="shrink-0 text-[11px] text-[var(--text-muted)] tabular-nums">
            {formatRelativeTime(item.createdAt)}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">{item.message}</p>
        <div className="mt-2 flex items-center gap-3">
          {item.actionHref ? (
            <Link
              to={item.actionHref}
              onClick={() => {
                onRead(item.id);
                onNavigate?.();
              }}
              className="text-xs font-medium text-[var(--accent-text)] hover:underline"
            >
              {item.actionLabel ?? "View details"}
            </Link>
          ) : null}
          {!item.read ? (
            <button
              type="button"
              onClick={() => onRead(item.id)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Mark as read
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
