import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import type {
  AppNotification,
  NotificationCategory,
  NotificationKind,
  NotificationPreferences,
  ToastItem
} from "../../types/notifications";
import {
  getStoredNotificationPrefs,
  getStoredNotifications,
  saveStoredNotificationPrefs,
  saveStoredNotifications
} from "../../utils/storage";
import { generateIdempotencyKey } from "../../utils/idempotency";

interface NotifyInput {
  kind: NotificationKind;
  category?: NotificationCategory;
  title: string;
  message: string;
  dedupeKey?: string;
  actionHref?: string;
  actionLabel?: string;
  persist?: boolean;
  toastOnly?: boolean;
}

interface NotificationContextValue {
  notifications: AppNotification[];
  unreadCount: number;
  toasts: ToastItem[];
  preferences: NotificationPreferences;
  isCenterOpen: boolean;
  setCenterOpen: (open: boolean) => void;
  setActiveUserId: (userId: string | null) => void;
  notify: (input: NotifyInput) => void;
  dismissToast: (id: string) => void;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  clearNotifications: () => void;
  updatePreferences: (patch: Partial<NotificationPreferences>) => void;
  updateCategoryPreference: (category: NotificationCategory, enabled: boolean) => void;
  requestBrowserPermission: () => Promise<NotificationPermission | "unsupported">;
  browserPermission: NotificationPermission | "unsupported";
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

function isInQuietHours(prefs: NotificationPreferences): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const [startH, startM] = prefs.quietHoursStart.split(":").map(Number);
  const [endH, endM] = prefs.quietHoursEnd.split(":").map(Number);
  if (![startH, startM, endH, endM].every(Number.isFinite)) return false;

  const now = new Date();
  const currentMin = now.getHours() * 60 + now.getMinutes();
  const startMin = startH * 60 + startM;
  const endMin = endH * 60 + endM;

  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Spans midnight (e.g. 22:00 to 07:00)
  return currentMin >= startMin || currentMin < endMin;
}

function playGentleChime(kind: NotificationKind): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = kind === "error" ? 330 : kind === "warning" ? 440 : 587.33;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.22);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 300);
  } catch {
    // Ignore audio context blocks.
  }
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences>(() =>
    getStoredNotificationPrefs()
  );
  const [isCenterOpen, setCenterOpen] = useState(false);
  const [browserPermission, setBrowserPermission] = useState<
    NotificationPermission | "unsupported"
  >(() =>
    typeof window !== "undefined" && "Notification" in window
      ? window.Notification.permission
      : "unsupported"
  );

  const seenKeysRef = useRef<Set<string>>(new Set());
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const setActiveUserId = useCallback((nextUserId: string | null) => {
    setUserId(nextUserId);
    if (nextUserId) {
      const stored = getStoredNotifications(nextUserId);
      setNotifications(stored);
      seenKeysRef.current = new Set(
        stored.map((item) => item.dedupeKey).filter((key): key is string => Boolean(key))
      );
    } else {
      setNotifications([]);
      seenKeysRef.current = new Set();
    }
  }, []);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (input: NotifyInput) => {
      const category = input.category ?? "system";
      if (input.dedupeKey && seenKeysRef.current.has(input.dedupeKey)) {
        return;
      }
      if (input.dedupeKey) {
        seenKeysRef.current.add(input.dedupeKey);
      }

      const categoryEnabled = preferences.categories[category] ?? true;
      const quiet = isInQuietHours(preferences);

      if (!input.toastOnly && input.persist !== false && userId) {
        const record: AppNotification = {
          id: generateIdempotencyKey(),
          dedupeKey: input.dedupeKey,
          kind: input.kind,
          category,
          title: input.title,
          message: input.message,
          createdAt: new Date().toISOString(),
          read: false,
          actionHref: input.actionHref,
          actionLabel: input.actionLabel
        };
        setNotifications((prev) => {
          const next = [record, ...prev].slice(0, 80);
          saveStoredNotifications(userId, next);
          return next;
        });
      }

      if (preferences.inAppToasts && (input.toastOnly || (categoryEnabled && !quiet))) {
        const toastId = generateIdempotencyKey();
        const durationMs = input.kind === "error" ? 6000 : 4500;
        const toast: ToastItem = {
          id: toastId,
          kind: input.kind,
          title: input.title,
          message: input.message,
          durationMs
        };
        setToasts((prev) => [...prev.slice(-3), toast]);
        const timerId = window.setTimeout(() => dismissToast(toastId), durationMs);
        toastTimersRef.current.set(toastId, timerId);
      }

      if (!input.toastOnly && categoryEnabled && !quiet && preferences.soundEnabled) {
        playGentleChime(input.kind);
      }

      if (
        !input.toastOnly &&
        categoryEnabled &&
        !quiet &&
        preferences.browserNotifications &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        window.Notification.permission === "granted" &&
        document.hidden
      ) {
        try {
          new window.Notification(input.title, {
            body: input.message,
            tag: input.dedupeKey
          });
        } catch {
          // Browser blocked notification creation
        }
      }
    },
    [dismissToast, preferences, userId]
  );

  const markAsRead = useCallback(
    (id: string) => {
      if (!userId) return;
      setNotifications((prev) => {
        const next = prev.map((item) => (item.id === id ? { ...item, read: true } : item));
        saveStoredNotifications(userId, next);
        return next;
      });
    },
    [userId]
  );

  const markAllAsRead = useCallback(() => {
    if (!userId) return;
    setNotifications((prev) => {
      const next = prev.map((item) => ({ ...item, read: true }));
      saveStoredNotifications(userId, next);
      return next;
    });
  }, [userId]);

  const clearNotifications = useCallback(() => {
    if (!userId) return;
    setNotifications([]);
    saveStoredNotifications(userId, []);
    seenKeysRef.current.clear();
  }, [userId]);

  const updatePreferences = useCallback((patch: Partial<NotificationPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      saveStoredNotificationPrefs(next);
      return next;
    });
  }, []);

  const updateCategoryPreference = useCallback(
    (category: NotificationCategory, enabled: boolean) => {
      setPreferences((prev) => {
        const next = {
          ...prev,
          categories: { ...prev.categories, [category]: enabled }
        };
        saveStoredNotificationPrefs(next);
        return next;
      });
    },
    []
  );

  const requestBrowserPermission = useCallback(async (): Promise<
    NotificationPermission | "unsupported"
  > => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setBrowserPermission("unsupported");
      return "unsupported";
    }
    const result = await window.Notification.requestPermission();
    setBrowserPermission(result);
    if (result === "granted") {
      updatePreferences({ browserNotifications: true });
    } else {
      updatePreferences({ browserNotifications: false });
    }
    return result;
  }, [updatePreferences]);

  const unreadCount = useMemo(
    () => notifications.reduce((acc, item) => acc + (item.read ? 0 : 1), 0),
    [notifications]
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      toasts,
      preferences,
      isCenterOpen,
      setCenterOpen,
      setActiveUserId,
      notify,
      dismissToast,
      markAsRead,
      markAllAsRead,
      clearNotifications,
      updatePreferences,
      updateCategoryPreference,
      requestBrowserPermission,
      browserPermission
    }),
    [
      notifications,
      unreadCount,
      toasts,
      preferences,
      isCenterOpen,
      setActiveUserId,
      notify,
      dismissToast,
      markAsRead,
      markAllAsRead,
      clearNotifications,
      updatePreferences,
      updateCategoryPreference,
      requestBrowserPermission,
      browserPermission
    ]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error("useNotifications must be used within NotificationProvider");
  return ctx;
}
