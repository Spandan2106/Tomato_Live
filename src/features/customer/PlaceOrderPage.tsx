import React, { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2, LocateFixed, Minus, Plus, Radio, Trash2 } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { InlineAlert } from "../../components/ui/Feedback";
import { useAuth } from "../../app/providers/AuthProvider";
import { useNotifications } from "../../app/providers/NotificationProvider";
import { createOrderApi } from "../../services/api/endpoints";
import { ApiError } from "../../services/api/client";
import { generateIdempotencyKey } from "../../utils/idempotency";
import { upsertStoredOrderRef } from "../../utils/storage";
import {
  validateLatitude,
  validateLongitude,
  validateOrderItemDraft
} from "../../utils/validation";
import { formatCapacity, formatCoord } from "../../utils/format";
import type { Order, OrderItem } from "../../types/orders";

export function PlaceOrderPage() {
  const { user } = useAuth();
  const { notify } = useNotifications();
  const navigate = useNavigate();

  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [items, setItems] = useState<OrderItem[]>([
    { name: "", quantity: 1, capacityUnits: 1 }
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const submitLockRef = useRef(false);

  const totalCapacity = useMemo(
    () =>
      items.reduce((sum, item) => {
        const qty = Number.isFinite(item.quantity) ? item.quantity : 0;
        const cap = Number.isFinite(item.capacityUnits) ? item.capacityUnits : 0;
        return sum + qty * cap;
      }, 0),
    [items]
  );

  const updateItem = (index: number, patch: Partial<OrderItem>) => {
    setItems((prev) => prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
    // Rotate key only when user edits the payload after a previous attempt
    if (!submitting) setIdempotencyKey(generateIdempotencyKey());
  };

  const addItem = () => {
    setItems((prev) => [...prev, { name: "", quantity: 1, capacityUnits: 1 }]);
    setIdempotencyKey(generateIdempotencyKey());
  };

  const removeItem = (index: number) => {
    setItems((prev) => (prev.length === 1 ? prev : prev.filter((_, idx) => idx !== index)));
    setIdempotencyKey(generateIdempotencyKey());
  };

  const handleUseCurrentLocation = () => {
    if (!("geolocation" in navigator)) {
      setError("Geolocation is not supported in this browser.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setIdempotencyKey(generateIdempotencyKey());
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setError(
          err.code === err.PERMISSION_DENIED
            ? "Location permission denied. Enter delivery coordinates manually."
            : "Unable to detect your current coordinates. Enter them manually."
        );
      },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitLockRef.current || submitting) return;
    setError(null);

    const latNum = Number(latitude);
    const lngNum = Number(longitude);
    const latErr = latitude.trim() === "" ? "Delivery latitude is required." : validateLatitude(latNum);
    if (latErr) {
      setError(latErr);
      return;
    }
    const lngErr =
      longitude.trim() === "" ? "Delivery longitude is required." : validateLongitude(lngNum);
    if (lngErr) {
      setError(lngErr);
      return;
    }

    for (let i = 0; i < items.length; i += 1) {
      const itemErr = validateOrderItemDraft(items[i]);
      if (itemErr) {
        setError(`Item ${i + 1}: ${itemErr}`);
        return;
      }
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const response = await createOrderApi(
        {
          deliveryLatitude: latNum,
          deliveryLongitude: lngNum,
          items: items.map((item) => ({
            name: item.name.trim(),
            quantity: item.quantity,
            capacityUnits: item.capacityUnits
          }))
        },
        idempotencyKey
      );

      const order = response.data;
      if (user) {
        upsertStoredOrderRef(user.id, {
          id: order.id,
          addedAt: order.createdAt,
          lastKnownStatus: order.status,
          itemCount: order.items.length,
          requiredCapacity: order.requiredCapacity,
          deliveryLatitude: order.deliveryLatitude,
          deliveryLongitude: order.deliveryLongitude
        });
      }

      notify({
        kind: "success",
        category: "order",
        title: "Order created",
        message: `Order ${order.id.slice(0, 8)} has been submitted for dispatch.`,
        dedupeKey: `order-created-${order.id}`,
        actionHref: `/customer/orders/${order.id}`,
        actionLabel: "Track order"
      });

      setCreatedOrder(order);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.userMessage);
      } else {
        setError("Failed to place order. Please try again.");
      }
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  };

  if (createdOrder) {
    return (
      <AppShell title="Order confirmed" breadcrumb="Customer workspace / Place order">
        <Panel className="mx-auto max-w-2xl p-6 sm:p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#dcfce7] text-[#15803d] dark:bg-[#14532d]/40 dark:text-[#4ade80]">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Order queued for dispatch
          </h2>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Your order was committed transactionally and added to the dispatch outbox.
          </p>

          <dl className="mt-6 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] text-sm">
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-[var(--text-secondary)]">Order ID</dt>
              <dd className="font-mono text-xs font-medium text-[var(--text-primary)] break-all text-right">
                {createdOrder.id}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-[var(--text-secondary)]">Status</dt>
              <dd className="font-medium text-[var(--text-primary)]">{createdOrder.status}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-[var(--text-secondary)]">Required capacity</dt>
              <dd className="font-mono tabular-nums text-[var(--text-primary)]">
                {formatCapacity(createdOrder.requiredCapacity)} units
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-[var(--text-secondary)]">Drop-off coordinates</dt>
              <dd className="font-mono tabular-nums text-xs text-[var(--text-primary)]">
                {formatCoord(createdOrder.deliveryLatitude, 5)},{" "}
                {formatCoord(createdOrder.deliveryLongitude, 5)}
              </dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <Button
              size="lg"
              leftIcon={<Radio className="h-4 w-4" />}
              onClick={() => navigate(`/customer/orders/${createdOrder.id}`)}
            >
              Track order live
            </Button>
            <Button
              size="lg"
              variant="secondary"
              onClick={() => {
                setCreatedOrder(null);
                setItems([{ name: "", quantity: 1, capacityUnits: 1 }]);
                setIdempotencyKey(generateIdempotencyKey());
              }}
            >
              Place another order
            </Button>
            <Link to="/customer/orders" className="sm:ml-auto">
              <Button size="lg" variant="ghost" className="w-full sm:w-auto">
                Order history
              </Button>
            </Link>
          </div>
        </Panel>
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Place an order"
      breadcrumb="Customer workspace / Place order"
    >
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start" noValidate>
        <div className="lg:col-span-8 space-y-6">
          {error ? <InlineAlert kind="error" title="Could not submit order" message={error} /> : null}

          <Panel>
            <PanelHeader
              title="Delivery coordinates"
              description="Required by POST /api/orders (deliveryLatitude, deliveryLongitude)"
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  loading={locating}
                  leftIcon={<LocateFixed className="h-3.5 w-3.5" />}
                  onClick={handleUseCurrentLocation}
                >
                  Use my location
                </Button>
              }
            />
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
              <Input
                label="Latitude"
                type="number"
                step="any"
                placeholder="22.5726"
                value={latitude}
                onChange={(e) => {
                  setLatitude(e.target.value);
                  setIdempotencyKey(generateIdempotencyKey());
                }}
                className="font-mono tabular-nums"
                hint="Decimal degrees (-90 to 90)"
                disabled={submitting}
              />
              <Input
                label="Longitude"
                type="number"
                step="any"
                placeholder="88.3639"
                value={longitude}
                onChange={(e) => {
                  setLongitude(e.target.value);
                  setIdempotencyKey(generateIdempotencyKey());
                }}
                className="font-mono tabular-nums"
                hint="Decimal degrees (-180 to 180)"
                disabled={submitting}
              />
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title="Order items"
              description="Each item specifies a name, whole quantity, and capacity units per item."
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={addItem}
                  disabled={submitting}
                >
                  Add item
                </Button>
              }
            />
            <div className="divide-y divide-[var(--border-subtle)]">
              {items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-5">
                    <Input
                      label={`Item ${idx + 1} name`}
                      placeholder="Meal box"
                      value={item.name}
                      onChange={(e) => updateItem(idx, { name: e.target.value })}
                      disabled={submitting}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      Quantity
                    </label>
                    <div className="flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() =>
                          updateItem(idx, { quantity: Math.max(1, item.quantity - 1) })
                        }
                        className="flex h-11 w-10 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={item.quantity}
                        onChange={(e) =>
                          updateItem(idx, {
                            quantity: Math.max(1, parseInt(e.target.value || "1", 10))
                          })
                        }
                        className="h-11 w-full min-w-0 bg-transparent text-center font-mono text-sm tabular-nums text-[var(--text-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => updateItem(idx, { quantity: item.quantity + 1 })}
                        className="flex h-11 w-10 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      label="Capacity units"
                      type="number"
                      min={0.001}
                      step="any"
                      value={String(item.capacityUnits)}
                      onChange={(e) =>
                        updateItem(idx, {
                          capacityUnits: parseFloat(e.target.value || "0")
                        })
                      }
                      className="font-mono tabular-nums"
                      disabled={submitting}
                    />
                  </div>
                  <div className="sm:col-span-1 flex sm:justify-end">
                    <button
                      type="button"
                      aria-label={`Remove item ${idx + 1}`}
                      disabled={items.length === 1 || submitting}
                      onClick={() => removeItem(idx)}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--status-error)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>

        {/* Summary panel */}
        <Panel className="lg:col-span-4 lg:sticky lg:top-20">
          <PanelHeader title="Order summary" description="Review before dispatching" />
          <div className="p-5 space-y-4">
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-[var(--text-secondary)]">Line items</dt>
                <dd className="font-mono tabular-nums text-[var(--text-primary)]">{items.length}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-[var(--text-secondary)]">Total quantity</dt>
                <dd className="font-mono tabular-nums text-[var(--text-primary)]">
                  {items.reduce((sum, i) => sum + (Number.isFinite(i.quantity) ? i.quantity : 0), 0)}
                </dd>
              </div>
              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
                <dt className="font-medium text-[var(--text-primary)]">Required capacity</dt>
                <dd className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatCapacity(totalCapacity)} units
                </dd>
              </div>
            </dl>

            <div className="border-t border-[var(--border-subtle)] pt-3">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                Idempotency-Key header
              </p>
              <p className="mt-1 break-all font-mono text-[11px] text-[var(--text-secondary)]">
                {idempotencyKey}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Prevents duplicate orders on retries or double-clicks.
              </p>
            </div>

            <Button type="submit" size="lg" className="w-full" loading={submitting}>
              Submit order
            </Button>
          </div>
        </Panel>
      </form>
    </AppShell>
  );
}
