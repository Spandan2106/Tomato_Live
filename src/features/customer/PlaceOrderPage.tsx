import { useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Banknote, CheckCircle2, CreditCard, LocateFixed, Plus, Radio, Trash2 } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { InlineAlert } from "../../components/ui/Feedback";
import { useAuth } from "../../app/providers/AuthProvider";
import { useNotifications } from "../../app/providers/NotificationProvider";
import { createOrderApi, getMenuApi } from "../../services/api/endpoints";
import { generateIdempotencyKey } from "../../utils/idempotency";
import { upsertStoredOrderRef } from "../../utils/storage";
import { validateLatitude, validateLongitude } from "../../utils/validation";
import { formatCapacity, formatOrderPaymentLabel } from "../../utils/format";
import type { Order } from "../../types/orders";

const money = (paise: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR"
}).format(paise / 100);

type Draft = { menuItemId: string; quantity: number };
const emptyDraft = (): Draft => ({ menuItemId: "", quantity: 1 });

export function PlaceOrderPage() {
  const { user } = useAuth();
  const { notify } = useNotifications();
  const navigate = useNavigate();
  const menu = useQuery({ queryKey: ["menu"], queryFn: async ({ signal }) => (await getMenuApi(signal)).data });
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [items, setItems] = useState<Draft[]>([emptyDraft()]);
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const key = useRef(generateIdempotencyKey());
  const lock = useRef(false);
  const catalogue = menu.data ?? [];
  const lines = items.map(item => ({
    ...item, food: catalogue.find(food => food.id === item.menuItemId)
  }));
  const summary = useMemo(() => {
    let paise = 0;
    let capacity = 0;
    for (const item of items) {
      const food = menu.data?.find(entry => entry.id === item.menuItemId);
      if (food) {
        paise += Math.round(food.price * 100) * item.quantity;
        capacity += food.capacityUnits * item.quantity;
      }
    }
    return { paise, capacity };
  }, [items, menu.data]);

  const edit = () => { key.current = generateIdempotencyKey(); setError(null); };
  const update = (index: number, patch: Partial<Draft>) => {
    setItems(previous => previous.map((item, i) => i === index ? { ...item, ...patch } : item));
    edit();
  };
  const locate = () => {
    if (!navigator.geolocation) { setError("Geolocation is unavailable."); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(pos => {
      setLatitude(pos.coords.latitude.toFixed(6));
      setLongitude(pos.coords.longitude.toFixed(6));
      setLocating(false);
      edit();
    }, () => { setLocating(false); setError("Enter delivery coordinates manually."); },
    { timeout: 10000 });
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current) return;
    setError(null);
    const lat = Number(latitude), lng = Number(longitude);
    const coordinateError = !latitude.trim() || !longitude.trim()
      ? "Enter delivery coordinates." : validateLatitude(lat) || validateLongitude(lng);
    if (coordinateError) { setError(coordinateError); return; }
    if (lines.some(item => !item.food || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100)) {
      setError("Select a menu item and a quantity from 1 to 100 for each line."); return;
    }
    lock.current = true;
    setSubmitting(true);
    try {
      const response = await createOrderApi({
        deliveryLatitude: lat, deliveryLongitude: lng, items
      }, key.current);
      const order = response.data;
      if (user) upsertStoredOrderRef(user.id, {
        id: order.id, addedAt: order.createdAt, lastKnownStatus: order.status,
        itemCount: order.items.length, requiredCapacity: order.requiredCapacity,
        deliveryLatitude: order.deliveryLatitude, deliveryLongitude: order.deliveryLongitude
      });
      const awaitingPayment =
        order.paymentRequired && order.paymentStatus !== "PAID";
      notify({
        kind: "success",
        category: "order",
        title: "Order created",
        message: awaitingPayment
          ? "Payment is pending. Dispatch starts after payment is confirmed."
          : "Your order has been queued for dispatch.",
        dedupeKey: "order-created-" + order.id
      });
      setCreatedOrder(order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to place order.");
    } finally { lock.current = false; setSubmitting(false); }
  };

  if (createdOrder) return (
    <AppShell title="Order created" breadcrumb="Customer workspace / Place order">
      <Panel className="mx-auto max-w-2xl space-y-4 p-6">
        <CheckCircle2 className="h-10 w-10 text-[var(--accent)]" />
        <h2 className="text-xl font-semibold">
          {createdOrder.paymentRequired && createdOrder.paymentStatus !== "PAID"
            ? "Order awaiting payment"
            : "Order queued for dispatch"}
        </h2>
        <p className="break-all text-sm">Order {createdOrder.id}</p>
        <p className="font-semibold">Confirmed total {createdOrder.totalAmount === null
          ? "Unavailable" : money(Math.round(createdOrder.totalAmount * 100))}</p>
        <p className="text-sm">
          Status {createdOrder.status} · {formatOrderPaymentLabel(createdOrder.paymentRequired, createdOrder.paymentStatus)} · {formatCapacity(createdOrder.requiredCapacity)} dispatch units
        </p>
        {createdOrder.paymentRequired && createdOrder.paymentStatus !== "PAID" ? (
          <InlineAlert
            kind="info"
            title="Payment is required before dispatch"
            message="This order has not been offered to a rider. Dispatch starts after the configured payment provider sends a verified payment-success notification."
          />
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button leftIcon={<Radio className="h-4 w-4" />} onClick={() => navigate("/customer/orders/" + createdOrder.id)}>Track order</Button>
          <Button variant="secondary" onClick={() => {
            setCreatedOrder(null); setItems([emptyDraft()]); edit();
          }}>Place another order</Button>
          <Link className="self-center text-sm text-[var(--accent-text)]" to="/customer/orders">Order history</Link>
        </div>
      </Panel>
    </AppShell>
  );

  return (
    <AppShell title="Place an order" breadcrumb="Customer workspace / Place order">
      <form onSubmit={submit} className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12" noValidate>
        <div className="space-y-6 lg:col-span-8">
          {error && <InlineAlert kind="error" title="Could not submit order" message={error} />}
          <Panel>
            <PanelHeader title="Delivery coordinates" actions={
              <Button size="sm" variant="secondary" loading={locating} disabled={submitting}
                leftIcon={<LocateFixed className="h-4 w-4" />} onClick={locate}>Use my location</Button>
            } />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Input label="Latitude" type="number" step="any" value={latitude} disabled={submitting}
                onChange={e => { setLatitude(e.target.value); edit(); }} hint="Decimal degrees (-90 to 90)" />
              <Input label="Longitude" type="number" step="any" value={longitude} disabled={submitting}
                onChange={e => { setLongitude(e.target.value); edit(); }} hint="Decimal degrees (-180 to 180)" />
            </div>
          </Panel>
          <Panel>
            <PanelHeader title="Menu items" description="Select food and quantities from the available menu."
              actions={<Button size="sm" variant="secondary" disabled={submitting || !catalogue.length || items.length >= 50}
                leftIcon={<Plus className="h-4 w-4" />} onClick={() => { setItems(prev => [...prev, emptyDraft()]); edit(); }}>Add item</Button>} />
            {menu.isLoading && <p className="p-5 text-sm">Loading menu…</p>}
            {menu.isError && <div className="space-y-2 p-5">
              <InlineAlert kind="error" message="Unable to load the menu." />
              <Button variant="secondary" onClick={() => void menu.refetch()}>Retry</Button>
            </div>}
            {!menu.isLoading && !menu.isError && catalogue.length === 0 && <p className="p-5">No menu items available.</p>}
            <div className="divide-y divide-[var(--border-subtle)]">
              {lines.map((item, index) => <div key={index} className="grid gap-3 p-5 sm:grid-cols-[1fr_100px_auto] sm:items-end">
                <label className="space-y-1 text-sm">
                  <span>Food {index + 1}</span>
                  <select className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[var(--text-primary)]"
                    value={item.menuItemId} disabled={submitting || !catalogue.length}
                    onChange={e => update(index, { menuItemId: e.target.value })}>
                    <option value="">Select a food</option>
                    {catalogue.map(food => <option key={food.id} value={food.id}
                      disabled={items.some((other, i) => i !== index && other.menuItemId === food.id)}>
                      {food.name} — {money(Math.round(food.price * 100))}
                    </option>)}
                  </select>
                  {item.food && <span className="block text-xs text-[var(--text-muted)]">{item.food.description}</span>}
                </label>
                <Input label="Quantity" type="number" min={1} max={100} step={1} value={String(item.quantity)}
                  disabled={submitting} onChange={e => update(index, { quantity: Math.max(1, Math.min(100, Math.trunc(Number(e.target.value)) || 1)) })} />
                <Button variant="ghost" disabled={items.length === 1 || submitting} onClick={() => {
                  setItems(prev => prev.filter((_, i) => i !== index)); edit();
                }}><Trash2 className="h-4 w-4" /><span className="sr-only">Remove item</span></Button>
              </div>)}
            </div>
          </Panel>
          <Panel>
            <PanelHeader
              title="Payment method"
              description="Choose how you will pay for your order."
            />
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] p-4">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="cash_on_delivery"
                  checked
                  readOnly
                  className="mt-1 h-4 w-4 accent-[var(--accent)]"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                    <Banknote className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                    Cash on Delivery
                  </span>
                  <span className="mt-1 block text-xs text-[var(--text-secondary)]">
                    Pay when your order is delivered.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 opacity-70">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="online"
                  disabled
                  className="mt-1 h-4 w-4"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                    Pay Online
                  </span>
                  <span className="mt-1 block text-xs text-[var(--text-secondary)]">
                    Online payment integration coming soon.
                  </span>
                </span>
              </label>
            </div>
          </Panel>
        </div>
        <Panel className="lg:sticky lg:top-20 lg:col-span-4">
          <PanelHeader title="Order summary" description="Final prices are confirmed by the server." />
          <div className="space-y-4 p-5">
            {lines.filter(item => item.food).map(item => <div key={item.menuItemId} className="flex justify-between gap-2 text-sm">
              <span>{item.food!.name} × {item.quantity}</span>
              <span>{money(Math.round(item.food!.price * 100) * item.quantity)}</span>
            </div>)}
            <div className="flex justify-between border-t border-[var(--border-subtle)] pt-3 font-semibold">
              <span>Total</span><span>{money(summary.paise)}</span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">Dispatch capacity {formatCapacity(summary.capacity)} units</p>
            <div className="rounded-lg border border-[var(--border-subtle)] p-3">
              <p className="text-xs text-[var(--text-muted)]">Payment</p>
              <p className="mt-1 text-sm font-semibold text-[var(--text-primary)]">Cash on Delivery</p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">Pay when your order is delivered.</p>
            </div>
            <Button type="submit" size="lg" className="w-full" loading={submitting}
              disabled={menu.isError || !catalogue.length}>Submit order</Button>
          </div>
        </Panel>
      </form>
    </AppShell>
  );
}
