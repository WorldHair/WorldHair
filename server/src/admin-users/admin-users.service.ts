import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { SupabaseService } from '../database/supabase.service';
import { BACK_OFFICE_ROLES, Role } from '../common/types/role';
import { AdminTier, AdminUserDto, CreatableAdminTier } from './dto/admin-user.dto';

interface ProfileRow {
  id: string;
  role: string;
  created_at: string;
}

/**
 * "Gestion des admins" (web `/admin/parametres`): the main admin creates and
 * removes the other back-office accounts (tiers in `common/types/role.ts`).
 * create() mints an « Admin » or a « Modérateur », never a second main
 * admin. remove() deletes any back-office account except the caller's own.
 */
@Injectable()
export class AdminUsersService {
  constructor(private readonly supabase: SupabaseService) {}

  async list(): Promise<AdminUserDto[]> {
    const { data, error } = await this.supabase.client
      .from('profiles')
      .select('id, role, created_at')
      .in('role', [...BACK_OFFICE_ROLES])
      .order('created_at', { ascending: false });
    if (error) {
      throw new InternalServerErrorException(error.message);
    }

    const rows = data as ProfileRow[];
    const emailById = await this.emailsById(rows.map((row) => row.id));

    return rows.map((row) => ({
      id: row.id,
      email: emailById.get(row.id) ?? '',
      tier: row.role as AdminTier,
      createdAt: row.created_at,
    }));
  }

  /** An « Admin » (`admin_limited`) or a « Modérateur » — never a second main admin. */
  async create(email: string, password: string, tier: CreatableAdminTier = 'admin_limited'): Promise<AdminUserDto> {
    const { data, error } = await this.supabase.client.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error) {
      throw new BadRequestException(error.message);
    }

    const { data: profile, error: profileError } = await this.supabase.client
      .from('profiles')
      .update({ role: tier })
      .eq('id', data.user.id)
      .select('id, role, created_at')
      .maybeSingle();
    if (profileError) {
      throw new InternalServerErrorException(profileError.message);
    }
    const row = profile as ProfileRow | null;

    return {
      id: data.user.id,
      email,
      tier,
      createdAt: row?.created_at ?? new Date().toISOString(),
    };
  }

  /** The main admin can remove any back-office account except their own. */
  async remove(id: string, currentUserId: string): Promise<void> {
    if (id === currentUserId) {
      throw new BadRequestException('Vous ne pouvez pas supprimer votre propre compte.');
    }

    const { data: profile, error: profileError } = await this.supabase.client
      .from('profiles')
      .select('id, role, created_at')
      .eq('id', id)
      .maybeSingle();
    if (profileError) {
      throw new InternalServerErrorException(profileError.message);
    }
    const row = profile as ProfileRow | null;
    if (!row || !BACK_OFFICE_ROLES.includes(row.role as Role)) {
      throw new BadRequestException("Ce compte n'est pas un administrateur.");
    }

    const { error } = await this.supabase.client.auth.admin.deleteUser(id);
    if (error) {
      throw new InternalServerErrorException(error.message);
    }
  }

  /** Same paginated lookup as AdminAccountsService.emailsById — no bulk-by-id lookup in supabase-js. */
  private async emailsById(ids: string[]): Promise<Map<string, string>> {
    const wanted = new Set(ids);
    const result = new Map<string, string>();
    let page = 1;
    for (;;) {
      const { data, error } = await this.supabase.client.auth.admin.listUsers({ page, perPage: 200 });
      if (error) {
        throw new InternalServerErrorException(error.message);
      }
      for (const user of data.users) {
        if (wanted.has(user.id)) {
          result.set(user.id, user.email ?? '');
        }
      }
      if (data.users.length < 200 || result.size === wanted.size) {
        return result;
      }
      page += 1;
    }
  }
}
