import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { OrderExpirationService } from '../orders/order-expiration.service';
import { OutboxRelayService } from './outbox-relay.service';
import { PollingLoop } from './polling-loop';

/**
 * Time-driven work that must happen without any incoming request:
 *  - expire unpaid orders after the payment window;
 *  - relay outbox events to the queues.
 * Every worker instance runs both loops; the SQL (SKIP LOCKED + conditional updates) makes that safe.
 */
@Injectable()
export class BackgroundJobsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(BackgroundJobsService.name);
  private readonly loops: PollingLoop[];

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly expiration: OrderExpirationService,
    private readonly relay: OutboxRelayService,
  ) {
    this.loops = [
      new PollingLoop(
        'order-expiration',
        config.orders.expirationSweepIntervalMs,
        config.orders.expirationBatchSize,
        async () => {
          const expired = await this.expiration.expireOverdue(config.orders.expirationBatchSize);
          if (expired.length > 0) this.logger.log(`Expired ${expired.length} unpaid order(s): ${expired.join(', ')}`);
          return expired.length;
        },
        this.logger,
      ),
      new PollingLoop(
        'outbox-relay',
        config.outbox.pollIntervalMs,
        config.outbox.batchSize,
        () => this.relay.relayBatch(),
        this.logger,
      ),
    ];
  }

  onApplicationBootstrap(): void {
    this.loops.forEach((loop) => loop.start());
    this.logger.log('Background jobs started (order expiration, outbox relay)');
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all(this.loops.map((loop) => loop.stop()));
  }
}
