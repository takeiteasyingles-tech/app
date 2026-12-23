import { foundersApi } from '@tie/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, ins, one, resetDb, staff } from './helpers';

beforeEach(resetDb);

describe('founder invitations', () => {
  it('lists applications for staff and gives only admins a one-time invitation', async () => {
    const admin = await staff(['admin']);
    const moderator = await staff(['moderator']);
    await ins('founder_waitlist', {
      id: 'founder-1',
      email: 'ana@example.com',
      full_name: 'Ana Souza',
      name: 'Ana',
      birth: '1990-05-20',
      terms_version: '2026-10',
      terms_accepted_at: 100,
      created_at: 100,
    });
    const listed = await moderator.client.json(foundersApi.list.path);
    expect(listed.status).toBe(200);
    expect(listed.body.items).toMatchObject([{ email: 'ana@example.com', registeredAt: null }]);
    expect((await moderator.client.json('/admin-api/founders/founder-1/invite', { json: {} })).status).toBe(403);
    const invite = await admin.client.json('/admin-api/founders/founder-1/invite', { json: {} });
    expect(invite.status).toBe(200);
    expect(invite.body).toMatchObject({ sent: false });
    expect(invite.body.url).toContain('/app#/cadastro/1?convite=');
    expect(await one('SELECT invite_hash FROM founder_waitlist WHERE id = ?', 'founder-1')).toMatchObject({
      invite_hash: expect.any(String),
    });
  });

  it("shows a minor's guardian in the list and still invites", async () => {
    const admin = await staff(['admin']);
    await ins('founder_waitlist', {
      id: 'founder-2',
      email: 'lia@example.com',
      full_name: 'Lia Souza',
      name: 'Lia',
      birth: '2012-03-10',
      terms_version: '2026-10',
      terms_accepted_at: 100,
      created_at: 100,
      guardian_name: 'Rita Souza',
      guardian_email: 'rita@example.com',
      guardian_consent_at: 100,
    });
    const listed = await admin.client.json(foundersApi.list.path);
    expect(listed.body.items).toMatchObject([
      { email: 'lia@example.com', guardianName: 'Rita Souza', guardianEmail: 'rita@example.com' },
    ]);
    const invite = await admin.client.json('/admin-api/founders/founder-2/invite', { json: {} });
    expect(invite.status).toBe(200);
    expect(invite.body.url).toContain('/app#/cadastro/1?convite=');
  });

  it('removes an applicant (admin only) with an audit entry, but not one who has an account', async () => {
    const admin = await staff(['admin']);
    const moderator = await staff(['moderator']);
    const row = {
      full_name: 'Ana Souza',
      name: 'Ana',
      birth: '1990-05-20',
      terms_version: '2026-10',
      terms_accepted_at: 100,
      created_at: 100,
    };
    await ins('founder_waitlist', { ...row, id: 'founder-3', email: 'ana@example.com' });
    await ins('founder_waitlist', { ...row, id: 'founder-4', email: 'bia@example.com', registered_at: 200 });
    const del = (who: typeof admin, id: string) => who.client.json(`/admin-api/founders/${id}`, { method: 'DELETE' });
    const audits = () =>
      all<{ target_id: string; actor_user_id: string; diff: string }>(
        "SELECT target_id, actor_user_id, diff FROM audit_log WHERE action = 'founders.delete' AND actor_user_id = ?",
        admin.id,
      );

    expect((await del(moderator, 'founder-3')).status).toBe(403);
    expect((await del(admin, 'founder-4')).status).toBe(409);
    expect(await all('SELECT id FROM founder_waitlist')).toHaveLength(2);
    expect(await audits()).toHaveLength(0);

    expect((await del(admin, 'founder-3')).status).toBe(200);
    expect(await all('SELECT id FROM founder_waitlist')).toEqual([{ id: 'founder-4' }]);
    const logged = await audits();
    expect(logged).toHaveLength(1);
    expect(logged[0]?.target_id).toBe('founder-3');
    expect(JSON.parse(logged[0]?.diff ?? '{}')).toMatchObject({ email: 'ana@example.com' });
    expect((await del(admin, 'founder-3')).status).toBe(404);
  });
});
