import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canPlaceCallTo, outboundHourlyCap } from '../../supabase/functions/_shared/phone-policy.ts';
import { createPortalService } from '../../supabase/functions/portal/service.ts';
import { placeCall } from '../../supabase/functions/_shared/providers.ts';

const owner = '11111111-1111-4111-8111-111111111111';
const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'server', TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32), TWILIO_AUTH_TOKEN: 'secret', TWILIO_FROM_NUMBER: '+18556197337' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

test('only US and Canadian personal numbers can be dialled by default', () => {
  for (const phone of ['+12025550123', '+14165550123', '+17875550123']) assert.ok(canPlaceCallTo(phone), phone);
  for (const phone of ['+447700900123', '+251911234567', '+18765550123', '+12685550123', '+19005550123', '+18005550123', '+12029765550', '+19115550123', '+1202555012', '2025550123', ''])
    assert.equal(canPlaceCallTo(phone), false, phone);
});
test('an operator can enable a country without opening the rest', () => {
  const policy = { OUTBOUND_EXTRA_PREFIXES: '+44, +251' };
  assert.ok(canPlaceCallTo('+447700900123', policy)); assert.ok(canPlaceCallTo('+251911234567', policy));
  assert.equal(canPlaceCallTo('+33612345678', policy), false);
  for (const value of ['+', '', ',', '+1', '44']) assert.equal(canPlaceCallTo('+447700900123', { OUTBOUND_EXTRA_PREFIXES: value }), false, value);
  assert.equal(canPlaceCallTo('+19005550123', { OUTBOUND_EXTRA_PREFIXES: '+1' }), false);
});
test('a missing or mistyped cap falls back to a limit; zero turns requested calls off', () => {
  for (const value of [undefined, '', 'lots', '-1', '1.5']) assert.equal(outboundHourlyCap({ OUTBOUND_HOURLY_CAP: value }), 40);
  assert.equal(outboundHourlyCap({ OUTBOUND_HOURLY_CAP: '0' }), 0);
});
function portal(allowed = () => true) {
  const seen = [];
  const service = createPortalService(env, async (url, init) => {
    seen.push(url);
    if (url.endsWith('/auth/v1/user')) return json({ id: owner });
    if (url.includes('/portal_accounts?')) return json([]);
    if (url.includes('/lesson_rate_limit')) return json(allowed(JSON.parse(init.body)));
    if (url.includes('/portal_begin_verification')) return json(null);
    if (url.includes('api.twilio.com')) return json({ sid: 'CA' + 'b'.repeat(32) });
    throw Error('Unexpected ' + url);
  });
  const verify = phone => service(new Request(`${env.SUPABASE_URL}/functions/v1/portal/phone`, { method: 'POST', headers: { authorization: 'Bearer user' }, body: JSON.stringify({ phone, consent: true }) }));
  return { verify, dialled: () => seen.some(url => url.includes('api.twilio.com')) };
}
test('verification never dials an unsupported or premium destination', async () => {
  for (const phone of ['+251911234567', '+19005550123', '+18765550123']) {
    const f = portal(); const r = await f.verify(phone);
    assert.equal(r.status, 400); assert.equal((await r.json()).error, 'country_not_supported'); assert.equal(f.dialled(), false);
  }
  const ok = portal(); assert.equal((await ok.verify('+12025550123')).status, 200); assert.ok(ok.dialled());
});
test('many accounts together cannot exceed the shared hourly cap', async () => {
  const f = portal(body => body.p_key !== 'outbound-requested-total');
  assert.equal((await f.verify('+12025550123')).status, 429); assert.equal(f.dialled(), false);
});
test('lesson delivery rejects a disallowed number before contacting the provider', async () => {
  await assert.rejects(placeCall(env, '+19005550123', 'job', async () => { throw Error('dialled'); }), /call_rejected_country/);
});
