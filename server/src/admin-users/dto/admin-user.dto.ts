/** The back-office tiers (`common/types/role.ts`): the main admin, « Admin », « Modérateur ». */
export type AdminTier = 'admin' | 'admin_limited' | 'moderator';

/** What the main admin can create: never a second main admin. */
export type CreatableAdminTier = 'admin_limited' | 'moderator';

/** One row in the "Gestion des admins" list on `/admin/parametres`. */
export class AdminUserDto {
  id!: string;
  email!: string;
  tier!: AdminTier;
  createdAt!: string;
}
