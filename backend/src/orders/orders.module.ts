import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { OutboxModule } from '../outbox/outbox.module';
import { CheckoutService } from './checkout.service';
import { OrderExpirationService } from './order-expiration.service';
import { OrdersQueryService } from './orders-query.service';
import { PaymentsService } from './payments.service';
import { RefundGateway, SimulatedRefundGateway } from './refund-gateway';
import { RefundsService } from './refunds.service';

/** Orders domain services, shared by the HTTP API and the background worker. */
@Module({
  imports: [OutboxModule, NotificationsModule],
  providers: [
    CheckoutService,
    PaymentsService,
    RefundsService,
    OrdersQueryService,
    OrderExpirationService,
    { provide: RefundGateway, useClass: SimulatedRefundGateway },
  ],
  exports: [
    CheckoutService,
    PaymentsService,
    RefundsService,
    OrdersQueryService,
    OrderExpirationService,
    NotificationsModule,
  ],
})
export class OrdersModule {}
