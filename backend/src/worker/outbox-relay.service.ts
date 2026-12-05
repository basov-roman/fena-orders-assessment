import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { DataSource, In } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { OutboxEvent } from '../outbox/outbox-event.entity';
import { EVENT_ROUTES, NOTIFICATIONS_QUEUE, REFUNDS_QUEUE } from './queues';

const PUBLISH_TIMEOUT_MS = 5_000;

/**
 * Moves committed outbox events to BullMQ queues.
 *  - FOR UPDATE SKIP LOCKED lets several worker instances relay in parallel without double work.
 *  - jobId = event id: re-publishing after a crash (job added, row not yet marked) is de-duplicated by BullMQ,
 *    and consumers are idempotent for the rare case the duplicate slips through.
 *  - If Redis is unavailable the transaction rolls back and the events wait in Postgres: nothing is lost.
 */
@Injectable()
export class OutboxRelayService {
  private readonly queues: Map<string, Queue>;

  constructor(
    private readonly dataSource: DataSource,
    @InjectQueue(NOTIFICATIONS_QUEUE) notificationsQueue: Queue,
    @InjectQueue(REFUNDS_QUEUE) refundsQueue: Queue,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.queues = new Map([
      [NOTIFICATIONS_QUEUE, notificationsQueue],
      [REFUNDS_QUEUE, refundsQueue],
    ]);
  }

  /** Publishes one batch; returns how many events were published. */
  async relayBatch(): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      const events = await manager
        .createQueryBuilder(OutboxEvent, 'e')
        .where('e.publishedAt IS NULL')
        .orderBy('e.createdAt', 'ASC')
        .limit(this.config.outbox.batchSize)
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getMany();
      if (events.length === 0) return 0;

      for (const event of events) {
        for (const queueName of EVENT_ROUTES[event.type] ?? []) {
          const queue = this.queues.get(queueName);
          if (!queue) throw new Error(`No queue registered for ${queueName}`);
          await withTimeout(queue.add(event.type, event.payload, { jobId: event.id }), PUBLISH_TIMEOUT_MS);
        }
      }
      await manager.update(OutboxEvent, { id: In(events.map((e) => e.id)) }, { publishedAt: new Date() });
      return events.length;
    });
  }
}

/** ioredis queues commands while disconnected; fail fast instead so the DB transaction does not hang. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Queue publish timed out after ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
