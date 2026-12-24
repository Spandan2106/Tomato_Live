import { recordTerminalDispatchFailure } from "../../repositories/dispatch/outbox.repository";

export interface FailedDispatchJob {
  id?: string;
  data?: {
    outboxId?: unknown;
    orderId?: unknown;
  } | null;
  attemptsMade: number;
  failedReason?: string;
  stacktrace?: string[] | null;
  remove(): Promise<void>;
}

export const persistTerminalDispatchJobFailure = async (
  job: FailedDispatchJob,
  error?: Error
): Promise<void> => {
  if (!job.id) {
    throw new Error("Terminal dispatch job has no ID");
  }

  await recordTerminalDispatchFailure({
    jobId: job.id,
    outboxId: typeof job.data?.outboxId === "string" ? job.data.outboxId : null,
    orderId: typeof job.data?.orderId === "string" ? job.data.orderId : null,
    attempts: job.attemptsMade,
    reason: error?.message || job.failedReason || "Dispatch job failed without a reason",
    stack: error?.stack ?? job.stacktrace?.join("\n") ?? null
  });

  await job.remove();
};
