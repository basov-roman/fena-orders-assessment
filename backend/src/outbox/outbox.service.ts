import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { OutboxEvent, OutboxEventType, OutboxPayload } from './outbox-event.entity';

@Injectable()
export class OutboxService {
  /**
   * Must be called with the EntityManager of the transaction that performs the state change,
   * so the event is committed (or rolled back) together with it.
   */
  async record(
    manager: EntityManager,
    type: OutboxEventType,
    aggregateId: string,
    payload: OutboxPayload,
  ): Promise<void> {
    await manager.insert(OutboxEvent, { type, aggregateId, payload });
  }
}
