import { Inject, Injectable } from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  type CurrencyCode,
  type DeliveryCountry,
  isSupportedCurrency,
  isSupportedDeliveryCountry,
  normalizeEmail,
} from '../common/domain';
import { Errors } from '../common/errors';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { Customer, DiscountCoupon } from '../customers/customer.entity';
import { runSql } from '../database/sql';
import { priceFor, Product } from '../products/product.entity';
import { reserveStock } from '../products/stock';
import { CheckoutRequestDto, MAX_QUANTITY_PER_LINE } from './dto/checkout-request.dto';
import { OrderItem } from './entities/order-item.entity';
import { Order } from './entities/order.entity';
import { calculatePricing, PricingLineInput, PricingResult } from './pricing/pricing';
import { vatRateFor } from './pricing/vat';

export interface PreparedCheckout {
  customer: Customer;
  deliveryCountry: DeliveryCountry;
  currency: CurrencyCode;
  coupon: DiscountCoupon | null;
  pricing: PricingResult;
}

export interface PlaceOrderResult {
  orderId: string;
  /** false when an earlier request with the same Idempotency-Key already created the order. */
  created: boolean;
}

const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Turns a cart into a priced order. `quote` and `placeOrder` share the same validation and pricing,
 * so what the customer reviews is exactly what they are charged.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async quote(request: CheckoutRequestDto): Promise<PreparedCheckout> {
    return this.prepare(this.dataSource.manager, request);
  }

  async placeOrder(request: CheckoutRequestDto, idempotencyKey?: string): Promise<PlaceOrderResult> {
    if (idempotencyKey) {
      const replay = await this.findByIdempotencyKey(idempotencyKey, request);
      if (replay) return replay;
    }

    try {
      const orderId = await this.dataSource.transaction((manager) => this.createOrder(manager, request, idempotencyKey));
      return { orderId, created: true };
    } catch (error) {
      // Identical requests raced past the replay check (double click). The twin that lost failed on the unique
      // idempotency key, or on stock/coupon its sibling had just taken: it returns the winner's order instead.
      if (idempotencyKey) {
        const replay = await this.findByIdempotencyKey(idempotencyKey, request);
        if (replay) return replay;
      }
      throw error;
    }
  }

  private async createOrder(
    manager: EntityManager,
    request: CheckoutRequestDto,
    idempotencyKey: string | undefined,
  ): Promise<string> {
    const prepared = await this.prepare(manager, request);
    const { customer, pricing, coupon } = prepared;

    await reserveStock(
      manager,
      pricing.lines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
    );

    const now = new Date();
    const order = manager.create(Order, {
      id: randomUUID(),
      reference: generateReference(),
      customerId: customer.id,
      customerEmail: customer.email,
      customerName: customer.name,
      deliveryCountry: prepared.deliveryCountry,
      currency: prepared.currency,
      status: 'pending_payment',
      paymentStatus: 'pending',
      couponId: coupon?.id ?? null,
      couponCode: coupon?.code ?? null,
      couponDiscountPercentage: coupon?.discountPercentage ?? null,
      couponCategory: coupon?.category ?? null,
      vatRateBps: pricing.vatRateBps,
      subtotalMinor: pricing.subtotalMinor,
      discountMinor: pricing.discountMinor,
      netMinor: pricing.netMinor,
      vatMinor: pricing.vatMinor,
      totalMinor: pricing.totalMinor,
      idempotencyKey: idempotencyKey ?? null,
      expiresAt: new Date(now.getTime() + this.config.orders.paymentTtlSeconds * 1000),
      items: pricing.lines.map((line) =>
        manager.create(OrderItem, {
          productId: line.productId,
          productName: line.productName,
          productCategory: line.category,
          unitPriceMinor: line.unitPriceMinor,
          quantity: line.quantity,
          subtotalMinor: line.subtotalMinor,
          discountMinor: line.discountMinor,
          netMinor: line.netMinor,
        }),
      ),
    });
    await manager.save(order);

    if (coupon) {
      // Reserve the coupon for this order; a parallel order with the same coupon gets 0 rows.
      const { affected } = await runSql(
        manager,
        `UPDATE discount_coupons
            SET reserved_by_order_id = $2, updated_at = now()
          WHERE id = $1 AND reserved_by_order_id IS NULL AND used_at IS NULL AND NOT expired`,
        [coupon.id, order.id],
      );
      if (affected === 0) throw Errors.couponAlreadyUsed(coupon.code);
    }

    return order.id;
  }

  /** Validates the request against current data and prices it. Throws DomainError on the first problem. */
  async prepare(manager: EntityManager, request: CheckoutRequestDto): Promise<PreparedCheckout> {
    const customer = await manager
      .createQueryBuilder(Customer, 'c')
      .where('lower(c.email) = :email', { email: normalizeEmail(request.email) })
      .getOne();
    if (!customer) throw Errors.customerNotFound();
    if (!isSupportedDeliveryCountry(customer.deliveryCountry)) {
      throw Errors.unsupportedDeliveryCountry(customer.deliveryCountry);
    }
    if (!isSupportedCurrency(customer.orderCurrency)) throw Errors.unsupportedCurrency(customer.orderCurrency);
    const deliveryCountry = customer.deliveryCountry;
    const currency = customer.orderCurrency;

    const items = mergeDuplicateLines(request.items);
    const products = await manager.findBy(Product, { id: In(items.map((i) => i.productId)) });
    const productsById = new Map(products.map((p) => [p.id, p]));

    const lines: PricingLineInput[] = items.map((item) => {
      const product = productsById.get(item.productId);
      if (!product) throw Errors.productNotFound(item.productId);
      const unitPriceMinor = priceFor(product, currency);
      if (unitPriceMinor === null) throw Errors.productNotAvailableInCurrency(product.id, product.name, currency);
      if (!product.allowSellingWhenOutOfStock && product.inStock < item.quantity) {
        throw Errors.insufficientStock(product.id, product.name, product.inStock);
      }
      return {
        productId: product.id,
        productName: product.name,
        category: product.category,
        unitPriceMinor,
        quantity: item.quantity,
      };
    });

    const coupon = await this.resolveCoupon(manager, customer, request.couponCode, lines);
    const pricing = calculatePricing(
      lines,
      vatRateFor(deliveryCountry),
      coupon
        ? { code: coupon.code, discountPercentage: coupon.discountPercentage, category: coupon.category }
        : null,
    );

    return { customer, deliveryCountry, currency, coupon, pricing };
  }

  private async resolveCoupon(
    manager: EntityManager,
    customer: Customer,
    rawCode: string | undefined,
    lines: PricingLineInput[],
  ): Promise<DiscountCoupon | null> {
    const code = rawCode?.trim();
    if (!code) return null;

    const coupon = await manager
      .createQueryBuilder(DiscountCoupon, 'dc')
      .where('dc.customer_id = :customerId', { customerId: customer.id })
      .andWhere('upper(dc.code) = upper(:code)', { code })
      .getOne();
    if (!coupon) throw Errors.couponNotFound(code);
    if (coupon.expired) throw Errors.couponExpired(coupon.code);
    if (coupon.usedAt || coupon.reservedByOrderId) throw Errors.couponAlreadyUsed(coupon.code);
    if (coupon.category && !lines.some((line) => line.category === coupon.category)) {
      throw Errors.couponNotApplicable(coupon.code, coupon.category);
    }
    return coupon;
  }

  private async findByIdempotencyKey(
    idempotencyKey: string,
    request: CheckoutRequestDto,
  ): Promise<PlaceOrderResult | null> {
    const existing = await this.dataSource.getRepository(Order).findOne({
      where: { idempotencyKey },
      select: { id: true, customerEmail: true },
    });
    if (!existing) return null;
    if (existing.customerEmail !== normalizeEmail(request.email)) throw Errors.idempotencyKeyReused();
    return { orderId: existing.id, created: false };
  }
}

function mergeDuplicateLines(items: CheckoutRequestDto['items']): CheckoutRequestDto['items'] {
  const merged = new Map<string, number>();
  for (const item of items) {
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity);
  }
  return [...merged.entries()].map(([productId, quantity]) => {
    if (quantity > MAX_QUANTITY_PER_LINE) throw Errors.quantityLimitExceeded(productId, MAX_QUANTITY_PER_LINE);
    return { productId, quantity };
  });
}

function generateReference(): string {
  let suffix = '';
  for (let i = 0; i < 8; i++) suffix += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  return `FO-${suffix}`;
}
