import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Radio, Search } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { OrderStatusText } from "../../components/ui/Feedback";
import { useAuth } from "../../app/providers/AuthProvider";
import { getStoredOrderRefs } from "../../utils/storage";
import { formatDateTimeShort, shortenId } from "../../utils/format";
import { isValidUuid } from "../../utils/validation";

export function TrackLookupPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [orderId, setOrderId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const refs = user ? getStoredOrderRefs(user.id).slice(0, 8) : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = orderId.trim();
    if (!isValidUuid(cleaned)) {
      setError("Enter a valid order UUID.");
      return;
    }
    setError(null);
    navigate(`/customer/orders/${cleaned}`);
  };

  return (
    <AppShell title="Live tracking" breadcrumb="Customer workspace / Live tracking">
      <div className="mx-auto max-w-2xl space-y-6">
        <Panel>
          <PanelHeader
            title="Track an order"
            description="Opens an authenticated SSE stream to GET /api/orders/:id/track"
          />
          <form onSubmit={handleSubmit} className="space-y-4 p-5">
            <Input
              label="Order UUID"
              placeholder="00000000-0000-4000-8000-000000000000"
              value={orderId}
              error={error ?? undefined}
              onChange={(e) => setOrderId(e.target.value)}
              className="font-mono text-xs"
            />
            <Button type="submit" size="lg" className="w-full sm:w-auto" leftIcon={<Search className="h-4 w-4" />}>
              Open live stream
            </Button>
          </form>
        </Panel>

        {refs.length > 0 ? (
          <Panel>
            <PanelHeader title="Recent saved orders" description="Tap any order to reconnect its live stream" />
            <div className="divide-y divide-[var(--border-subtle)]">
              {refs.map((ref) => (
                <Link
                  key={ref.id}
                  to={`/customer/orders/${ref.id}`}
                  className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--bg-subtle)]/60"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-medium text-[var(--text-primary)] truncate tabular-nums">
                      {shortenId(ref.id, 12, 6)}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {formatDateTimeShort(ref.addedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {ref.lastKnownStatus ? <OrderStatusText status={ref.lastKnownStatus} /> : null}
                    <Radio className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                  </div>
                </Link>
              ))}
            </div>
          </Panel>
        ) : null}
      </div>
    </AppShell>
  );
}
