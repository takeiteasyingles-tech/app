import { foundersApi } from '@tie/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { ins, one, resetDb, staff } from './helpers';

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
});
