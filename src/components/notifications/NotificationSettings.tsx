import { useNotifications } from "../../app/providers/NotificationProvider";
import { ToggleSwitch } from "../ui/Panel";
import { Button } from "../ui/Button";
import type { NotificationCategory } from "../../types/notifications";

const CATEGORY_LABELS: Array<{ key: NotificationCategory; label: string; description: string }> = [
  { key: "order", label: "Order updates", description: "Order creation and status changes." },
  { key: "dispatch", label: "Dispatch & assignments", description: "Rider assignment and offer updates." },
  { key: "delivery", label: "Delivery completion", description: "Delivered confirmation alerts." },
  { key: "cancellation", label: "Cancellations", description: "When an order is cancelled." },
  { key: "account", label: "Account updates", description: "Sign-in and access notifications." },
  { key: "system", label: "System notices", description: "API health and connection notices." }
];

export function NotificationSettings() {
  const {
    preferences,
    updatePreferences,
    updateCategoryPreference,
    browserPermission,
    requestBrowserPermission
  } = useNotifications();

  const handleBrowserToggle = async (next: boolean) => {
    if (!next) {
      updatePreferences({ browserNotifications: false });
      return;
    }
    if (browserPermission === "granted") {
      updatePreferences({ browserNotifications: true });
      return;
    }
    await requestBrowserPermission();
  };

  return (
    <div className="space-y-6 px-5 py-4">
      <p className="text-xs leading-relaxed text-[var(--text-muted)]">
        These preferences are saved locally in this browser. Tomato Live does not store
        notification preferences on the server.
      </p>

      <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
        <ToggleSwitch
          label="In-app toast alerts"
          description="Show brief alerts while using the app."
          checked={preferences.inAppToasts}
          onChange={(inAppToasts) => updatePreferences({ inAppToasts })}
        />
        <ToggleSwitch
          label="Notification sound"
          description="Play a soft chime for new events outside quiet hours."
          checked={preferences.soundEnabled}
          onChange={(soundEnabled) => updatePreferences({ soundEnabled })}
        />
        <div className="py-2.5">
          <ToggleSwitch
            label="Browser notifications"
            description={
              browserPermission === "unsupported"
                ? "Not supported in this browser."
                : browserPermission === "denied"
                  ? "Blocked in browser settings. Allow notifications to enable."
                  : "Show desktop alerts when this tab is in the background."
            }
            checked={preferences.browserNotifications && browserPermission === "granted"}
            disabled={browserPermission === "unsupported" || browserPermission === "denied"}
            onChange={(next) => void handleBrowserToggle(next)}
          />
          {browserPermission === "default" ? (
            <Button
              size="sm"
              variant="secondary"
              className="mt-1"
              onClick={() => void requestBrowserPermission()}
            >
              Allow browser notifications
            </Button>
          ) : null}
        </div>
        <div className="py-2.5 space-y-3">
          <ToggleSwitch
            label="Quiet hours"
            description="Silence toasts, sounds, and browser alerts during a local time window."
            checked={preferences.quietHoursEnabled}
            onChange={(quietHoursEnabled) => updatePreferences({ quietHoursEnabled })}
          />
          {preferences.quietHoursEnabled ? (
            <div className="grid grid-cols-2 gap-3 pb-1">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">From</span>
                <input
                  type="time"
                  value={preferences.quietHoursStart}
                  onChange={(e) => updatePreferences({ quietHoursStart: e.target.value })}
                  className="w-full min-h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Until</span>
                <input
                  type="time"
                  value={preferences.quietHoursEnd}
                  onChange={(e) => updatePreferences({ quietHoursEnd: e.target.value })}
                  className="w-full min-h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] tabular-nums"
                />
              </label>
            </div>
          ) : null}
        </div>
      </div>

      <div>
        <h4 className="text-xs font-semibold text-[var(--text-primary)] mb-2">Event categories</h4>
        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {CATEGORY_LABELS.map((cat) => (
            <ToggleSwitch
              key={cat.key}
              label={cat.label}
              description={cat.description}
              checked={preferences.categories[cat.key]}
              onChange={(enabled) => updateCategoryPreference(cat.key, enabled)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
