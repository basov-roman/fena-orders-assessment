import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const OUTBOX_EVENT_TYPES = [
  'order.paid',
  'order.refunded',
  'refund.requested',
  'notification.retry_requested',
] as const;
export type OutboxEventType = (typeof OUTBOX_EVENT_TYPES)[number];

export interface OrderEventPayload {
  orderId: string;
}

export interface RefundRequestedPayload {
  orderId: string;
  refundId: string;
}

export interface NotificationRetryPayload {
  orderId: string;
  notificationType: 'order_confirmation' | 'refund_confirmation';
}

export type OutboxPayload = OrderEventPayload | RefundRequestedPayload | NotificationRetryPayload;

/**
 * Transactional outbox: written in the same DB transaction as the state change it describes,
 * then relayed to the message queue by the worker. This avoids the "dual write" problem — an event
 * cannot be lost if the queue is down, and cannot be published for a change that was rolled back.
 */
@Entity('outbox_events')
export class OutboxEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 64 })
  type: OutboxEventType;

  @Column({ type: 'uuid' })
  aggregateId: string;

  @Column({ type: 'jsonb' })
  payload: OutboxPayload;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @Column({ type: 'integer', default: 0 })
  publishAttempts: number;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;
}
