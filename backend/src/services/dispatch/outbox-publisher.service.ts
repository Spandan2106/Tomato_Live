import dispatchQueue from "../../queues/dispatch.queue";
import {
  claimPendingOutboxEvents,
  markOutboxEventPublished,
  scheduleOutboxRetry
} from "../../repositories/dispatch/outbox.repository";

export const publishPendingOutboxEvents = async (): Promise<void> => {
  const events = await claimPendingOutboxEvents(10);

  for (const event of events) {
    try {
      await dispatchQueue.add(
        "ORDER_CREATED",
        {
          outboxId: event.id,
          orderId: event.order_id
        },
        {
          jobId: `outbox-${event.id}`
        }
      );

      await markOutboxEventPublished(event.id);

      console.log(`Outbox event published: ${event.id}`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown publishing error";

      console.error(`Failed to publish outbox event ${event.id}:`, message);

      try {
        await scheduleOutboxRetry(event.id, 5000, message.slice(0, 2000));
      } catch (retryError) {
        console.error(
          `Failed to schedule retry for ${event.id}:`,
          retryError
        );
      }
    }
  }
};