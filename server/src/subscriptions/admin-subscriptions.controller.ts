import { Body, Controller, Get, Put } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { UpdatePricingDto } from './dto/update-pricing.dto';
import { AdminPricingView, SubscriptionCatalogService } from './subscription-catalog.service';
import { AdminSubscriptionSummary, SubscriptionsService } from './subscriptions.service';

/**
 * "Vue abonnements coiffeurs (statut, échéance)" — read-only: Stripe is where
 * a subscription changes, and each row links to its customer there. Both
 * admin tiers via `@Roles('admin', 'admin_limited')`, enforced by the global
 * `RolesGuard`. The prices themselves (« Gestion des abonnements ») are the
 * main admin's alone.
 */
@Roles('admin', 'admin_limited')
@Controller('admin/subscriptions')
export class AdminSubscriptionsController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly catalog: SubscriptionCatalogService,
  ) {}

  @Get()
  list(): Promise<AdminSubscriptionSummary[]> {
    return this.subscriptions.listAllForAdmin();
  }

  @Get('pricing')
  @Roles('admin')
  getPricing(): Promise<AdminPricingView> {
    return this.catalog.getPricing();
  }

  @Put('pricing')
  @Roles('admin')
  updatePricing(@Body() dto: UpdatePricingDto): Promise<AdminPricingView> {
    return this.catalog.updatePricing(dto);
  }
}
