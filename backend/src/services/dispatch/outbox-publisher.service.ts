import dispatchQueue from "../../queues/dispatch.queue";
import {
  claimPendingOutboxEvents,
  markOutboxEventPublished,
      } catch (retryError) {
        console.error(
          `Failed to schedule retry for ${event.id}:`,
          retryError
        );
      }
    }
  }
};