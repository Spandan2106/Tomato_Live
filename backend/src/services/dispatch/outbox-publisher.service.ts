import dispatchQueue from "../../queues/dispatch.queue";
import {
  claimPendingOutboxEvents,
  markOutboxEventPublished,
  scheduleOutboxRetry
} from "../../repositories/dispatch/outbox.repository";
import { persistTerminalDispatchJobFailure } from "./dispatch-job-failure.service";

const reconcileTerminalDispatchFailures = async (): Promise<void> => {
  const failedJobs = await dispatchQueue.getFailed(0, 49);

  for (const job of failedJobs) {
    try {
      await persistTerminalDispatchJobFailure(job);
      console.log(`Terminal dispatch failure recorded: ${job.id}`);
    } catch (error) {
      console.error(`Failed to reconcile terminal dispatch job ${job.id}:`, error);
    }
  }
};

export const publishPendingOutboxEvents = async (): Promise<void> => {
  try {
    await reconcileTerminalDispatchFailures();
  } catch (error) {
    console.error("Failed to inspect terminal dispatch jobs:", error);
  }

  const events = await claimPendingOutboxEvents(10);

  for (const event of events) {
    try {
      if (
        event.event_type !== "ORDER_CREATED" &&
        event.event_type !== "ORDER_REDISPATCH"
      ) {
        throw new Error(`Unsupported event type: ${event.event_type}`);
      }

      await dispatchQueue.add(
        event.event_type,
        {
          outboxId: event.id,
          orderId: event.order_id
        },
        {
          jobId: `outbox-${event.id}`
        }
      );

      await markOutboxEventPublished(event.id, event.attempts);

      console.log(
        `Outbox event published: ${event.event_type} | ${event.id}`
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown publishing error";

      console.error(
        `Failed to publish outbox event ${event.id}:`,
        message
      );

      try {
        const delay = Math.min(60000, 1000 * 2 ** Math.min(event.attempts, 6));
        await scheduleOutboxRetry(event.id, delay, message, event.attempts);
      } catch (retryError) {
        console.error(
          `Failed to schedule retry for ${event.id}:`,
          retryError
        );
      }
    }
  }
};
