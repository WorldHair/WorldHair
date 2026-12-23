/**
 * Mirrors the `profiles.role` check constraint in
 * `_variants/supabase/schema.sql`. The back office has three tiers (client
 * request 2026-12-23), and each admin controller's `@Roles()` lists the ones
 * it lets in:
 * - `admin`: the main admin, the client himself. Everything, including
 *   prices, commission, trial, ads, app content, payments and other admins.
 * - `admin_limited` (« Admin »): dashboard, dossiers, accounts, bookings,
 *   subscriptions (read-only) and reviews. No money settings, ads, content
 *   or admins.
 * - `moderator` (« Modérateur »): reviews only.
 */
export type Role = 'particulier' | 'coiffeur' | 'staff' | 'admin' | 'admin_limited' | 'moderator';

/** 'staff': a coiffeur working in someone else's salon (TODO.md Phase 3, server/src/staff/). */
export const ROLES: readonly Role[] = ['particulier', 'coiffeur', 'staff', 'admin', 'admin_limited', 'moderator'];

/** Every back-office account, whatever its tier. */
export const BACK_OFFICE_ROLES: readonly Role[] = ['admin', 'admin_limited', 'moderator'];
