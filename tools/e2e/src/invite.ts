// Signup is invitation-only (founder_waitlist, spec 05 "Founder waitlist"). These helpers put an invited
// founder straight into the slot's local D1, with the same columns the admin invitation fills, so a spec
// that only needs a new learner does not have to run tie-admin. src/fullSmoke.ts covers the real
// application → admin invitation → signup path.
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, type Page } from '@playwright/test';
import { tokenHash } from '../../parity/src/fixture/state';
import { sl } from './slotEnv';

/** Miniflare keeps the slot's only D1 database (tie-db) here, next to its own metadata.sqlite. */
const D1_DIR = join(sl.persistAbs, 'v3', 'd1', 'miniflare-D1DatabaseObject');

function d1File(): string {
  const files = readdirSync(D1_DIR).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
  if (files.length !== 1) throw new Error(`expected one D1 database in ${D1_DIR}, found ${files.length}`);
  return join(D1_DIR, files[0] as string);
}

/** Invites `email` and returns the token its invitation link carries. The server checks only the e-mail. */
export function inviteFounder(email: string): string {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  // wrangler dev has the same file open (WAL); wait for its writes instead of failing.
  const db = new DatabaseSync(d1File(), { timeout: 10_000 });
  try {
    db.prepare(
      `INSERT INTO founder_waitlist
         (id, email, full_name, name, birth, terms_version, terms_accepted_at, created_at,
          invite_hash, invite_expires_at, invited_at)
       VALUES (?, ?, 'Aluno Fundador', 'Aluno', '1990-01-01', 'e2e', ?, ?, ?, ?, ?)`,
    ).run(`E2E_${randomBytes(8).toString('hex')}`, email, now, now, tokenHash(token), now + 86_400_000, now);
  } finally {
    db.close();
  }
  return token;
}

/** Invites `email` and opens the invitation link: #/cadastro/1, ready to be filled in. */
export async function openInvite(page: Page, email: string): Promise<void> {
  await page.goto(`/app#/cadastro/1?convite=${inviteFounder(email)}`);
  await expect(page.locator('#onb-fullname')).toBeVisible({ timeout: 20_000 });
}
