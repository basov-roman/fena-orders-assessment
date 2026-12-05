import 'reflect-metadata';
import { config as loadDotenv } from 'dotenv';
import { DataSource } from 'typeorm';
import { loadConfig } from '../config/app-config';
import { buildDataSourceOptions } from './typeorm.options';

loadDotenv({ quiet: true });

/** Used by the TypeORM CLI (`npm run db:migrate`) and the seed script. */
export default new DataSource(buildDataSourceOptions(loadConfig().databaseUrl, 2));
