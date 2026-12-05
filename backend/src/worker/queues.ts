import type { OutboxEventType } from '../outbox/outbox-event.entity';

export const NOTIFICATIONS_QUEUE = 'notifications';
export const REFUNDS_QUEUE = 'refunds';

/**
 * Which queues receive each outbox event (fan-out). Adding a new consumer of an event
 * (analytics, warehouse, ...) is a new queue here — the code that emits the event does not change.
 */
export const EVENT_ROUTES: Record<OutboxEventType, readonly string[]> = {
  'order.paid': [NOTIFICATIONS_QUEUE],
  'order.refunded': [NOTIFICATIONS_QUEUE],
  'refund.requested': [REFUNDS_QUEUE],
  'notification.retry_requested': [NOTIFICATIONS_QUEUE],
};
