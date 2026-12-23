import { Type } from 'class-transformer';
import { IsNumber, Max, Min, ValidateNested } from 'class-validator';

/** Euros TTC a month, two decimals at most, like Stripe's cents. */
class MonthlyPricesDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(9999)
  solo!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(9999)
  team!: number;
}

/** Percent off N months at the monthly price; below 100, or the period would be free. */
class DiscountsDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(90)
  quarterly!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(90)
  semiannual!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(90)
  yearly!: number;
}

/** The admin's « Gestion des abonnements » (stripe-catalog.ts's SubscriptionPricing). */
export class UpdatePricingDto {
  @ValidateNested()
  @Type(() => MonthlyPricesDto)
  monthly!: MonthlyPricesDto;

  @ValidateNested()
  @Type(() => DiscountsDto)
  discounts!: DiscountsDto;
}
