import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  Relation,
  UpdateDateColumn,
} from 'typeorm';
import type { ProductCategory } from '../common/domain';
import { numericTransformer } from '../database/transformers';

/**
 * Owned by the existing Customers module. The Orders module reads it and maintains
 * completedOrdersCount / abandonedOrdersCount.
 */
@Entity('customers')
export class Customer {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  id: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  /** Stored lower-cased; unique (case-insensitive). */
  @Column({ type: 'varchar', length: 320 })
  email: string;

  @Column({ type: 'varchar', length: 2 })
  deliveryCountry: string;

  @Column({ type: 'varchar', length: 3 })
  orderCurrency: string;

  @Column({ type: 'integer', default: 0 })
  completedOrdersCount: number;

  @Column({ type: 'integer', default: 0 })
  abandonedOrdersCount: number;

  @OneToMany(() => DiscountCoupon, (coupon) => coupon.customer)
  discountCoupons: Relation<DiscountCoupon[]>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('discount_coupons')
export class DiscountCoupon {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 64 })
  customerId: string;

  @ManyToOne(() => Customer, (customer) => customer.discountCoupons, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customer_id' })
  customer: Relation<Customer>;

  @Column({ type: 'varchar', length: 64 })
  code: string;

  @Column({ type: 'boolean', default: false })
  expired: boolean;

  @Column({ type: 'numeric', precision: 5, scale: 2, transformer: numericTransformer })
  discountPercentage: number;

  /** null = applies to the whole order; otherwise only to products of this category. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  category: ProductCategory | null;

  /**
   * Added by the Orders module (data structure extension): an unpaid order holds the coupon
   * so it cannot be used twice in parallel; it is released if that order expires.
   */
  @Column({ type: 'uuid', nullable: true })
  reservedByOrderId: string | null;

  /** Added by the Orders module: set when the order holding the coupon is paid. Coupons are single-use. */
  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
