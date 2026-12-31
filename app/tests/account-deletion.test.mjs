import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccountDeletionService, verifiedSessionClaims } from '../../supabase/functions/account-deletion/service.ts';
import { requestAccountDeletion, clearDeletedAccountStorage } from '../src/lib/account-deletion.ts';

const user = '11111111-1111-4111-8111-111111111111';
const session = '22222222-2222-4222-8222-222222222222';
const job = '33333333-3333-4333-8333-333333333333';
const env = { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_ANON_KEY: 'public-test-key', SUPABASE_SERVICE_ROLE_KEY: 'private-test-key' };
const confirmation = { confirmation: 'DELETE', subscriptionAcknowledged: true };
const token = (overrides = {}) => ['test', Buffer.from(JSON.stringify({ sub: user, role: 'authenticated', session_id: session, amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }], ...overrides })).toString('base64url'), 'test'].join('.');
const request = (body = confirmation, accessToken = token(), origin = 'https://elroicall.com') => new Request(`${env.SUPABASE_URL}/functions/v1/account-deletion`, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, Origin: origin }, body: JSON.stringify(body) });
function fixture(options = {}) {
  const calls = [];
  const manifest = { job_ids: [job], objects: [], shared_media: false, revenuecat_required: false, ...options.manifest };
  const fetcher = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, init, body });
    if (options.fail && url.includes(options.fail)) return Response.json({ private_provider_message: 'Never reflect this' }, { status: options.status || 503 });
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: user });
    if (url.endsWith('/rpc/account_deletion_session')) return Response.json(options.sessionValid ?? true);
    if (url.endsWith('/rpc/account_deletion_manifest')) return Response.json(manifest);
    if (url.endsWith('/rpc/account_deletion_prepare')) return Response.json(options.preparation || { ready: true, retry_after: 0 });
    if (url.includes('/storage/v1/object/')) return Response.json([]);
    if (url.includes('api.revenuecat.com/')) return options.revenuecatResponse?.() || Response.json({ deleted: true });
    if (url.endsWith('/rpc/account_deletion_purge')) return Response.json(null);
    if (url.includes('/auth/v1/logout?scope=global')) return new Response(null, { status: 204 });
    if (url.endsWith(`/auth/v1/admin/users/${user}`)) return Response.json({});
    throw Error(`Unexpected request ${url}`);
  };
  return { calls, service: createAccountDeletionService({ ...env, ...options.env }, fetcher) };
}

test('explicit confirmation, subscription acknowledgement and a fixed request shape are mandatory', async () => {
  for (const body of [{}, { confirmation: 'delete', subscriptionAcknowledged: true }, { confirmation: 'DELETE' }, { ...confirmation, user_id: session }]) {
    const f = fixture(); assert.equal((await f.service(request(body))).status, 400); assert.equal(f.calls.length, 0);
  }
});
test('GET, hostile origins and missing bearer tokens cannot initiate deletion', async () => {
  const f = fixture();
  assert.equal((await f.service(new Request('https://test.supabase.co/functions/v1/account-deletion'))).status, 405);
  assert.equal((await f.service(request(confirmation, token(), 'https://attacker.invalid'))).status, 403);
  assert.equal((await f.service(new Request('https://test.supabase.co/functions/v1/account-deletion', { method: 'POST', body: JSON.stringify(confirmation) }))).status, 401);
  assert.equal(f.calls.length, 0);
});
test('Auth verification, live session and recent authentication precede all cleanup writes', async () => {
  for (const options of [{ fail: '/auth/v1/user', status: 401 }, { sessionValid: false }]) {
    const f = fixture(options); assert.equal((await f.service(request())).status, 401);
    assert.equal(f.calls.some(call => /prepare|storage|logout|admin/.test(call.url)), false);
  }
  const f = fixture();
  const stale = token({ amr: [{ method: 'password', timestamp: Date.now() / 1000 - 3600 }, { method: 'token_refresh', timestamp: Date.now() / 1000 }] });
  const response = await f.service(request(confirmation, stale)); assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'recent_sign_in_required');
  assert.equal(f.calls.some(call => call.url.includes('prepare')), false);
  assert.throws(() => verifiedSessionClaims(token({ sub: session }), user), /sign_in_required/);
  assert.equal(verifiedSessionClaims(token({ amr: [{ method: 'password', timestamp: Date.now() / 1000 + 3600 }] }), user).recent, false);
});
test('the server deletes only the authenticated owner, exact owned audio, and revokes before hard Auth deletion', async () => {
  const f = fixture(); const response = await f.service(request()); assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'deleted', membership_cleanup: 'complete' });
  for (const call of f.calls.filter(call => call.url.includes('/rpc/'))) assert.equal(call.body.p_user, user);
  const storage = f.calls.find(call => call.url.includes('/storage/v1/object/'));
  assert.equal(storage.body.prefixes.length, 10); assert.ok(storage.body.prefixes.every(path => path.startsWith(`${job}/`) && !path.includes('previews/')));
  const last = f.calls.at(-1); assert.equal(last.url, `${env.SUPABASE_URL}/auth/v1/admin/users/${user}`);
  assert.deepEqual(last.body, { should_soft_delete: false });
  assert.ok(f.calls.at(-2).url.endsWith('/logout?scope=global'));
});
test('in-flight work returns a truthful pending result without deleting files or identity', async () => {
  const f = fixture({ preparation: { ready: false, retry_after: 135 } }); const response = await f.service(request());
  assert.equal(response.status, 202); assert.deepEqual(await response.json(), { status: 'pending', retry_after: 135 });
  assert.equal(f.calls.some(call => /storage|logout|admin/.test(call.url)), false);
});
test('missing required provider cleanup, shared media and malformed manifests fail before calls are paused', async () => {
  for (const manifest of [{ revenuecat_required: true }, { shared_media: true }, { job_ids: ['../../other-account'] }]) {
    const f = fixture({ manifest }); const response = await f.service(request()); assert.ok(response.status >= 400);
    assert.equal(f.calls.some(call => call.url.includes('prepare')), false);
  }
});
test('storage and logout failures prevent identity deletion; failed final deletion requests fresh sign-in', async () => {
  for (const fail of ['/storage/v1/object/', '/logout?scope=global']) {
    const f = fixture({ fail }); const response = await f.service(request()); assert.equal(response.status, 503);
    assert.equal(f.calls.some(call => call.url.includes('/admin/users/')), false);
    assert.equal(JSON.stringify(await response.json()).includes('private_provider_message'), false);
  }
  const f = fixture({ fail: '/admin/users/' }); const response = await f.service(request());
  assert.equal((await response.json()).error, 'finish_incomplete');
});
test('a configured RevenueCat key always cleans the customer and reports asynchronous acceptance', async () => {
  const f = fixture({ env: { REVENUECAT_SECRET_KEY: 'private-billing-test-key' } }); const response = await f.service(request());
  assert.equal(response.status, 200); assert.equal((await response.json()).membership_cleanup, 'requested');
  const provider = f.calls.find(call => call.url.includes('api.revenuecat.com/')); assert.equal(provider.init.method, 'DELETE'); assert.ok(provider.url.endsWith(user));
  const missing = fixture({ env: { REVENUECAT_SECRET_KEY: 'key' }, revenuecatResponse: () => Response.json({}, { status: 404 }) });
  assert.equal((await (await missing.service(request())).json()).membership_cleanup, 'complete');
  for (const revenuecatResponse of [() => Response.json({}), () => Response.json({}, { status: 401 })]) {
    const bad = fixture({ env: { REVENUECAT_SECRET_KEY: 'key' }, revenuecatResponse });
    assert.equal((await bad.service(request())).status, 503); assert.equal(bad.calls.some(call => call.url.includes('/admin/')), false);
  }
});
test('frontend never treats ambiguous responses as success and never automatically retries', async () => {
  let attempts = 0;
  await assert.rejects(requestAccountDeletion({ url: env.SUPABASE_URL, anonKey: 'public' }, 'token', async () => { attempts++; throw Error('offline'); }), /could not be confirmed/);
  assert.equal(attempts, 1);
  for (const payload of [{ status: 'deleted' }, { status: 'pending', retry_after: -1 }, {}]) await assert.rejects(requestAccountDeletion({ url: env.SUPABASE_URL, anonKey: 'public' }, 'token', async () => Response.json(payload)), /could not be confirmed/);
  const pending = await requestAccountDeletion({ url: env.SUPABASE_URL, anonKey: 'public' }, 'token', async () => Response.json({ status: 'pending', retry_after: 10 }, { status: 202 }));
  assert.equal(pending.status, 'pending');
});
test('device cleanup only removes known ElroiCall keys', () => {
  const removed = []; clearDeletedAccountStorage({ removeItem: key => removed.push(key) });
  assert.ok(removed.includes('elroi:schedule-draft:v1')); assert.ok(removed.includes('elroi.walk-with-me.v2'));
  assert.ok(removed.every(key => key.startsWith('elroi'))); assert.equal(removed.includes('other-app'), false);
});
