import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import type { CreatableAdminTier } from './admin-user.dto';

export class CreateAdminDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  /** « Admin » or « Modérateur »; absent: « Admin », what a website from before tiers asks for. */
  @IsOptional()
  @IsIn(['admin_limited', 'moderator'])
  tier?: CreatableAdminTier;
}
