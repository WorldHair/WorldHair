import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Server } from 'http';
import { createTestApp, TestApp } from '../utils/app-harness';

type Tier = 'admin' | 'admin_limited' | 'moderator';

/**
 * The back office's three tiers (client request 2026-12-23): the main admin
 * everywhere, « Admin » on the day-to-day pages, « Modérateur » on reviews
 * only. Only the gate is checked here: allowed means anything but 403.
 */
const MATRIX: { method: 'get' | 'post'; path: string; allowed: Tier[] }[] = [
  { method: 'get', path: '/admin/reviews/reported', allowed: ['admin', 'admin_limited', 'moderator'] },
  { method: 'get', path: '/admin/reviews/hidden', allowed: ['admin', 'admin_limited', 'moderator'] },
  { method: 'get', path: '/admin/reviews/blocks', allowed: ['admin', 'admin_limited', 'moderator'] },
  { method: 'get', path: '/admin/stats/bookings?range=week', allowed: ['admin', 'admin_limited'] },
  { method: 'get', path: '/admin/coiffeur-applications', allowed: ['admin', 'admin_limited'] },
  { method: 'get', path: '/admin/accounts', allowed: ['admin', 'admin_limited'] },
  { method: 'get', path: '/admin/appointments', allowed: ['admin', 'admin_limited'] },
  { method: 'get', path: '/admin/subscriptions', allowed: ['admin', 'admin_limited'] },
  { method: 'post', path: `/admin/payments/${randomUUID()}/refund`, allowed: ['admin', 'admin_limited'] },
  { method: 'get', path: '/admin/payments', allowed: ['admin'] },
  { method: 'get', path: '/admin/settings', allowed: ['admin'] },
  { method: 'get', path: '/admin/subscriptions/pricing', allowed: ['admin'] },
  { method: 'get', path: '/admin/ad-slots', allowed: ['admin'] },
  { method: 'get', path: '/admin/content/onboarding', allowed: ['admin'] },
  { method: 'get', path: '/admin/admins', allowed: ['admin'] },
];

describe('admin tiers (e2e)', () => {
  let harness: TestApp;
  let server: Server;

  const tokens: Record<Tier, string> = { admin: 'admin-token', admin_limited: 'limited-token', moderator: 'moderator-token' };

  beforeAll(async () => {
    harness = await createTestApp();
    server = harness.app.getHttpServer() as Server;
  });

  beforeEach(() => {
    for (const tier of Object.keys(tokens) as Tier[]) {
      harness.supabase.addUser(tokens[tier], { id: randomUUID(), email: `${tier}@example.com`, email_confirmed_at: '2024-01-01T00:00:00Z' }, tier);
    }
  });

  afterEach(() => harness.resetDb());

  afterAll(() => harness.close());

  it.each(MATRIX.flatMap((route) => (Object.keys(tokens) as Tier[]).map((tier) => ({ ...route, tier }))))(
    '$method $path as $tier',
    async ({ method, path, allowed, tier }) => {
      const response = await request(server)[method](path).set('Authorization', `Bearer ${tokens[tier]}`).send({});

      if (allowed.includes(tier)) {
        expect(response.status).not.toBe(403);
      } else {
        expect(response.status).toBe(403);
      }
    },
  );
});
