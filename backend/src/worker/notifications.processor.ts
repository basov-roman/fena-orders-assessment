import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import type { NotificationType } from '../notifications/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import type { NotificationRetryPayload, OrderEventPayload, OutboxEventType } from '../outbox/outbox-event.entity';
import { NOTIFICATIONS_QUEUE } from './queues';

type NotificationJob = Job<OrderEventPayload | NotificationRetryPayload, string, OutboxEventType>;

function notificationTypeFor(job: NotificationJob): NotificationType {
  switch (job.name) {
    case 'order.paid':
      return 'order_confirmation';
    case 'order.refunded':
      return 'refund_confirmation';
    case 'notification.retry_requested':
      return (job.data as NotificationRetryPayload).notificationType;
    default:
      throw new UnrecoverableError(`Unexpected job "${job.name}" on the ${NOTIFICATIONS_QUEUE} queue`);
  }
}

/** Sends customer emails. A thrown error makes BullMQ retry with exponential backoff (see worker.module.ts). */
@Processor(NOTIFICATIONS_QUEUE, { concurrency: 5 })
export class NotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsProcessor.name);

  constructor(private readonly notifications: NotificationsService) {
    super();
  }

  async process(job: NotificationJob): Promise<string> {
    return this.notifications.send(notificationTypeFor(job), job.data.orderId);
  }

  @OnWorkerEvent('failed')
  async onFailed(job: NotificationJob | undefined, error: Error): Promise<void> {
    if (!job) return;
    const maxAttempts = job.opts.attempts ?? 1;
    if (job.attemptsMade < maxAttempts && !(error instanceof UnrecoverableError)) {
      this.logger.warn(
        `Email job ${job.id} (${job.name}) failed, attempt ${job.attemptsMade}/${maxAttempts}; will retry: ${error.message}`,
      );
      return;
    }
    await this.notifications.markFailed(notificationTypeFor(job), job.data.orderId, error.message);
  }
}
