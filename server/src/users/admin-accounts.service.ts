import { ForbiddenException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { BACK_OFFICE_ROLES, Role } from '../common/types/role';
import { allPages } from '../common/utils/pages';
import { SupabaseService } from '../database/supabase.service';
import { AccountRole, AccountStatus, AdminAccountDto, ApplicationStatus } from './dto/admin-account.dto';

interface ProfileRow {
  id: string;
  first_name: string;
  last_name: string;
  role: string;
  account_status: string;
  created_at: string;
}

/**
 * "Suspension / bannissement compte (particulier ou coiffeur)" (TODO.md ->
 * Back-office admin). The one real gate is `SupabaseStrategy.validate()`
 * (server/src/auth/strategies/supabase.strategy.ts), which every authenticated
 * request already goes through — this service only lists accounts and flips
 * the flag it reads.
 */
@Injectable()
export class AdminAccountsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly events: EventEmitter2,
  ) {}

  async list(role?: AccountRole, search?: string): Promise<AdminAccountDto[]> {
    // Every account, page after page: PostgREST answers 1 000 rows at most.
    const rows = await allPages<ProfileRow>((from, to) =>
      this.supabase.client
        .from('profiles')
        .select('id, first_name, last_name, role, account_status, created_at')
        .in('role', role ? [role] : ['particulier', 'coiffeur'])
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    );
    const emailById = await this.emailsById(rows.map((row) => row.id));
    const applicationById = rows.some((row) => row.role === 'coiffeur') ? await this.allApplicationStatuses() : new Map();

    const accounts = rows.map((row) => this.toDto(row, emailById.get(row.id) ?? '', applicationById.get(row.id) ?? null));

    if (!search) {
      return accounts;
    }
    const needle = search.toLowerCase();
    return accounts.filter(
      (account) =>
        `${account.firstName} ${account.lastName}`.toLowerCase().includes(needle) ||
        account.email.toLowerCase().includes(needle),
    );
  }

  async getById(id: string): Promise<AdminAccountDto> {
    const { data, error } = await this.supabase.client
      .from('profiles')
      .select('id, first_name, last_name, role, account_status, created_at')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      throw new InternalServerErrorException(error.message);
    }
    if (!data) {
      throw new NotFoundException('Account not found.');
    }

    return this.oneAccount(data as ProfileRow);
  }

  async setStatus(id: string, status: AccountStatus): Promise<AdminAccountDto> {
    const { data: existing, error: existingError } = await this.supabase.client
      .from('profiles')
      .select('id, first_name, last_name, role, account_status, created_at')
      .eq('id', id)
      .maybeSingle();
    if (existingError) {
      throw new InternalServerErrorException(existingError.message);
    }
    if (!existing) {
      throw new NotFoundException('Account not found.');
    }
    if (BACK_OFFICE_ROLES.includes((existing as ProfileRow).role as Role)) {
      throw new ForbiddenException('Admin accounts cannot be moderated through this endpoint.');
    }

    const { data, error } = await this.supabase.client
      .from('profiles')
      .update({ account_status: status })
      .eq('id', id)
      .select('id, first_name, last_name, role, account_status, created_at')
      .maybeSingle();
    if (error) {
      throw new InternalServerErrorException(error.message);
    }

    // A coiffeur's Stripe subscription follows (SubscriptionsService): cancelled on a ban, paused while suspended.
    const previous = existing as ProfileRow;
    this.events.emit('account.status_changed', {
      profileId: id,
      role: previous.role,
      previousStatus: previous.account_status,
      status,
    });

    return this.oneAccount(data as ProfileRow);
  }

  private async oneAccount(row: ProfileRow): Promise<AdminAccountDto> {
    const emailById = await this.emailsById([row.id]);
    const applicationStatus = row.role === 'coiffeur' ? await this.applicationStatusOf(row.id) : null;
    return this.toDto(row, emailById.get(row.id) ?? '', applicationStatus);
  }

  /** Every dossier's status by coiffeur — read whole rather than by `.in(ids)`, which past a few hundred ids no longer fits in the request URL. */
  private async allApplicationStatuses(): Promise<Map<string, ApplicationStatus>> {
    const rows = await allPages<{ profile_id: string; status: string }>((from, to) =>
      this.supabase.client.from('coiffeur_applications').select('profile_id, status').order('id').range(from, to),
    );
    return new Map(rows.map((row) => [row.profile_id, row.status as ApplicationStatus]));
  }

  private async applicationStatusOf(profileId: string): Promise<ApplicationStatus | null> {
    const { data, error } = await this.supabase.client
      .from('coiffeur_applications')
      .select('status')
      .eq('profile_id', profileId)
      .maybeSingle();
    if (error) {
      throw new InternalServerErrorException(error.message);
    }
    return ((data as { status: string } | null)?.status as ApplicationStatus | undefined) ?? null;
  }

  /** No `admin.getUserByEmail`/bulk-by-id lookup in supabase-js — page through
   * `listUsers` once and keep only the ids this call cares about, same
   * approach as scripts/seed-demo-accounts.ts's `findExistingUserId`. */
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

  private toDto(row: ProfileRow, email: string, applicationStatus: ApplicationStatus | null): AdminAccountDto {
    return {
      id: row.id,
      firstName: row.first_name,
      lastName: row.last_name,
      email,
      role: row.role as AccountRole,
      accountStatus: row.account_status as AccountStatus,
      applicationStatus,
      createdAt: row.created_at,
    };
  }
}
