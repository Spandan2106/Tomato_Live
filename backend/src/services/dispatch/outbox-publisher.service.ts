import dispatchQueue from "../../queues/dispatch.queue";
import {
  claimPendingOutboxEvents,
  markOutboxEventPublished,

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