import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health.controller';
import { OrdersController } from './orders/orders.controller';
import { OrdersModule } from './orders/orders.module';
import { ProductsController } from './products/products.controller';

/**
 * HTTP API process. Stateless (all state in Postgres), so it can run as many instances as needed
 * behind a load balancer. It does not talk to Redis: side effects are written to the outbox and
 * executed by the worker process.
 */
@Module({
  imports: [AppConfigModule, DatabaseModule, OrdersModule],
  controllers: [ProductsController, OrdersController, HealthController],
})
export class AppModule {}
