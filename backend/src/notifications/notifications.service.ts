import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Errors } from '../common/errors';
import { Order } from '../orders/entities/order.entity';
import { OutboxService } from '../outbox/outbox.service';
import { EmailSender } from './email-sender';
import { orderConfirmationEmail, refundConfirmationEmail } from './email-templates';
import { Notification, NotificationType } from './notification.entity';

/**
 * Customer emails. Delivery is at-least-once:
 *  - the triggering event is durable (outbox) and the queue retries with exponential backoff;
 *  - the notifications row makes sending idempotent (already "sent" => skip);
 *  - after the last retry the row is marked "failed" (dead letter) and can be re-sent from the UI/API.
 * A provider-side idempotency key would remove the small window for a duplicate email in production.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly sender: EmailSender,
    private readonly outbox: OutboxService,
  ) {}

  async send(type: NotificationType, orderId: string): Promise<'sent' | 'skipped'> {
    const order = await this.dataSource.getRepository(Order).findOne({
      where: { id: orderId },
      relations: { items: true },
    });
    if (!order) {
      this.logger.warn(`Order ${orderId} not found; ${type} email skipped`);
      return 'skipped';
    }

    const repo = this.dataSource.getRepository(Notification);
    await repo
      .createQueryBuilder()
      .insert()
      .values({ orderId, type, recipient: order.customerEmail, status: 'pending' })
      .orIgnore() // ON CONFLICT (order_id, type) DO NOTHING
      .execute();
    const notification = await repo.findOneByOrFail({ orderId, type });
    if (notification.status === 'sent') return 'skipped';

    await repo.increment({ id: notification.id }, 'attempts', 1);
    const content = type === 'order_confirmation' ? orderConfirmationEmail(order) : refundConfirmationEmail(order);
    try {
      await this.sender.send({ to: notification.recipient, ...content });
    } catch (error) {
      await repo.update({ id: notification.id }, { lastError: errorMessage(error) });
      throw error; // let the queue retry with backoff
    }
    await repo.update({ id: notification.id }, { status: 'sent', sentAt: new Date(), lastError: null });
    this.logger.log(`Sent ${type} email for order ${order.reference} to ${notification.recipient}`);
    return 'sent';
  }

  /** All retries used up: keep the record as "failed" so it is visible and can be re-sent. */
  async markFailed(type: NotificationType, orderId: string, reason: string): Promise<void> {
    await this.dataSource
      .getRepository(Notification)
      .createQueryBuilder()
      .update()
      .set({ status: 'failed', lastError: reason })
      .where('order_id = :orderId AND type = :type AND status <> :sent', { orderId, type, sent: 'sent' })
      .execute();
    this.logger.error(`${type} email for order ${orderId} failed permanently: ${reason}`);
  }

  /** Re-queues a failed email (manual dead-letter replay). */
  async retry(orderId: string, type: NotificationType): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const notification = await manager.findOne(Notification, {
        where: { orderId, type },
        lock: { mode: 'pessimistic_write' },
      });
      if (!notification) throw Errors.notificationNotRetryable('not_created');
      if (notification.status !== 'failed') throw Errors.notificationNotRetryable(notification.status);
      await manager.update(Notification, { id: notification.id }, { status: 'pending', lastError: null });
      await this.outbox.record(manager, 'notification.retry_requested', orderId, {
        orderId,
        notificationType: type,
      });
    });
  }

  async listForOrder(orderId: string): Promise<Notification[]> {
    return this.dataSource.getRepository(Notification).find({ where: { orderId }, order: { createdAt: 'ASC' } });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
