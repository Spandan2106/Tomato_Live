import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  MessageSquare,
  RotateCw,
  Send
} from "lucide-react";
import { Panel, PanelHeader } from "../ui/Panel";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { InlineAlert, OrderStatusText, Skeleton } from "../ui/Feedback";
import { askSupportApi } from "../../services/api/endpoints";
import { ApiError } from "../../services/api/client";
import {
  formatCoord,
  formatRelativeTime,
  ORDER_STATUS_LABELS,
  shortenId
} from "../../utils/format";
import { isValidUuid } from "../../utils/validation";
import type { Order } from "../../types/orders";
import type {
  AskSupportRequest,
  AskSupportResponseData,
  SupportDelayReasonCode
} from "../../types/support";

const MAX_QUESTION_LENGTH = 1000;
const CUSTOM_ORDER_VALUE = "__custom__";

const QUICK_QUESTIONS = [
  "Where is my order?",
  "Why is my order late?",
  "What is the current delivery status?",
  "What is the estimated delivery time?"
];

const DELAY_REASON_LABELS: Record<SupportDelayReasonCode, string> = {
  NONE: "On track",
  ORDER_CANCELLED: "Order cancelled",
  PAYMENT_PENDING: "Payment pending",
  PAYMENT_FAILED: "Payment failed",
  DISPATCH_FAILURE: "Dispatch issue",
  NO_ELIGIBLE_RIDER: "No eligible rider available",
  AWAITING_RIDER_ACCEPTANCE: "Awaiting rider acceptance",
  OFFER_EXPIRED_REDISPATCHING: "Offer expired, redispatching",
  RIDER_LOCATION_UNAVAILABLE: "Rider location unavailable",
  RIDER_LOCATION_STALE: "Rider location stale",
  EXTENDED_PICKUP_WAIT: "Extended pickup wait",
  EXTENDED_DELIVERY_WAIT: "Extended delivery wait",
  DISPATCH_PENDING: "Dispatch pending",
  UNKNOWN: "Unknown"
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  PAID: "Paid",
  FAILED: "Failed"
};

const UNAVAILABLE_FIELD_LABELS: Record<string, string> = {
  "order.totalAmount": "Order total",
  "order.paidAt": "Payment timestamp",
  assignedRider: "Assigned rider",
  "assignedRider.name": "Rider name",
  riderLocation: "Live rider location",
  etaMinutes: "ETA",
  promisedDeliveryTime: "Promised delivery time",
  pickedUpAt: "Pickup timestamp"
};

interface SupportErrorState {
  status: number;
  title: string;
  message: string;
  canRetry: boolean;
}

function mapSupportError(error: unknown): SupportErrorState {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return {
        status: 401,
        title: "Authentication required",
        message: "Please sign in again with your customer account to ask order support.",
        canRetry: false
      };
    }
    if (error.status === 403) {
      return {
        status: 403,
        title: "Customer access required",
        message: "Order support is only available to authenticated customer accounts.",
        canRetry: false
      };
    }
    if (error.status === 404) {
      return {
        status: 404,
        title: "Order not found",
        message:
          error.userMessage ||
          "No matching order was found for your account. Check the order ID or place a new order.",
        canRetry: false
      };
    }
    if (error.status === 429) {
      return {
        status: 429,
        title: "Too many requests",
        message: error.userMessage || "Please wait a moment before asking another question.",
        canRetry: true
      };
    }
    if (error.status === 503) {
      return {
        status: 503,
        title: "Support assistant unavailable",
        message:
          error.userMessage ||
          "The AI support service is currently unavailable. Please check live tracking directly.",
        canRetry: true
      };
    }
    return {
      status: error.status,
      title: "Unable to get support answer",
      message: error.userMessage || "Unable to complete your support request.",
      canRetry: error.status === 0 || error.status >= 500
    };
  }

  return {
    status: 0,
    title: "Unable to get support answer",
    message: "An unexpected error occurred while contacting order support.",
    canRetry: true
  };
}

export function CustomerSupportPanel({
  orders,
  defaultOrderId
}: {
  orders: Order[];
  defaultOrderId?: string | null;
}) {
  const selectId = useId();
  const questionId = useId();
  const abortRef = useRef<AbortController | null>(null);

  const [selectedOrderValue, setSelectedOrderValue] = useState<string>(
    defaultOrderId ?? ""
  );
  const [hasUserSelectedOrder, setHasUserSelectedOrder] = useState(false);
  const [customOrderId, setCustomOrderId] = useState("");
  const [question, setQuestion] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [orderIdError, setOrderIdError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorState, setErrorState] = useState<SupportErrorState | null>(null);
  const [result, setResult] = useState<AskSupportResponseData | null>(null);
  const [lastQuestion, setLastQuestion] = useState<string | null>(null);
  const [lastPayload, setLastPayload] = useState<AskSupportRequest | null>(null);

  useEffect(() => {
    if (!hasUserSelectedOrder && defaultOrderId) {
      setSelectedOrderValue(defaultOrderId);
    }
  }, [defaultOrderId, hasUserSelectedOrder]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const orderOptions = useMemo(() => {
    const seen = new Set<string>();
    return orders.filter((order) => {
      if (seen.has(order.id)) return false;
      seen.add(order.id);
      return true;
    });
  }, [orders]);

  const resolvedOrderId = (): { ok: true; orderId?: string } | { ok: false; message: string } => {
    if (selectedOrderValue === CUSTOM_ORDER_VALUE) {
      const trimmed = customOrderId.trim();
      if (!isValidUuid(trimmed)) {
        return { ok: false, message: "Enter a valid order UUID." };
      }
      return { ok: true, orderId: trimmed };
    }
    if (selectedOrderValue.trim()) {
      return { ok: true, orderId: selectedOrderValue.trim() };
    }
    return { ok: true };
  };

  const executeRequest = async (payload: AskSupportRequest) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setErrorState(null);
    setLastPayload(payload);
    setLastQuestion(payload.question);

    try {
      const response = await askSupportApi(payload, controller.signal);
      if (controller.signal.aborted) return;
      setResult(response.data);
    } catch (error) {
      if (error instanceof ApiError && error.code === "ABORTED") {
        return;
      }
      if (controller.signal.aborted) return;
      setResult(null);
      setErrorState(mapSupportError(error));
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleSubmit = (rawQuestion = question) => {
    setValidationError(null);
    setOrderIdError(null);

    const trimmedQuestion = rawQuestion.trim();
    if (!trimmedQuestion) {
      setValidationError("Enter a question about your order.");
      return;
    }
    if (trimmedQuestion.length > MAX_QUESTION_LENGTH) {
      setValidationError(`Question must be at most ${MAX_QUESTION_LENGTH} characters.`);
      return;
    }

    const orderCheck = resolvedOrderId();
    if (!orderCheck.ok) {
      setOrderIdError(orderCheck.message);
      return;
    }

    const payload: AskSupportRequest = orderCheck.orderId
      ? { orderId: orderCheck.orderId, question: trimmedQuestion }
      : { question: trimmedQuestion };

    void executeRequest(payload);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSubmit(question);
  };

  const handleQuickQuestion = (prompt: string) => {
    setQuestion(prompt);
    handleSubmit(prompt);
  };

  const handleRetry = () => {
    if (lastPayload) {
      void executeRequest(lastPayload);
    }
  };

  const delayLabel = result
    ? DELAY_REASON_LABELS[result.delayReason.code] ?? result.delayReason.code
    : null;
  const rider = result?.tracking.assignedRider ?? null;
  const riderLocation = rider?.location ?? null;
  const unavailableLabels = result
    ? result.unavailableFields.map(
        (field) => UNAVAILABLE_FIELD_LABELS[field] ?? field
      )
    : [];

  return (
    <Panel aria-label="Order support">
      <PanelHeader
        title="Order support"
        description="Ask about order status, delays, rider assignment, or estimated arrival using live order data"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Question composer */}
        <form
          onSubmit={handleFormSubmit}
          className="lg:col-span-5 flex flex-col gap-4 p-5"
          noValidate
        >
          <div className="space-y-1.5">
            <label
              htmlFor={selectId}
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Order
            </label>
            <select
              id={selectId}
              value={selectedOrderValue}
              onChange={(e) => {
                setHasUserSelectedOrder(true);
                setSelectedOrderValue(e.target.value);
                setOrderIdError(null);
              }}
              className="w-full min-h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-0"
            >
              <option value="">Most recent order (automatic)</option>
              {orderOptions.map((order) => (
                <option key={order.id} value={order.id}>
                  Order {shortenId(order.id, 8, 4)} · {ORDER_STATUS_LABELS[order.status] ?? order.status}
                </option>
              ))}
              <option value={CUSTOM_ORDER_VALUE}>Enter order UUID manually</option>
            </select>
          </div>

          {selectedOrderValue === CUSTOM_ORDER_VALUE ? (
            <Input
              label="Order UUID"
              placeholder="00000000-0000-4000-8000-000000000000"
              value={customOrderId}
              error={orderIdError ?? undefined}
              onChange={(e) => {
                setCustomOrderId(e.target.value);
                if (orderIdError) setOrderIdError(null);
              }}
              className="font-mono text-xs"
            />
          ) : null}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={questionId}
                className="text-xs font-medium text-[var(--text-secondary)]"
              >
                Question
              </label>
              <span
                className={`text-[11px] tabular-nums ${
                  question.length > MAX_QUESTION_LENGTH
                    ? "text-[var(--status-error)] font-medium"
                    : "text-[var(--text-muted)]"
                }`}
              >
                {question.length} / {MAX_QUESTION_LENGTH}
              </span>
            </div>
            <textarea
              id={questionId}
              rows={3}
              value={question}
              disabled={loading}
              aria-invalid={Boolean(validationError)}
              aria-describedby={validationError ? `${questionId}-error` : undefined}
              placeholder="Example: Why is my order delayed or when will it arrive?"
              onChange={(e) => {
                setQuestion(e.target.value);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(question);
                }
              }}
              className={`w-full resize-y rounded-lg border bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-0 disabled:opacity-60 disabled:cursor-not-allowed ${
                validationError
                  ? "border-[var(--status-error)] focus-visible:outline-[var(--status-error)]"
                  : "border-[var(--border-strong)] hover:border-[var(--text-muted)]"
              }`}
            />
            {validationError ? (
              <p
                id={`${questionId}-error`}
                role="alert"
                className="text-xs text-[var(--status-error)]"
              >
                {validationError}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <p className="text-xs text-[var(--text-muted)]">Common questions</p>
            <div className="flex flex-wrap gap-2">
              {QUICK_QUESTIONS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickQuestion(prompt)}
                  className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-1">
            <Button
              type="submit"
              loading={loading}
              leftIcon={<Send className="h-4 w-4" />}
              className="w-full sm:w-auto"
            >
              Ask support
            </Button>
          </div>
        </form>

        {/* Grounded response view */}
        <div
          className="lg:col-span-7 border-t border-[var(--border-subtle)] p-5 lg:border-l lg:border-t-0"
          aria-live="polite"
        >
          {loading ? (
            <div className="space-y-4">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                Checking verified order status and generating response…
              </p>
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-4 w-3/4" />
              <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2.5">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-4 w-3/5" />
              </div>
            </div>
          ) : errorState ? (
            <InlineAlert
              kind="error"
              title={errorState.title}
              message={errorState.message}
              action={
                errorState.status === 401 ? (
                  <Link to="/login">
                    <Button variant="secondary" size="sm">
                      Sign in
                    </Button>
                  </Link>
                ) : errorState.canRetry ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<RotateCw className="h-3.5 w-3.5" />}
                    onClick={handleRetry}
                  >
                    Retry
                  </Button>
                ) : null
              }
            />
          ) : result ? (
            <div className="space-y-5">
              {lastQuestion ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Question: <span className="text-[var(--text-secondary)]">{lastQuestion}</span>
                </p>
              ) : null}

              <div>
                <h3 className="text-xs font-medium text-[var(--text-muted)]">
                  Support response
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-primary)] whitespace-pre-line">
                  {result.answer}
                </p>
              </div>

              <dl className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <dt className="text-[var(--text-secondary)]">Order ID</dt>
                  <dd className="flex items-center gap-3">
                    <span className="font-mono text-[var(--text-primary)] tabular-nums">
                      {shortenId(result.orderId, 12, 6)}
                    </span>
                    <Link
                      to={`/customer/orders/${result.orderId}`}
                      className="inline-flex items-center gap-1 font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap"
                    >
                      <span>Track live</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </dd>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <dt className="text-[var(--text-secondary)]">Order status</dt>
                  <dd>
                    <OrderStatusText status={result.status} />
                  </dd>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <dt className="text-[var(--text-secondary)]">Payment status</dt>
                  <dd className="font-medium text-[var(--text-primary)]">
                    {PAYMENT_STATUS_LABELS[result.paymentStatus] ?? result.paymentStatus}
                  </dd>
                </div>

                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-start sm:justify-between">
                  <dt className="text-[var(--text-secondary)] shrink-0">Delay reason</dt>
                  <dd className="sm:text-right">
                    <span
                      className={`inline-flex items-center gap-1.5 font-medium ${
                        result.delayReason.isDelayed
                          ? "text-[var(--status-warning)]"
                          : "text-[var(--status-success)]"
                      }`}
                    >
                      {result.delayReason.isDelayed ? (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{delayLabel}</span>
                    </span>
                    <p className="mt-0.5 text-[var(--text-secondary)] leading-relaxed max-w-md sm:ml-auto">
                      {result.delayReason.summary}
                    </p>
                  </dd>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <dt className="text-[var(--text-secondary)]">Assigned rider</dt>
                  <dd className="text-right text-[var(--text-primary)]">
                    {rider ? (
                      <span>
                        {rider.name || "Assigned rider"}
                        {rider.availabilityStatus ? ` · ${rider.availabilityStatus}` : ""}
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">Unassigned</span>
                    )}
                  </dd>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <dt className="text-[var(--text-secondary)]">Rider location</dt>
                  <dd className="font-mono tabular-nums text-[var(--text-primary)]">
                    {riderLocation ? (
                      <span>
                        {formatCoord(riderLocation.latitude, 4)},{" "}
                        {formatCoord(riderLocation.longitude, 4)}{" "}
                        <span className="font-sans text-[var(--text-muted)]">
                          · {formatRelativeTime(riderLocation.recordedAt)}
                        </span>
                      </span>
                    ) : (
                      <span className="font-sans text-[var(--text-muted)]">Unavailable</span>
                    )}
                  </dd>
                </div>

                <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="text-[var(--text-secondary)]">Estimated arrival</dt>
                  <dd className="sm:text-right text-[var(--text-primary)] tabular-nums">
                    {result.tracking.etaMinutes !== null ? (
                      <>
                        <span className="font-mono font-medium">
                          ~{result.tracking.etaMinutes} min
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {" "}· straight-line approx. at {result.tracking.averageSpeedKmh} km/h
                        </span>
                      </>
                    ) : (
                      <span className="text-[var(--text-muted)]">Unavailable</span>
                    )}
                  </dd>
                </div>
              </dl>

              {unavailableLabels.length > 0 ? (
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Unavailable right now: {unavailableLabels.join(" · ")}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="flex h-full min-h-48 flex-col items-center justify-center text-center px-4 py-8">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                <MessageSquare className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Ask about your delivery
              </h3>
              <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)] leading-relaxed">
                Select an order or leave it on your most recent order, then ask a question.
                Responses are grounded directly in your live order, payment, dispatch, and
                tracking records.
              </p>
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}
