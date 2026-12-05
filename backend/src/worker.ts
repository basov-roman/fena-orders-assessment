import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker/worker.module';

/** Entry point of the background worker: queue consumers + scheduled jobs, no HTTP server. */
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks(); // finish in-flight jobs and loops on SIGTERM (rolling deploys)
  new Logger('Worker').log('Worker started');
}

void bootstrap();
