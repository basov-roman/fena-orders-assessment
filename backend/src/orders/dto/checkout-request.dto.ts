import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const MAX_QUANTITY_PER_LINE = 100;
export const MAX_LINES_PER_ORDER = 50;

export class OrderItemInputDto {
  /** Product id from the catalogue. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  productId: string;

  /** Whole units, 1–100 per product. */
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY_PER_LINE)
  quantity: number;
}

/** Same body for the price preview (quote) and for placing the order. */
export class CheckoutRequestDto {
  /** Must belong to an existing customer. Case-insensitive; surrounding spaces are ignored. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail()
  @MaxLength(320)
  email: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES_PER_ORDER)
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items: OrderItemInputDto[];

  /** Optional coupon code from the customer's coupons. Case-insensitive. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;
}
