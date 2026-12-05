import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { RefundsService } from '../orders/refunds.service';
import type { RefundRequestedPayload } from '../outbox/outbox-event.entity';
import { REFUNDS_QUEUE } from './queues';

type RefundJob = Job<RefundRequestedPayload, string>;

/** Calls the (simulated) provider for each requested refund; failures are retried with backoff. */
@Processor(REFUNDS_QUEUE, { concurrency: 3 })
export class RefundsProcessor extends WorkerHost {
  private readonly logger = new Logger(RefundsProcessor.name);

  constructor(private readonly refunds: RefundsService) {
    super();
  }

  async process(job: RefundJob): Promise<string> {
    const result = await this.refunds.process(job.data.refundId);
    if (result === 'succeeded') this.logger.log(`Refund ${job.data.refundId} for order ${job.data.orderId} succeeded`);
    return result;
  }

  @OnWorkerEvent('failed')
  async onFailed(job: RefundJob | undefined, error: Error): Promise<void> {
    if (!job) return;
    const maxAttempts = job.opts.attempts ?? 1;
    if (job.attemptsMade < maxAttempts) {
      this.logger.warn(`Refund job ${job.id} failed, attempt ${job.attemptsMade}/${maxAttempts}; will retry: ${error.message}`);
      return;
    }
    await this.refunds.markFailed(job.data.refundId, error.message);
  }
}
