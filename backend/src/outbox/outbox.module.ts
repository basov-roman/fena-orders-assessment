import { Module } from '@nestjs/common';
import { OutboxService } from './outbox.service';

/** Writing side of the outbox (used by the API). The relay to the queue lives in the worker. */
@Module({
  providers: [OutboxService],
  exports: [OutboxService],
})
export class OutboxModule {}
