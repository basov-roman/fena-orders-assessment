import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import type { NotificationType } from '../notifications/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { CheckoutService } from './checkout.service';
import { CheckoutRequestDto } from './dto/checkout-request.dto';
import { ListOrdersQueryDto } from './dto/list-orders.query';
import { OrderDetailsDto, OrderListDto, PaymentResultDto, QuoteDto } from './dto/order-responses';
import { SimulatePaymentDto } from './dto/payment-request.dto';
import { toPaymentAttemptDto, toQuoteDto } from './order.mapper';
import { OrdersQueryService } from './orders-query.service';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  required: false,
  description: 'Unique per user action (e.g. a UUID). Repeating a request with the same key returns the first result.',
};

function validIdempotencyKey(key: string | undefined): string | undefined {
  if (key === undefined || key === '') return undefined;
  if (key.length > 128) throw new BadRequestException('Idempotency-Key must be at most 128 characters');
  return key;
}

@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly payments: PaymentsService,
    private readonly refunds: RefundsService,
    private readonly queries: OrdersQueryService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('quote')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Price a cart for review (products, discount, VAT, total) without creating an order' })
  async quote(@Body() body: CheckoutRequestDto): Promise<QuoteDto> {
    return toQuoteDto(await this.checkout.quote(body), this.config.orders.paymentTtlSeconds);
  }

  @Post()
  @ApiOperation({ summary: 'Place an order: reserves stock and the coupon, opens a 10-minute payment window' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  async create(
    @Body() body: CheckoutRequestDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OrderDetailsDto> {
    const { orderId, created } = await this.checkout.placeOrder(body, validIdempotencyKey(idempotencyKey));
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    if (!created) res.setHeader('Idempotent-Replayed', 'true');
    return this.queries.get(orderId);
  }

  @Get()
  @ApiOperation({ summary: 'List orders, newest first' })
  list(@Query() query: ListOrdersQueryDto): Promise<OrderListDto> {
    return this.queries.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Order details, statuses and available actions' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<OrderDetailsDto> {
    return this.queries.get(id);
  }

  @Post(':id/payments')
  @ApiOperation({ summary: 'Simulate a successful or failed payment attempt' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  async pay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SimulatePaymentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<PaymentResultDto> {
    const attempt = await this.payments.attempt(id, body, validIdempotencyKey(idempotencyKey));
    return { attempt: toPaymentAttemptDto(attempt), order: await this.queries.get(id) };
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Request a full refund of a paid order (processed asynchronously)' })
  async refund(@Param('id', ParseUUIDPipe) id: string): Promise<OrderDetailsDto> {
    await this.refunds.request(id);
    return this.queries.get(id);
  }

  @Post(':id/notifications/:type/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Re-send an email whose delivery failed after all retries' })
  @ApiParam({ name: 'type', enum: ['order_confirmation', 'refund_confirmation'] })
  async retryNotification(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('type') type: string,
  ): Promise<OrderDetailsDto> {
    if (type !== 'order_confirmation' && type !== 'refund_confirmation') {
      throw new BadRequestException('Unknown notification type');
    }
    await this.notifications.retry(id, type as NotificationType);
    return this.queries.get(id);
  }
}
