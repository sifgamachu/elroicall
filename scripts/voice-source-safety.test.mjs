import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeLegacyVoiceCredentials, assertCredentialFreeVoiceSource } from './voice-source-safety.mjs';
import { prepareVoiceSource, REVIEWED_VOICE } from './prepare-voice-release.mjs';

const route = 'fixture-route-secret';
const provider = 'fixture-provider-secret';
const legacy = `const TOKEN = "${route}";\nconst ANTHROPIC_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "${provider}";\nconst SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";\n`;

test('sanitizes only reviewed assignments before source can be written', () => {
  const safe = sanitizeLegacyVoiceCredentials(legacy);
  assert.equal(safe.includes(route), false);
  assert.equal(safe.includes(provider), false);
  assert.match(safe, /Deno\.env\.get\("VOICE_ROUTE_TOKEN"\) \?\? ""/);
  assert.match(safe, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotThrow(() => assertCredentialFreeVoiceSource(safe));
});

test('already sanitized snapshots remain stable across newlines and repeated preparation', () => {
  const safe = sanitizeLegacyVoiceCredentials(legacy);
  assert.equal(sanitizeLegacyVoiceCredentials(safe), safe);
  assert.equal(sanitizeLegacyVoiceCredentials(safe.replaceAll('\n', '\r\n') + '\r\n'), safe);
});

test('unexpected credential positions and duplicated assignments fail without revealing values', () => {
  for (const source of [legacy + `const copied = "${route}";\n`, legacy + `const copied = "${provider}";\n`, legacy + `const TOKEN = "${route}";\n`]) {
    assert.throws(() => sanitizeLegacyVoiceCredentials(source), error => {
      assert.equal(error.message.includes(route), false);
      assert.equal(error.message.includes(provider), false);
      return true;
    });
  }
});

test('unexpected provider credential literals fail closed', () => {
  for (const extra of [
    'const TW_TOKEN = "fixture-provider-token";',
    'const TW_SID = Deno.env.get("TWILIO_ACCOUNT_SID") ?? "fixture-account-id";',
    'const otherKey = "sk-ant-testfixture";',
    'const otherKey = "sb_secret_testfixture";',
  ]) assert.throws(() => sanitizeLegacyVoiceCredentials(legacy + extra + '\n'), /credential literal/);
});

test('release preparation refuses raw source, unreviewed source, and source-version drift', () => {
  assert.throws(() => prepareVoiceSource(legacy, REVIEWED_VOICE.version), /environment credentials/);
  const safe = sanitizeLegacyVoiceCredentials(legacy);
  assert.throws(() => prepareVoiceSource(safe, REVIEWED_VOICE.version), /fresh source review/);
  assert.throws(() => prepareVoiceSource(safe, REVIEWED_VOICE.version + 1), /fresh source review/);
});

test('unrecognized credential assignment syntax does not enter a release', () => {
  assert.throws(() => sanitizeLegacyVoiceCredentials(legacy.replace('const TOKEN', 'let TOKEN')), /configuration changed/);
  assert.throws(() => sanitizeLegacyVoiceCredentials(legacy.replace('?? "fixture-provider-secret"', '|| "fixture-provider-secret"')), /configuration changed/);
});
