import React, { useEffect, useState } from "react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { InlineAlert } from "../../components/ui/Feedback";
import { updateRiderAvailabilityApi, updateRiderCapacityApi } from "../../services/api/endpoints";
import { ApiError } from "../../services/api/client";
import { useNotifications } from "../../app/providers/NotificationProvider";
import { validateRiderCapacityValue } from "../../utils/validation";
import { useRiderSession } from "./useRiderSession";
import { formatCapacity } from "../../utils/format";
import { isRiderLocationFresh } from "../../utils/rider-location";

export function RiderSettingsPage() {
  const { notify } = useNotifications();
  const { session, recordAvailability, recordMaxCapacity } = useRiderSession();

  const [capacityInput, setCapacityInput] = useState(
    session.maxCapacity !== null ? String(session.maxCapacity) : ""
  );
  const [capacityBusy, setCapacityBusy] = useState(false);
  const [capacityError, setCapacityError] = useState<string | null>(null);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCapacitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCapacityError(null);
    const num = Number(capacityInput);
    const err = capacityInput.trim() === "" ? "Enter a capacity value." : validateRiderCapacityValue(num);
    if (err) {
      setCapacityError(err);
      return;
    }

    setCapacityBusy(true);
    try {
      const response = await updateRiderCapacityApi({ maxCapacity: num });
      recordMaxCapacity(response.data.maxCapacity);
      notify({
        kind: "success",
        category: "account",
        title: "Capacity updated",
        message: `Maximum capacity set to ${formatCapacity(response.data.maxCapacity)} units.`,
        toastOnly: true
      });
    } catch (error) {
      setCapacityError(
        error instanceof ApiError ? error.userMessage : "Unable to update maximum capacity."
      );
    } finally {
      setCapacityBusy(false);
    }
  };

  const handleAvailability = async (status: "AVAILABLE" | "OFFLINE") => {
    setAvailabilityBusy(true);
    setAvailabilityError(null);
    try {
      await updateRiderAvailabilityApi({ status });
      recordAvailability(status);
      notify({
        kind: "success",
        category: "account",
        title: "Availability saved",
        message: `Status changed to ${status}.`,
        toastOnly: true
      });
    } catch (error) {
      setAvailabilityError(
        error instanceof ApiError ? error.userMessage : "Unable to change availability."
      );
    } finally {
      setAvailabilityBusy(false);
    }
  };

  const locationFresh = isRiderLocationFresh(session.lastLocationSentAt, nowMs);
  const effectiveAvailability =
    session.availabilityStatus === "AVAILABLE" && !locationFresh
      ? "OFFLINE (stale location)"
      : session.availabilityStatus ?? "Not set in this session";

  return (
    <AppShell title="Status & capacity" breadcrumb="Rider workspace / Settings">
      <div className="mx-auto max-w-2xl space-y-6">
        <Panel>
          <PanelHeader
            title="Availability"
            description="Calls PATCH /api/riders/availability"
          />
          <div className="space-y-4 p-5">
            {availabilityError ? <InlineAlert kind="error" message={availabilityError} /> : null}
            <p className="text-sm text-[var(--text-secondary)]">
              Last confirmed status:{" "}
              <strong className="text-[var(--text-primary)]">
                {effectiveAvailability}
              </strong>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Button
                size="lg"
                variant={session.availabilityStatus === "AVAILABLE" ? "primary" : "secondary"}
                loading={availabilityBusy}
                onClick={() => void handleAvailability("AVAILABLE")}
              >
                Available
              </Button>
              <Button
                size="lg"
                variant={session.availabilityStatus === "OFFLINE" ? "danger" : "secondary"}
                loading={availabilityBusy}
                onClick={() => void handleAvailability("OFFLINE")}
              >
                Offline
              </Button>
            </div>
          </div>
        </Panel>

        <Panel>
          <PanelHeader
            title="Carrying capacity"
            description="Calls PATCH /api/riders/capacity. Cannot be lower than your current active load."
          />
          <form onSubmit={handleCapacitySubmit} className="space-y-4 p-5" noValidate>
            {capacityError ? <InlineAlert kind="error" message={capacityError} /> : null}
            <Input
              label="Maximum capacity (units)"
              type="number"
              min="0.001"
              step="0.001"
              placeholder="10"
              value={capacityInput}
              onChange={(e) => setCapacityInput(e.target.value)}
              className="font-mono tabular-nums"
              hint="Positive number with at most 3 decimal places."
            />
            <Button type="submit" size="lg" loading={capacityBusy}>
              Save capacity
            </Button>
          </form>
        </Panel>
      </div>
    </AppShell>
  );
}
