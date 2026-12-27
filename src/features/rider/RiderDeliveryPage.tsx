import React, { useState } from "react";
import { CheckCircle2, MapPin, PackageCheck, Truck } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { EmptyState, InlineAlert } from "../../components/ui/Feedback";
import { completeOrderApi, pickupOrderApi } from "../../services/api/endpoints";
import { ApiError } from "../../services/api/client";
import { useNotifications } from "../../app/providers/NotificationProvider";
import { useRiderSession } from "./useRiderSession";
import {
  formatCapacity,
  formatCoord,
  formatDateTimeShort,
  shortenId
} from "../../utils/format";
import { isValidUuid } from "../../utils/validation";

type PendingAction = { orderId: string; type: "PICKUP" | "COMPLETE" };

export function RiderDeliveryPage() {
  const { notify } = useNotifications();
  const { session, markDeliveryStatus } = useRiderSession();

  const [manualOrderId, setManualOrderId] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [cashCollected, setCashCollected] = useState<boolean | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const openAction = (orderId: string, type: "PICKUP" | "COMPLETE") => {
    setActionError(null);
    setCashCollected(false);
    setPendingAction({ orderId, type });
  };

  const handleConfirm = async () => {
    if (!pendingAction) return;
    if (pendingAction.type === "COMPLETE" && cashCollected === null) {
      setActionError("Choose whether cash was collected before completing delivery.");
      return;
    }
    setSubmitting(true);
    setActionError(null);

    try {
      if (pendingAction.type === "PICKUP") {
        await pickupOrderApi(pendingAction.orderId);
        markDeliveryStatus(pendingAction.orderId, "PICKED_UP");
        notify({
          kind: "success",
          category: "delivery",
          title: "Order marked picked up",
          message: `Order ${shortenId(pendingAction.orderId, 8, 4)} is now in transit.`,
          dedupeKey: `rider-pickup-${pendingAction.orderId}`
        });
      } else {
        if (cashCollected === null) {
          setActionError("Choose whether cash was collected before completing delivery.");
          return;
        }
        await completeOrderApi(pendingAction.orderId, cashCollected);
        markDeliveryStatus(pendingAction.orderId, "DELIVERED");
        notify({
          kind: "success",
          category: "delivery",
          title: "Delivery completed",
          message: `Order ${shortenId(pendingAction.orderId, 8, 4)} delivered and capacity released.`,
          dedupeKey: `rider-delivered-${pendingAction.orderId}`
        });
      }
      setPendingAction(null);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.userMessage
          : "Unable to update delivery state. Please try again."
      );
      setPendingAction(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualAction = (e: React.FormEvent, type: "PICKUP" | "COMPLETE") => {
    e.preventDefault();
    const cleaned = manualOrderId.trim();
    if (!isValidUuid(cleaned)) {
      setManualError("Enter a valid assigned order UUID.");
      return;
    }
    setManualError(null);
    openAction(cleaned, type);
  };

  return (
    <AppShell title="Active delivery" breadcrumb="Rider workspace / Delivery">
      <div className="space-y-6">
        {actionError ? (
          <InlineAlert kind="error" title="Delivery update failed" message={actionError} />
        ) : null}

        <Panel>
          <PanelHeader
            title="Assigned deliveries (this device)"
            description="Orders you accepted in this browser session"
          />
          {session.activeDeliveries.length === 0 ? (
            <EmptyState
              icon={<Truck className="h-5 w-5" />}
              title="No active deliveries stored here"
              description="Accepted offers appear here automatically. If you accepted a delivery on another device, enter its order UUID below."
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {session.activeDeliveries.map((delivery) => (
                <div key={delivery.orderId} className="p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-semibold text-[var(--text-primary)] break-all">
                        {delivery.orderId}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        Current state:{" "}
                        <strong className="text-[var(--text-primary)]">{delivery.status}</strong> ·
                        Updated {formatDateTimeShort(delivery.updatedAt)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--text-secondary)]">
                    {delivery.requiredCapacity !== undefined ? (
                      <span className="tabular-nums">
                        Capacity: {formatCapacity(delivery.requiredCapacity)} units
                      </span>
                    ) : null}
                    {delivery.deliveryLatitude !== undefined &&
                    delivery.deliveryLongitude !== undefined ? (
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                        {formatCoord(delivery.deliveryLatitude, 5)},{" "}
                        {formatCoord(delivery.deliveryLongitude, 5)}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    {delivery.status === "ASSIGNED" ? (
                      <Button
                        size="lg"
                        leftIcon={<PackageCheck className="h-4 w-4" />}
                        onClick={() => openAction(delivery.orderId, "PICKUP")}
                      >
                        Mark as picked up
                      </Button>
                    ) : (
                      <Button
                        size="lg"
                        leftIcon={<CheckCircle2 className="h-4 w-4" />}
                        onClick={() => openAction(delivery.orderId, "COMPLETE")}
                      >
                        Complete delivery
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHeader
            title="Update order by UUID"
            description="Transition an assigned order even if it was accepted on another device"
          />
          <form className="space-y-4 p-5" onSubmit={(e) => handleManualAction(e, "PICKUP")}>
            <Input
              label="Assigned order UUID"
              placeholder="00000000-0000-4000-8000-000000000000"
              value={manualOrderId}
              error={manualError ?? undefined}
              onChange={(e) => setManualOrderId(e.target.value)}
              className="font-mono text-xs"
            />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="submit"
                variant="secondary"
                size="lg"
                leftIcon={<PackageCheck className="h-4 w-4" />}
              >
                Mark picked up
              </Button>
              <Button
                type="button"
                size="lg"
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                onClick={(e) => handleManualAction(e, "COMPLETE")}
              >
                Complete delivery
              </Button>
            </div>
          </form>
        </Panel>
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={
          pendingAction?.type === "PICKUP"
            ? "Confirm order pickup"
            : "Confirm delivery completion"
        }
        description={
          pendingAction?.type === "PICKUP"
            ? "This marks the order as PICKED_UP. After pickup, the customer can no longer cancel the order."
            : "This marks the order as DELIVERED and releases your assigned capacity atomically. Cash is recorded as paid only when you confirm collection on a Cash on Delivery order."
        }
        confirmLabel={pendingAction?.type === "PICKUP" ? "Mark picked up" : "Complete delivery"}
        loading={submitting}
        confirmDisabled={pendingAction?.type === "COMPLETE" && cashCollected === null}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setPendingAction(null)}
      >
        {pendingAction?.type === "COMPLETE" ? (
          <fieldset className="mt-4 space-y-2">
            <legend className="mb-2 text-sm font-medium text-[var(--text-primary)]">
              Confirm cash collection
            </legend>
            <label className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
              <input
                type="radio"
                name="cashCollection"
                checked={cashCollected === true}
                disabled={submitting}
                onChange={() => setCashCollected(true)}
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
              />
              <span>Cash was collected from the customer.</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
              <input
                type="radio"
                name="cashCollection"
                checked={cashCollected === false}
                disabled={submitting}
                onChange={() => setCashCollected(false)}
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
              />
              <span>No cash was collected; leave payment pending.</span>
            </label>
          </fieldset>
        ) : null}
      </ConfirmDialog>
    </AppShell>
  );
}
