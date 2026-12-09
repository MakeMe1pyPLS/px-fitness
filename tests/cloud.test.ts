import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncPlan, parseAuthHash, friendlyAuthError, decodeJwt, isActive } from '../src/lib/cloud';
import { safeReturn } from '../api/_shared';
import { hmacB64, planStatus, readState, seal, signState, unseal, verifySquareSignature, friendly } from '../api/_square';
import { subUpdate } from '../api/square-webhook';
import { authorizeUrl, SCOPES } from '../api/square-connect';

const U = 'user-1';
const remote = { updated_at: '2026-10-20T10:00:00Z' };

test('sync: new account on a device with real data uploads it', () => {
  assert.equal(syncPlan({ localHasProfile: true, localIsSample: false, remote: null, lastSync: null, userId: U }), 'push');
});

test('sync: fresh device (or sample data) downloads the account copy', () => {
  assert.equal(syncPlan({ localHasProfile: false, localIsSample: false, remote, lastSync: null, userId: U }), 'pull');
  assert.equal(syncPlan({ localHasProfile: true, localIsSample: true, remote, lastSync: null, userId: U }), 'pull');
});

test('sync: nothing anywhere does nothing, and demo data is never uploaded', () => {
  assert.equal(syncPlan({ localHasProfile: false, localIsSample: false, remote: null, lastSync: null, userId: U }), 'nothing');
  assert.equal(syncPlan({ localHasProfile: true, localIsSample: true, remote: null, lastSync: null, userId: U }), 'nothing');
});

test('sync: real data on both sides from an unknown device asks the user', () => {
  assert.equal(syncPlan({ localHasProfile: true, localIsSample: false, remote, lastSync: null, userId: U }), 'conflict');
  assert.equal(syncPlan({ localHasProfile: true, localIsSample: false, remote, lastSync: { userId: 'someone-else', remoteUpdatedAt: remote.updated_at }, userId: U }), 'conflict');
});

test('sync: a known device pulls newer account data, otherwise pushes', () => {
  assert.equal(syncPlan({ localHasProfile: true, localIsSample: false, remote: { updated_at: '2026-10-21T10:00:00Z' }, lastSync: { userId: U, remoteUpdatedAt: '2026-10-20T10:00:00Z' }, userId: U }), 'pull');
  assert.equal(syncPlan({ localHasProfile: true, localIsSample: false, remote, lastSync: { userId: U, remoteUpdatedAt: remote.updated_at }, userId: U }), 'push');
});

test('email links: tokens, errors and normal hashes', () => {
  const ok = parseAuthHash('#access_token=aaa&expires_in=3600&refresh_token=rrr&token_type=bearer&type=signup');
  assert.deepEqual(ok?.tokens, { access_token: 'aaa', refresh_token: 'rrr', expires_in: 3600, type: 'signup' });
  assert.equal(parseAuthHash('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')?.error, 'That link has expired. Request a new one.');
  assert.equal(parseAuthHash('#home'), null);
  assert.equal(parseAuthHash(''), null);
});

test('auth errors become plain sentences', () => {
  assert.equal(friendlyAuthError(400, { error_code: 'invalid_credentials' }), 'That email and password don’t match.');
  assert.equal(friendlyAuthError(400, { msg: 'Email not confirmed' }), 'Check your email and tap the confirmation link first.');
  assert.equal(friendlyAuthError(422, { msg: 'User already registered' }), 'There’s already an account with that email. Try signing in.');
  assert.equal(friendlyAuthError(429, null), 'Too many tries. Wait a minute and try again.');
  assert.equal(friendlyAuthError(0, null), 'Can’t reach the server. Check your connection.');
});

test('jwt payload is decoded for display (url-safe base64)', () => {
  const payload = Buffer.from(JSON.stringify({ sub: 'abc', email: 'a@b.co', exp: 123 })).toString('base64url');
  assert.deepEqual(decodeJwt(`x.${payload}.y`), { sub: 'abc', email: 'a@b.co', exp: 123 });
  assert.deepEqual(decodeJwt('garbage'), {});
});

test('plan access: only active or trialing unlocks PX Plus', () => {
  assert.equal(isActive({ status: 'active', current_period_end: null, cancel_at_period_end: false }), true);
  assert.equal(isActive({ status: 'trialing', current_period_end: null, cancel_at_period_end: false }), true);
  for (const s of ['past_due', 'canceled', 'none', 'incomplete'] as const) assert.equal(isActive({ status: s, current_period_end: null, cancel_at_period_end: false }), false);
  assert.equal(isActive(null), false);
});

test('square webhook signature: base64 HMAC over URL + raw body', async () => {
  const key = 'sig_key_test';
  const url = 'https://px.example/api/square-webhook';
  const body = '{"type":"subscription.updated","data":{"object":{"subscription":{"id":"S1"}}}}';
  const sig = await hmacB64(key, url + body);
  assert.equal(await verifySquareSignature(body, sig, key, url), true);
  assert.equal(await verifySquareSignature(body + ' ', sig, key, url), false, 'tampered body');
  assert.equal(await verifySquareSignature(body, sig, key, url + '/'), false, 'different URL');
  assert.equal(await verifySquareSignature(body, sig, 'other_key', url), false, 'wrong key');
  assert.equal(await verifySquareSignature(body, null, key, url), false, 'missing header');
  assert.equal(await verifySquareSignature(body, sig, '', url), false, 'unset key never passes');
});

test('square subscription status → PX Plus access', () => {
  assert.equal(planStatus('ACTIVE'), 'active');
  assert.equal(planStatus('PENDING'), 'active');
  assert.equal(planStatus('CANCELED'), 'canceled');
  assert.equal(planStatus('DEACTIVATED'), 'canceled');
  assert.equal(planStatus('PAUSED'), 'paused');
  assert.equal(planStatus('ACTIVE', true), 'past_due');
  const cancelling = subUpdate({ id: 'S1', status: 'ACTIVE', charged_through_date: '2027-01-09', canceled_date: '2027-01-09' });
  assert.deepEqual([cancelling.status, cancelling.cancel_at_period_end, cancelling.current_period_end], ['active', true, '2027-01-09']);
  const ended = subUpdate({ id: 'S1', status: 'CANCELED', canceled_date: '2027-01-09' });
  assert.deepEqual([ended.status, ended.cancel_at_period_end], ['canceled', false]);
});

test('square sign-in state: tied to the user, signed, and expires', async () => {
  process.env.SQUARE_APPLICATION_SECRET = 'app-secret-test';
  const t = 1_800_000_000_000;
  const ID = '00000000-0000-4000-8000-0000000000aa';
  const st = await signState(ID, t);
  assert.equal(await readState(st, t + 60_000), ID);
  assert.equal(await readState(st, t + 16 * 60_000), null, 'expired after 15 minutes');
  assert.equal(await readState(st.replace(ID, '00000000-0000-4000-8000-000000000099'), t), null, 'someone else’s id');
  assert.equal(await readState(st.slice(0, -2) + 'xx', t), null, 'bad signature');
  assert.equal(await readState('', t), null);
  process.env.SQUARE_APPLICATION_ID = 'sq0idp-test';
  const url = new URL(authorizeUrl(st));
  assert.equal(url.origin, 'https://connect.squareupsandbox.com', 'sandbox unless SQUARE_ENVIRONMENT=production');
  assert.equal(url.searchParams.get('client_id'), 'sq0idp-test');
  assert.equal(url.searchParams.get('scope'), SCOPES.join(' '));
  assert.ok(SCOPES.includes('PAYMENTS_WRITE_ADDITIONAL_RECIPIENTS'), 'needed for PX’s cut');
  process.env.SQUARE_ENVIRONMENT = 'production';
  assert.equal(new URL(authorizeUrl(st)).origin, 'https://connect.squareup.com');
  delete process.env.SQUARE_ENVIRONMENT;
});

test('trainer tokens are encrypted at rest and tamper-evident', async () => {
  process.env.SQUARE_APPLICATION_SECRET = 'app-secret-test';
  const c = await seal('EAAA-secret-token');
  assert.ok(c.startsWith('v1:') && !c.includes('EAAA'), 'not stored in plain text');
  assert.notEqual(c, await seal('EAAA-secret-token'), 'random IV');
  assert.equal(await unseal(c), 'EAAA-secret-token');
  const parts = c.split(':'); const ct = parts[2]; parts[2] = (ct[0] === 'A' ? 'B' : 'A') + ct.slice(1);
  await assert.rejects(unseal(parts.join(':')), 'tampered cipher fails');
  process.env.SQUARE_APPLICATION_SECRET = 'rotated';
  await assert.rejects(unseal(c), 'other key fails');
});

test('square card errors read like plain English', () => {
  assert.match(friendly('CARD_DECLINED'), /declined/);
  assert.match(friendly('CVV_FAILURE'), /security code/);
  assert.match(friendly('SOMETHING_NEW', 'Detail text'), /Square: Detail text/);
  assert.match(friendly(), /Try again/);
});

test('checkout only redirects back to the same site', () => {
  const req = new Request('https://px.example/api/checkout');
  assert.equal(safeReturn(req, 'https://px.example/'), 'https://px.example/');
  assert.equal(safeReturn(req, 'https://evil.example/steal'), 'https://px.example/');
  assert.equal(safeReturn(req, 'not a url'), 'https://px.example/');
});
