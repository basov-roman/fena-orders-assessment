import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class SimulatePaymentDto {
  /** The result the simulated payment provider should return. */
  @IsIn(['success', 'failure'])
  outcome: 'success' | 'failure';

  /** Shown to the customer when outcome = failure. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  failureReason?: string;
}
