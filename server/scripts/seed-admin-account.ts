import { createClient } from "@supabase/supabase-js";

/**
 * Creates the back-office accounts the web admin panel signs into
 * (web/src/app/login): the main admin — there's no admin signup path
 * anywhere in this product, `profiles.role='admin'` only ever gets set here
 * — and one demo account per lower tier (server/src/common/types/role.ts),
 * to try what an « Admin » and a « Modérateur » see. Same
 * Admin-API-required pattern as seed-demo-accounts.ts (a plain SQL insert
 * into auth.users produces a user with no usable password). Run once per
 * fresh project:
 *
 *   bun run scripts/seed-admin-account.ts
 *
 * Idempotent: re-running just confirms the roles, doesn't error on "already
 * registered". Dev passwords: change them, or delete the demo tiers from
 * Paramètres, before production.
 */

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env — see .env.example.");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const ACCOUNTS = [
  { email: "admin@admin.com", password: "admin123", role: "admin", label: "Admin principal" },
  { email: "equipe@admin.com", password: "admin123", role: "admin_limited", label: "Admin" },
  { email: "moderateur@admin.com", password: "admin123", role: "moderator", label: "Modérateur" },
] as const;

async function findExistingUserId(email: string): Promise<string | null> {
  let page = 1;
  for (;;) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = data.users.find((u) => u.email === email);
    if (found) return found.id;
    if (data.users.length < 200) return null;
    page += 1;
  }
}

async function main(): Promise<void> {
  console.log("Seeding back-office accounts...\n");

  for (const account of ACCOUNTS) {
    let userId = await findExistingUserId(account.email);
    if (userId) {
      console.log(`  ${account.email}: already exists (${userId})`);
    } else {
      const { data, error } = await supabase.auth.admin.createUser({
        email: account.email,
        password: account.password,
        email_confirm: true,
      });
      if (error) throw error;
      userId = data.user.id;
      console.log(`  ${account.email}: created (${userId})`);
    }

    const { error: profileError } = await supabase.from("profiles").update({ role: account.role }).eq("id", userId);
    if (profileError) throw profileError;
  }

  console.log("\nDone. Logins:");
  for (const account of ACCOUNTS) {
    console.log(`  ${account.label.padEnd(16)} ${account.email} / ${account.password}`);
  }
}

void main();
