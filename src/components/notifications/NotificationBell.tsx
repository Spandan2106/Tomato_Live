import { Bell } from "lucide-react";
import { useNotifications } from "../../app/providers/NotificationProvider";

export function NotificationBell() {
  const { unreadCount, isCenterOpen, setCenterOpen } = useNotifications();

  return (
    <button
      type="button"
      onClick={() => setCenterOpen(!isCenterOpen)}
      aria-label={
        unreadCount > 0
          ? `Open notifications (${unreadCount} unread)`
          : "Open notifications"
      }
      aria-expanded={isCenterOpen}
      className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-transparent text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 cursor-pointer"
    >
      <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
      {unreadCount > 0 ? (
        <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold leading-none text-white tabular-nums">
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>
      ) : null}
    </button>
  );
}
