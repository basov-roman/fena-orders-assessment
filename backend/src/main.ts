import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { DomainExceptionFilter } from './common/domain-exception.filter';
import { APP_CONFIG, type AppConfig } from './config/app-config';

/** Shared by main() and the integration tests, so tests exercise the same pipes and filters. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new DomainExceptionFilter());
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get<AppConfig>(APP_CONFIG);
  configureApp(app);
  app.enableCors({ origin: config.corsOrigin, exposedHeaders: ['Idempotent-Replayed'] });
  app.enableShutdownHooks();

  const swagger = new DocumentBuilder()
    .setTitle('Fena Orders API')
    .setDescription('Orders module: checkout, simulated payments, refunds and order management')
    .setVersion('1.0')
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, swagger));

  await app.listen(config.port);
  console.log(`API listening on http://localhost:${config.port}/api (docs: /api/docs)`);
}

if (require.main === module) {
  void bootstrap();
}
