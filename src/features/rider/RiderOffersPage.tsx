import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clock, Inbox, MapPin, RefreshCw } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import {
  EmptyState,
  ErrorState,
  InlineAlert,
  Skeleton
} from "../../components/ui/Feedback";
import { acceptRiderOfferApi, getRiderOffersApi } from "../../services/api/endpoints";
import { ApiError } from "../../services/api/client";
import { useNotifications } from "../../app/providers/NotificationProvider";
import { useRiderSession } from "./useRiderSession";
import {
  formatCapacity,
  formatCoord,
  formatCountdown,
  shortenId
} from "../../utils/format";
import type { RiderOffer } from "../../types/riders";

export function RiderOffersPage() {
  const { notify } = useNotifications();
  const { addAcceptedDelivery } = useRiderSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const lockRef = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const offersQuery = useQuery({
    queryKey: ["rider", "offers"],
    queryFn: () => getRiderOffersApi(),
    refetchInterval: 10_000
  });

  const handleAccept = async (offer: RiderOffer) => {
    if (lockRef.current || acceptingId) return;
    lockRef.current = true;
    setAcceptingId(offer.offer_id);
    setActionError(null);

    try {
      await acceptRiderOfferApi(offer.offer_id);
      const nowIso = new Date().toISOString();
      addAcceptedDelivery({
        orderId: offer.order_id,
        status: "ASSIGNED",
        acceptedAt: nowIso,
        updatedAt: nowIso,
        requiredCapacity: Number(offer.required_capacity),
        deliveryLatitude: Number(offer.delivery_latitude),
        deliveryLongitude: Number(offer.delivery_longitude)
      });

      notify({
        kind: "success",
        category: "dispatch",
        title: "Offer accepted",
        message: `Order ${shortenId(offer.order_id, 8, 4)} is now assigned to you.`,
        dedupeKey: `rider-offer-accepted-${offer.offer_id}`,
        actionHref: "/rider/delivery",
        actionLabel: "Open delivery"
      });

      await queryClient.invalidateQueries({ queryKey: ["rider", "offers"] });
      navigate("/rider/delivery");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.status === 410
            ? "This offer has expired and can no longer be accepted."
            : err.status === 409
              ? err.userMessage
              : err.status === 403
                ? "Your rider account is not authorized or pending approval."
                : err.userMessage
          : "Unable to accept offer. Please try again.";
      setActionError(msg);
      await offersQuery.refetch();
    } finally {
      setAcceptingId(null);
      lockRef.current = false;
    }
  };

  const offers = offersQuery.data?.data ?? [];

  return (
    <AppShell
      title="Delivery offers"
      breadcrumb="Rider workspace / Offers"
      headerActions={
        <Button
          variant="secondary"
          size="sm"
          loading={offersQuery.isFetching}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={() => void offersQuery.refetch()}
        >
          Refresh
        </Button>
      }
    >
      <div className="space-y-5">
        {actionError ? (
          <InlineAlert kind="error" title="Could not accept offer" message={actionError} />
        ) : null}

        <Panel>
          <PanelHeader
            title="Pending offers"
            description="Unexpired dispatch offers returned by GET /api/riders/offers"
          />
          {offersQuery.isLoading ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : offersQuery.isError ? (
            <ErrorState
              title={
                offersQuery.error instanceof ApiError && offersQuery.error.status === 403
                  ? "Rider approval required"
                  : "Unable to load offers"
              }
              message={
                offersQuery.error instanceof ApiError
                  ? offersQuery.error.userMessage
                  : "Could not retrieve offers from the API."
              }
              onRetry={() => void offersQuery.refetch()}
            />
          ) : offers.length === 0 ? (
            <EmptyState
              icon={<Inbox className="h-5 w-5" />}
              title="No pending offers right now"
              description="Make sure you are online (AVAILABLE) and have submitted a fresh location within the last five minutes to remain eligible for dispatch."
              action={
                <Button
                  variant="secondary"
                  leftIcon={<RefreshCw className="h-4 w-4" />}
                  onClick={() => void offersQuery.refetch()}
                >
                  Check again
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {offers.map((offer) => {
                const countdown = formatCountdown(offer.expires_at, nowMs);
                const isAccepting = acceptingId === offer.offer_id;

                return (
                  <div
                    key={offer.offer_id}
                    className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <p className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                          Order {shortenId(offer.order_id, 10, 6)}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-xs font-medium tabular-nums ${
                            countdown.expired
                              ? "text-[var(--status-error)]"
                              : countdown.remainingMs < 15_000
                                ? "text-[var(--status-warning)]"
                                : "text-[var(--text-secondary)]"
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {countdown.expired ? "Expired" : `Expires in ${countdown.label}`}
                          </span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                        <span className="tabular-nums">
                          Capacity: {formatCapacity(offer.required_capacity)} units
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                          {formatCoord(offer.delivery_latitude, 5)},{" "}
                          {formatCoord(offer.delivery_longitude, 5)}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-[var(--text-muted)]">
                        Offer {shortenId(offer.offer_id, 10, 4)}
                      </p>
                    </div>

                    <Button
                      size="lg"
                      disabled={countdown.expired || Boolean(acceptingId)}
                      loading={isAccepting}
                      leftIcon={<Check className="h-4 w-4" />}
                      onClick={() => void handleAccept(offer)}
                      className="w-full sm:w-auto"
                    >
                      {countdown.expired ? "Offer expired" : "Accept offer"}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
