import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { CurrencyCode, ProductCategory } from '../common/domain';

/** Prices are in minor units (pence / cents) and exclude VAT. A missing price = not sold in that currency. */
export class PriceList {
  @Column({ type: 'integer', nullable: true })
  gbpMinor: number | null;

  @Column({ type: 'integer', nullable: true })
  eurMinor: number | null;
}

/** Owned by the existing Products module. The Orders module reads it and reserves stock. */
@Entity('products')
export class Product {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  id: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'text', default: '' })
  shortDescription: string;

  /** Can go below zero only when allowSellingWhenOutOfStock is true (back-orders); enforced by a CHECK constraint. */
  @Column({ type: 'integer' })
  inStock: number;

  @Column({ type: 'boolean', default: false })
  allowSellingWhenOutOfStock: boolean;

  @Column({ type: 'varchar', length: 32, nullable: true })
  category: ProductCategory | null;

  @Column(() => PriceList, { prefix: 'price' })
  priceList: PriceList;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

export function priceFor(product: Pick<Product, 'priceList'>, currency: CurrencyCode): number | null {
  const price = currency === 'GBP' ? product.priceList?.gbpMinor : product.priceList?.eurMinor;
  return price ?? null;
}
