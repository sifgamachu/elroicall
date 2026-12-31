import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { patchVoiceScheduling } from './patch-voice-scheduling.mjs';
import { patchVoiceContinuity } from './patch-voice-continuity.mjs';
import { patchVoiceCallingIdentity } from './patch-voice-calling-identity.mjs';
import { assertCredentialFreeVoiceSource, canonicalVoiceSource } from './voice-source-safety.mjs';

// Reviewed against the live function on 30 December 2026. The checksum refers to
// canonical, credential-free source, never the original credential literals.
export const REVIEWED_VOICE = Object.freeze({
  project: 'mkocnufwmsfchivfbhuf',
  function: 'voice',
  version: 27,
  sha256: '2b93ec03e132abcc499bbe18d97e4ad927178cfe7320a50cf582248b5b650987',
});
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEPENDENCIES = [
  'voice/phone-scheduling.ts',
  'voice/continuity.ts',
  '_shared/call-guard.ts',
  '_shared/call-identity.ts',
  '_shared/providers.ts',
  '_shared/scheduling.ts',
];
const hash = (text) => createHash('sha256').update(text).digest('hex');

export function prepareVoiceSource(source, version) {
  const safe = canonicalVoiceSource(source);
  assertCredentialFreeVoiceSource(safe);
  if (version !== REVIEWED_VOICE.version || hash(safe) !== REVIEWED_VOICE.sha256) {
    throw new Error('Voice version or sanitized source changed; a fresh source review is required.');
  }
  const candidate = canonicalVoiceSource(patchVoiceCallingIdentity(patchVoiceContinuity(patchVoiceScheduling(safe))));
  assertCredentialFreeVoiceSource(candidate);
  return candidate;
}

export async function prepareVoiceRelease({ sourcePath, sourceVersion, outputDirectory }) {
  const output = resolve(outputDirectory);
  const inRepo = relative(ROOT, output);
  if (!(inRepo === '..' || inRepo.startsWith('../') || isAbsolute(inRepo))) {
    throw new Error('Choose a new private output directory outside the source checkout.');
  }
  const candidate = prepareVoiceSource(await readFile(sourcePath, 'utf8'), sourceVersion);
  const files = { 'voice/index.ts': candidate };
  for (const name of DEPENDENCIES) files[name] = await readFile(join(ROOT, 'supabase/functions', name), 'utf8');
  // Create only after all source checks and reads succeed. Refuse to replace an
  // existing package, and keep the sanitized snapshot private for local review.
  await mkdir(output, { mode: 0o700 });
  for (const directory of ['voice', '_shared']) await mkdir(join(output, directory), { mode: 0o700 });
  for (const [name, contents] of Object.entries(files)) await writeFile(join(output, name), contents, { flag: 'wx', mode: 0o600 });
  const manifest = {
    source: REVIEWED_VOICE,
    entrypoint: 'voice/index.ts',
    verify_jwt: false,
    files: Object.fromEntries(Object.entries(files).map(([name, contents]) => [name, { bytes: Buffer.byteLength(contents), sha256: hash(contents) }])),
    requiredEnvironmentNames: ['VOICE_ROUTE_TOKEN', 'ANTHROPIC_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER'],
    activation: 'No activation or deployment performed. Preserve existing route token and keep calling_security_settings.enabled=false until separately reviewed.',
  };
  await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [sourcePath, version, outputDirectory, extra] = process.argv.slice(2);
  if (!sourcePath || !version || !outputDirectory || extra) {
    console.error('Usage: node scripts/prepare-voice-release.mjs <sanitized-source.ts> <live-version> <new-private-output-directory>');
    process.exitCode = 1;
  } else {
    try {
      const manifest = await prepareVoiceRelease({ sourcePath, sourceVersion: Number(version), outputDirectory });
      console.log(JSON.stringify({ prepared: true, version: manifest.source.version, files: Object.keys(manifest.files), entrypoint: manifest.entrypoint, sha256: manifest.files[manifest.entrypoint].sha256 }));
    } catch {
      // Never serialize source input, credentials, provider errors, or paths
      // supplied by external metadata in diagnostic output.
      console.error('Voice preparation stopped. Check sanitized source, reviewed version, and a new output directory. No deployment was attempted.');
      process.exitCode = 1;
    }
  }
}
