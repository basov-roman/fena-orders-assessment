import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { normalizeEmail } from '../common/domain';
import { Errors } from '../common/errors';
import { runSql } from '../database/sql';
import { NotificationsService } from '../notifications/notifications.service';
import type { ListOrdersQueryDto } from './dto/list-orders.query';
import type { OrderDetailsDto, OrderListDto } from './dto/order-responses';
import { Order } from './entities/order.entity';
import { toOrderDetailsDto, toOrderSummaryDto } from './order.mapper';

/** Read side of the Orders module (list and details). */
@Injectable()
export class OrdersQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  async list(query: ListOrdersQueryDto): Promise<OrderListDto> {
    const qb = this.dataSource
      .getRepository(Order)
      .createQueryBuilder('o')
      .orderBy('o.createdAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize);
    if (query.email) qb.andWhere('o.customer_email = :email', { email: normalizeEmail(query.email) });
    if (query.paymentStatus) qb.andWhere('o.payment_status = :status', { status: query.paymentStatus });

    const [orders, total] = await qb.getManyAndCount();
    const counts = await this.itemCounts(orders.map((o) => o.id));
    return {
      items: orders.map((order) => toOrderSummaryDto(order, counts.get(order.id) ?? 0)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async get(orderId: string): Promise<OrderDetailsDto> {
    const order = await this.dataSource.getRepository(Order).findOne({
      where: { id: orderId },
      relations: { items: true, paymentAttempts: true, refunds: true },
    });
    if (!order) throw Errors.orderNotFound(orderId);
    const notifications = await this.notifications.listForOrder(orderId);
    return toOrderDetailsDto(order, notifications);
  }

  private async itemCounts(orderIds: string[]): Promise<Map<string, number>> {
    if (orderIds.length === 0) return new Map();
    const { rows } = await runSql<{ order_id: string; units: number }>(
      this.dataSource.manager,
      `SELECT order_id, SUM(quantity)::int AS units FROM order_items WHERE order_id = ANY($1::uuid[]) GROUP BY order_id`,
      [orderIds],
    );
    return new Map(rows.map((r) => [r.order_id, r.units]));
  }
}
