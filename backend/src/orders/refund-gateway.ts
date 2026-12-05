import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { CurrencyCode } from '../common/domain';
import { APP_CONFIG, type AppConfig } from '../config/app-config';

export interface RefundRequest {
  /** Our refund id; real providers accept it as an idempotency key, so a retried call never refunds twice. */
  idempotencyKey: string;
  orderId: string;
  amountMinor: number;
  currency: CurrencyCode;
}

export abstract class RefundGateway {
  abstract refund(request: RefundRequest): Promise<{ providerReference: string }>;
}

/** Local stand-in for a payment provider's refund API: adds latency and optional random failures. */
@Injectable()
export class SimulatedRefundGateway extends RefundGateway {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    super();
  }

  async refund(request: RefundRequest): Promise<{ providerReference: string }> {
    await sleep(this.config.refunds.processingDelayMs);
    if (Math.random() < this.config.refunds.failureRate) {
      throw new Error('Simulated provider error: refund service temporarily unavailable');
    }
    return { providerReference: `re_${request.idempotencyKey.slice(0, 8)}${randomBytes(4).toString('hex')}` };
  }
}
