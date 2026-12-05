import { DataSourceOptions } from 'typeorm';
import { Customer, DiscountCoupon } from '../customers/customer.entity';
import { Notification } from '../notifications/notification.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { Order } from '../orders/entities/order.entity';
import { PaymentAttempt } from '../orders/entities/payment-attempt.entity';
import { Refund } from '../orders/entities/refund.entity';
import { OutboxEvent } from '../outbox/outbox-event.entity';
import { Product } from '../products/product.entity';
import { InitialSchema1796428800000 } from './migrations/1796428800000-InitialSchema';
import { SnakeNamingStrategy } from './snake-naming.strategy';

export const ENTITIES = [
  Customer,
  DiscountCoupon,
  Product,
  Order,
  OrderItem,
  PaymentAttempt,
  Refund,
  Notification,
  OutboxEvent,
];

/** Listed explicitly (not globbed) so the same list works under ts-node, Jest and compiled JS. */
export const MIGRATIONS = [InitialSchema1796428800000];

export function buildDataSourceOptions(databaseUrl: string, poolSize = 10): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    namingStrategy: new SnakeNamingStrategy(),
    // Schema changes only via migrations, run as a separate release step (never on app start-up,
    // where several instances would race each other).
    synchronize: false,
    migrationsRun: false,
    // Tests provoke constraint violations on purpose; do not flood their output.
    logging: process.env.NODE_ENV === 'test' ? false : ['error', 'warn'],
    extra: { max: poolSize },
  };
}
