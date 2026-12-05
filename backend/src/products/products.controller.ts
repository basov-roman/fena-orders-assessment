import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import type { ProductCategory } from '../common/domain';
import { Product } from './product.entity';

export class ProductDto {
  id: string;
  name: string;
  shortDescription: string;
  inStock: number;
  allowSellingWhenOutOfStock: boolean;
  category: ProductCategory | null;
  /** Minor units, excluding VAT. A missing currency means the product is not sold in it. */
  priceList: { gbpMinor?: number; eurMinor?: number };
}

/** Read-only catalogue for the storefront (product management belongs to the existing Products module). */
@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly dataSource: DataSource) {}

  @Get()
  @ApiOperation({ summary: 'List products with stock and prices' })
  async list(): Promise<ProductDto[]> {
    const products = await this.dataSource.getRepository(Product).find({ order: { name: 'ASC' } });
    return products.map((p) => ({
      id: p.id,
      name: p.name,
      shortDescription: p.shortDescription,
      inStock: p.inStock,
      allowSellingWhenOutOfStock: p.allowSellingWhenOutOfStock,
      category: p.category,
      priceList: {
        ...(p.priceList?.gbpMinor != null ? { gbpMinor: p.priceList.gbpMinor } : {}),
        ...(p.priceList?.eurMinor != null ? { eurMinor: p.priceList.eurMinor } : {}),
      },
    }));
  }
}
