import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation } from 'typeorm';
import type { ProductCategory } from '../../common/domain';
import { Order } from './order.entity';

@Entity('order_items')
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  orderId: string;

  @ManyToOne(() => Order, (order) => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order>;

  @Column({ type: 'varchar', length: 64 })
  productId: string;

  @Column({ type: 'varchar', length: 200 })
  productName: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  productCategory: ProductCategory | null;

  /** Unit price excluding VAT at the moment the order was placed. */
  @Column({ type: 'integer' })
  unitPriceMinor: number;

  @Column({ type: 'integer' })
  quantity: number;

  @Column({ type: 'integer' })
  subtotalMinor: number;

  @Column({ type: 'integer' })
  discountMinor: number;

  /** subtotal - discount, excluding VAT. */
  @Column({ type: 'integer' })
  netMinor: number;
}
