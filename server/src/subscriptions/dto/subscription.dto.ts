import { IsIn, IsOptional } from 'class-validator';
import { SUBSCRIPTION_PLANS } from '../stripe-catalog';
import { SubscriptionPlan } from '../subscription-state';
import { SubscriptionTier } from '../tiers';

/** Which price Stripe Checkout starts with: a tier's, for 1, 3, 6 or 12 months. */
export class CreateCheckoutSessionDto {
  /** Absent: Solo, what a website from before tiers asks for. */
  @IsOptional()
  @IsIn(['solo', 'team'])
  tier?: SubscriptionTier;

  @IsIn(SUBSCRIPTION_PLANS)
  plan!: SubscriptionPlan;
}
