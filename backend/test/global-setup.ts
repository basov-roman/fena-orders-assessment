import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../src/database/typeorm.options';

/** Recreates the test schema from the real migrations once per test run. */
export default async function globalSetup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://fena:fena@localhost:5433/fena_orders_test';
  if (!new URL(url).pathname.endsWith('_test')) {
    throw new Error(`Refusing to reset a database whose name does not end with "_test": ${url}`);
  }
  const dataSource = new DataSource(buildDataSourceOptions(url, 2));
  try {
    await dataSource.initialize();
  } catch (error) {
    throw new Error(
      `Cannot connect to the test database (${url}). Start the infrastructure first: npm run infra:up\n${String(error)}`,
    );
  }
  await dataSource.query('DROP SCHEMA public CASCADE');
  await dataSource.query('CREATE SCHEMA public');
  await dataSource.runMigrations();
  await dataSource.destroy();
}
