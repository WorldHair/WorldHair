import { Body, Controller, Get, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { ModerateReviewDto } from './dto/moderate-review.dto';
import { ModeratedReviewDto, ReviewsService, UserBlockDto } from './reviews.service';

/**
 * "Signalement / modération avis (admin)" — the web admin's « Avis » page:
 * the reported reviews with who reported them and why, the hidden ones to
 * put back, and the decision on each. Every back-office tier: it is all a
 * moderator sees.
 */
@Roles('admin', 'admin_limited', 'moderator')
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('reported')
  listReported(): Promise<ModeratedReviewDto[]> {
    return this.reviews.listReported();
  }

  @Get('hidden')
  listHidden(): Promise<ModeratedReviewDto[]> {
    return this.reviews.listHidden();
  }

  /** Who blocked whom (« Bloquer cet utilisateur » in the app). */
  @Get('blocks')
  listBlocks(): Promise<UserBlockDto[]> {
    return this.reviews.listBlocks();
  }

  @Patch(':id/moderate')
  moderate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ModerateReviewDto): Promise<void> {
    return this.reviews.moderate(id, dto.decision);
  }
}
