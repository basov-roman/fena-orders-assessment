import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_CONFIG, loadConfig } from './app-config';

/** Loads `.env` (if present) and exposes a typed, validated AppConfig under the APP_CONFIG token. */
@Global()
@Module({
  imports: [ConfigModule.forRoot({ envFilePath: ['.env'], ignoreEnvFile: false })],
  providers: [{ provide: APP_CONFIG, useFactory: () => loadConfig(process.env) }],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}
