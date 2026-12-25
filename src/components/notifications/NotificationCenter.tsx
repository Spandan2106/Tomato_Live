import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BellOff, CheckCheck, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useNotifications } from "../../app/providers/NotificationProvider";
import { NotificationItem } from "./NotificationItem";
import { NotificationSettings } from "./NotificationSettings";
import { EmptyState } from "../ui/Feedback";
import { Button } from "../ui/Button";

export function NotificationCenter() {
  const {
    notifications,
    unreadCount,
    isCenterOpen,
    setCenterOpen,
    markAsRead,
    markAllAsRead,
    clearNotifications
  } = useNotifications();
  const [tab, setTab] = useState<"history" | "settings">("history");

  useEffect(() => {
    if (!isCenterOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCenterOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isCenterOpen, setCenterOpen]);

  return (
    <AnimatePresence>
      {isCenterOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Notification center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setCenterOpen(false)}
            className="absolute inset-0 bg-black/40 backdrop-blur-[1px]"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Notifications
                </h2>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                  {unreadCount} unread · Event-backed local history
                </p>
              </div>
              <button
                type="button"
                aria-label="Close notifications"
                onClick={() => setCenterOpen(false)}
                className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-2">
              <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
                <button
                  type="button"
                  onClick={() => setTab("history")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    tab === "history"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  History
                </button>
                <button
                  type="button"
                  onClick={() => setTab("settings")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    tab === "settings"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Preferences</span>
                </button>
              </div>

              {tab === "history" && notifications.length > 0 ? (
                <div className="flex items-center gap-1">
                  {unreadCount > 0 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<CheckCheck className="h-3.5 w-3.5" />}
                      onClick={markAllAsRead}
                    >
                      Read all
                    </Button>
                  ) : null}
                  <button
                    type="button"
                    title="Clear notification history"
                    aria-label="Clear notification history"
                    onClick={clearNotifications}
                    className="rounded-md p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--status-error)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}
            </div>

            <div className="flex-1 overflow-y-auto">
              {tab === "settings" ? (
                <NotificationSettings />
              ) : notifications.length === 0 ? (
                <EmptyState
                  icon={<BellOff className="h-5 w-5" />}
                  title="No notifications yet"
                  description="Updates from real order events, rider assignments, and tracking transitions will appear here."
                />
              ) : (
                <div>
                  {notifications.map((item) => (
                    <NotificationItem
                      key={item.id}
                      item={item}
                      onRead={markAsRead}
                      onNavigate={() => setCenterOpen(false)}
                    />
                  ))}
                </div>
              )}
            </div>
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
