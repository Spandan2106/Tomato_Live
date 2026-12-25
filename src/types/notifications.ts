export type NotificationKind = "success" | "error" | "warning" | "info";

export type NotificationCategory =
  | "order"
  | "dispatch"
  | "delivery"
  | "cancellation"
  | "account"
  | "system";

export interface AppNotification {
  id: string;
  dedupeKey?: string;
  kind: NotificationKind;
  category: NotificationCategory;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
  actionHref?: string;
  actionLabel?: string;
}

export interface ToastItem {
  id: string;
  kind: NotificationKind;
  title: string;
  message: string;
  durationMs: number;
}

export interface NotificationPreferences {
  inAppToasts: boolean;
  soundEnabled: boolean;
  browserNotifications: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string; // HH:MM
  quietHoursEnd: string;   // HH:MM
  categories: Record<NotificationCategory, boolean>;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  inAppToasts: true,
  soundEnabled: false,
  browserNotifications: false,
  quietHoursEnabled: false,
  quietHoursStart: "22:00",
  quietHoursEnd: "07:00",
  categories: {
    order: true,
    dispatch: true,
    delivery: true,
    cancellation: true,
    account: true,
    system: true
  }
};
