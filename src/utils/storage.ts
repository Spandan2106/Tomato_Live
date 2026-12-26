import type { StoredOrderRef } from "../types/orders";
import type { RiderLocalSession } from "../types/riders";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type AppNotification,
  type NotificationPreferences
} from "../types/notifications";

const TOKEN_KEY = "tomato_live_access_token";
const THEME_KEY = "tomato_live_theme";
const ORDER_REFS_PREFIX = "tomato_live_orders_";
const NOTIFICATIONS_PREFIX = "tomato_live_notifications_";
const NOTIF_PREFS_KEY = "tomato_live_notification_prefs";
const RIDER_SESSION_PREFIX = "tomato_live_rider_session_";

export type ThemePreference = "light" | "dark" | "system";

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage quota or privacy mode; ignore gracefully.
  }
}

function safeRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

function safeSessionGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Storage quota or privacy mode; ignore gracefully.
  }
}

function safeSessionRemove(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

export function getStoredToken(): string | null {
  // Remove tokens from older builds that shared localStorage across tabs.
  safeRemove(TOKEN_KEY);
  return safeSessionGet(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  safeRemove(TOKEN_KEY);
  safeSessionSet(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  safeRemove(TOKEN_KEY);
  safeSessionRemove(TOKEN_KEY);
}

export function getStoredTheme(): ThemePreference {
  const raw = safeGet(THEME_KEY);
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "system";
}

export function setStoredTheme(theme: ThemePreference): void {
  safeSet(THEME_KEY, theme);
}

export function getStoredOrderRefs(userId: string): StoredOrderRef[] {
  const raw = safeGet(`${ORDER_REFS_PREFIX}${userId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredOrderRefs(userId: string, refs: StoredOrderRef[]): void {
  safeSet(`${ORDER_REFS_PREFIX}${userId}`, JSON.stringify(refs.slice(0, 100)));
}

export function upsertStoredOrderRef(userId: string, ref: StoredOrderRef): StoredOrderRef[] {
  const current = getStoredOrderRefs(userId);
  const existingIdx = current.findIndex((item) => item.id === ref.id);
  const next =
    existingIdx >= 0
      ? current.map((item, idx) => (idx === existingIdx ? { ...item, ...ref } : item))
      : [ref, ...current];
  saveStoredOrderRefs(userId, next);
  return next;
}

export function getStoredNotifications(userId: string): AppNotification[] {
  const raw = safeGet(`${NOTIFICATIONS_PREFIX}${userId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredNotifications(userId: string, items: AppNotification[]): void {
  safeSet(`${NOTIFICATIONS_PREFIX}${userId}`, JSON.stringify(items.slice(0, 80)));
}

export function getStoredNotificationPrefs(): NotificationPreferences {
  const raw = safeGet(NOTIF_PREFS_KEY);
  if (!raw) return DEFAULT_NOTIFICATION_PREFERENCES;
  try {
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...parsed,
      categories: {
        ...DEFAULT_NOTIFICATION_PREFERENCES.categories,
        ...(parsed.categories ?? {})
      }
    };
  } catch {
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
}

export function saveStoredNotificationPrefs(prefs: NotificationPreferences): void {
  safeSet(NOTIF_PREFS_KEY, JSON.stringify(prefs));
}

export const EMPTY_RIDER_SESSION: RiderLocalSession = {
  availabilityStatus: null,
  maxCapacity: null,
  lastLocationSentAt: null,
  lastLatitude: null,
  lastLongitude: null,
  activeDeliveries: [],
  completedDeliveries: []
};

export function getStoredRiderSession(userId: string): RiderLocalSession {
  const raw = safeGet(`${RIDER_SESSION_PREFIX}${userId}`);
  if (!raw) return EMPTY_RIDER_SESSION;
  try {
    const parsed = JSON.parse(raw) as Partial<RiderLocalSession>;
    return {
      ...EMPTY_RIDER_SESSION,
      ...parsed,
      activeDeliveries: Array.isArray(parsed.activeDeliveries) ? parsed.activeDeliveries : [],
      completedDeliveries: Array.isArray(parsed.completedDeliveries) ? parsed.completedDeliveries : []
    };
  } catch {
    return EMPTY_RIDER_SESSION;
  }
}

export function saveStoredRiderSession(userId: string, session: RiderLocalSession): void {
  safeSet(`${RIDER_SESSION_PREFIX}${userId}`, JSON.stringify(session));
}
