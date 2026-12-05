import { resolve } from 'node:path';
import dataSource from '../data-source';
import { DEFAULT_SEED_DIR, readJson, seed, SeedCustomer, SeedProduct } from './seed-loader';

/**
 * Loads customers and products in the structure given in the brief. Idempotent.
 *
 *   npm run db:seed                                          # bundled demo data
 *   npm run db:seed -- --reset                               # wipe orders and reload demo data
 *   npm run db:seed -- --customers a.json --products b.json  # load other data (e.g. Fena's own)
 */
function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  const customers = readJson<SeedCustomer[]>(argValue('--customers') ?? resolve(DEFAULT_SEED_DIR, 'customers.json'));
  const products = readJson<SeedProduct[]>(argValue('--products') ?? resolve(DEFAULT_SEED_DIR, 'products.json'));
  const reset = process.argv.includes('--reset');

  await dataSource.initialize();
  try {
    await seed(dataSource, customers, products, reset);
    console.log(`Seeded ${customers.length} customers and ${products.length} products${reset ? ' (database reset)' : ''}.`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
