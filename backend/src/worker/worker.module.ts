import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { AppConfigModule } from '../config/config.module';
import { DatabaseModule } from '../database/database.module';
import { OrdersModule } from '../orders/orders.module';
import { BackgroundJobsService } from './background-jobs.service';
import { NotificationsProcessor } from './notifications.processor';
import { OutboxRelayService } from './outbox-relay.service';
import { NOTIFICATIONS_QUEUE, REFUNDS_QUEUE } from './queues';
import { RefundsProcessor } from './refunds.processor';

const DAY_SECONDS = 24 * 60 * 60;

/**
 * Background worker process: no HTTP. Scales independently of the API
 * (e.g. more instances when the email or refund backlog grows).
 */
@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    OrdersModule,
    BullModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        connection: { host: config.redis.host, port: config.redis.port, maxRetriesPerRequest: null },
      }),
    }),
    BullModule.registerQueueAsync(
      {
        name: NOTIFICATIONS_QUEUE,
        inject: [APP_CONFIG],
        useFactory: (config: AppConfig) => ({
          defaultJobOptions: {
            attempts: config.email.maxAttempts,
            backoff: { type: 'exponential', delay: 2_000 }, // 2s, 4s, 8s, 16s, 32s ...
            removeOnComplete: { age: DAY_SECONDS, count: 1_000 },
            removeOnFail: { age: 7 * DAY_SECONDS }, // failed jobs kept for inspection (dead letters)
          },
        }),
      },
      {
        name: REFUNDS_QUEUE,
        inject: [APP_CONFIG],
        useFactory: (config: AppConfig) => ({
          defaultJobOptions: {
            attempts: config.refunds.maxAttempts,
            backoff: { type: 'exponential', delay: 3_000 },
            removeOnComplete: { age: DAY_SECONDS, count: 1_000 },
            removeOnFail: { age: 7 * DAY_SECONDS },
          },
        }),
      },
    ),
  ],
  providers: [OutboxRelayService, BackgroundJobsService, NotificationsProcessor, RefundsProcessor],
})
export class WorkerModule {}
