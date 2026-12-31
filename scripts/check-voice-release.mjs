import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareVoiceSource, REVIEWED_VOICE } from './prepare-voice-release.mjs';
import { canonicalVoiceSource } from './voice-source-safety.mjs';

// Exercise the exact assembled function with synthetic settings. Every network
// operation is intercepted; this does not contact Supabase, Twilio, or any AI.
export async function checkVoiceRelease(baselinePath, candidatePath) {
  const baselineSource = await readFile(baselinePath, 'utf8');
  const expected = prepareVoiceSource(baselineSource, REVIEWED_VOICE.version);
  assert.equal(canonicalVoiceSource(await readFile(candidatePath, 'utf8')), expected, 'Candidate differs from the reviewed patch pipeline.');
  const previous = { Deno: globalThis.Deno, fetch: globalThis.fetch, log: console.log };
  const results = [];
  const synthetic = {
    VOICE_ROUTE_TOKEN: 'offline-route-token',
    ANTHROPIC_API_KEY: 'offline-provider-token',
    SUPABASE_URL: 'https://example.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'offline-service-role',
    TWILIO_ACCOUNT_SID: 'offline-carrier-account',
    TWILIO_AUTH_TOKEN: 'offline-carrier-token',
    TWILIO_FROM_NUMBER: '+15550000001',
  };
  let enforcement = false;
  let unavailable = false;
  let requests = [];
  let socket;
  const address = (suffix = '') => `https://example.invalid/functions/v1/voice${suffix}`;
  const post = (suffix = '', fields = {}) => new Request(address(`${suffix}?token=${synthetic.VOICE_ROUTE_TOKEN}`), { method: 'POST', body: new URLSearchParams(fields) });
  const load = async (path, environment = synthetic) => {
    let handler;
    globalThis.Deno = {
      env: { get: name => environment[name] },
      serve: callback => { handler = callback; },
      upgradeWebSocket: () => {
        socket = { sent: [], closed: false, send(value) { this.sent.push(value); }, close() { this.closed = true; this.onclose?.(); } };
        return { socket, response: new Response(null) };
      },
    };
    await import(`${pathToFileURL(resolve(path)).href}?offline=${crypto.randomUUID()}`);
    assert.equal(typeof handler, 'function');
    return handler;
  };
  try {
    console.log = () => {};
    globalThis.fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      requests.push(url.pathname);
      if (url.origin !== 'https://example.invalid' || url.pathname !== '/rest/v1/rpc/calling_security_enabled') throw new Error('Unexpected network request blocked by offline check.');
      if (unavailable) return new Response(null, { status: 503 });
      return Response.json(enforcement);
    };
    const baseline = await load(baselinePath);
    const candidate = await load(candidatePath);
    const health = () => new Request(address(`/health?token=${synthetic.VOICE_ROUTE_TOKEN}`));
    assert.deepEqual(await (await candidate(health())).json(), await (await baseline(health())).json());
    assert.deepEqual(requests, []);
    results.push('Legacy health and configuration retained');

    const original = await baseline(post());
    const patched = await candidate(post());
    assert.equal(await patched.text(), await original.text());
    assert.deepEqual(requests, ['/rest/v1/rpc/calling_security_enabled']);
    results.push('Legacy inbound greeting and relay retained while enforcement is off');

    requests = [];
    for (const suffix of ['/health', '/health?token=incorrect']) assert.equal((await candidate(new Request(address(suffix)))).status, 403);
    assert.equal((await candidate(new Request(address(`/unknown?token=${synthetic.VOICE_ROUTE_TOKEN}`)))).status, 404);
    assert.deepEqual(requests, []);
    results.push('Missing or wrong route token rejected before service access');

    enforcement = true;
    requests = [];
    const unsigned = await candidate(post('', { From: '+15550000002', To: synthetic.TWILIO_FROM_NUMBER, AccountSid: synthetic.TWILIO_ACCOUNT_SID, CallSid: 'CA' + '0'.repeat(32) }));
    const denied = await unsigned.text();
    assert.match(denied, /<Hangup\/>/);
    assert.doesNotMatch(denied, /ConversationRelay/);
    assert.equal(requests.every(path => path === '/rest/v1/rpc/calling_security_enabled'), true);
    results.push('Unsigned enforced webhook rejected before any caller context or carrier request');

    requests = [];
    await candidate(new Request(address(`/ws?token=${synthetic.VOICE_ROUTE_TOKEN}`), { headers: { Upgrade: 'websocket' } }));
    await socket.onmessage({ data: JSON.stringify({ type: 'setup', callSid: 'CA' + '0'.repeat(32), from: '+15550000002', customParameters: {} }) });
    assert.equal(socket.closed, true);
    assert.equal(socket.sent.some(value => JSON.parse(value).type === 'end'), true);
    assert.deepEqual(requests, ['/rest/v1/rpc/calling_security_enabled']);
    results.push('WebSocket without a call-bound grant closes before caller context');

    unavailable = true;
    requests = [];
    assert.match(await (await candidate(post())).text(), /<Hangup\/>/);
    assert.deepEqual(requests, ['/rest/v1/rpc/calling_security_enabled']);
    results.push('Unavailable security configuration fails closed');

    requests = [];
    const unconfigured = await load(candidatePath, { ...synthetic, VOICE_ROUTE_TOKEN: '' });
    assert.equal((await unconfigured(new Request(address('/health?token=')))).status, 403);
    assert.deepEqual(requests, []);
    results.push('Unconfigured route credential cannot admit an empty token');
    return results;
  } finally {
    globalThis.Deno = previous.Deno;
    globalThis.fetch = previous.fetch;
    console.log = previous.log;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [baselinePath, candidatePath, extra] = process.argv.slice(2);
  if (!baselinePath || !candidatePath || extra) {
    console.error('Usage: node --experimental-strip-types scripts/check-voice-release.mjs <sanitized-source.ts> <candidate-index.ts>');
    process.exitCode = 1;
  } else {
    try { console.log(JSON.stringify({ offline: true, passed: await checkVoiceRelease(baselinePath, candidatePath) })); }
    catch { console.error('Offline voice check failed. No real service requests were made.'); process.exitCode = 1; }
  }
}
