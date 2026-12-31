import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const runner = fileURLToPath(new URL('./native-android-build.sh', import.meta.url));
const transientError = (status = 429, host = 'repo.maven.apache.org') =>
  `> Could not GET 'https://${host}/maven2/example/artifact/1.0/artifact.pom'. Received status code ${status} from server: dependency download failed`;

function runBuild(t, attempts) {
  const directory = mkdtempSync(join(tmpdir(), 'elroi-native-build-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const tools = join(directory, 'tools');
  mkdirSync(tools);
  writeFileSync(join(directory, 'attempts.json'), JSON.stringify(attempts));
  writeFileSync(join(directory, 'gradlew'), `#!/usr/bin/env node
const fs = require('node:fs');
const attempts = JSON.parse(fs.readFileSync('attempts.json', 'utf8'));
const calls = fs.existsSync('calls.json') ? JSON.parse(fs.readFileSync('calls.json', 'utf8')) : [];
calls.push(process.argv.slice(2));
fs.writeFileSync('calls.json', JSON.stringify(calls));
const attempt = attempts[Math.min(calls.length - 1, attempts.length - 1)];
console.log(attempt.output);
process.exit(attempt.code);
`, { mode: 0o755 });
  // Exercise the actual shell runner without waiting through its backoff.
  writeFileSync(join(tools, 'sleep'), '#!/bin/sh\nprintf "%s\\n" "$1" >> delays.txt\n', { mode: 0o755 });

  const result = spawnSync('bash', [runner], {
    cwd: directory,
    env: { ...process.env, PATH: `${tools}${delimiter}${process.env.PATH}` },
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.ifError(result.error);
  const read = (file) => readFileSync(join(directory, file), 'utf8');
  return { ...result, read, calls: JSON.parse(read('calls.json')) };
}

test('successful build runs once and keeps its diagnostics', (t) => {
  const result = runBuild(t, [{ code: 0, output: 'BUILD SUCCESSFUL' }]);
  assert.equal(result.status, 0);
  assert.equal(result.calls.length, 1);
  assert.deepEqual(result.calls[0], ['--no-daemon', '--console=plain', '--max-workers=2', 'assembleDebug']);
  assert.match(result.read('build/native-build-logs/attempt-1.log'), /BUILD SUCCESSFUL/);
});

test('Maven Central 429 retries with bounded backoff and then succeeds', (t) => {
  const result = runBuild(t, [
    { code: 1, output: transientError() },
    { code: 1, output: transientError(503) },
    { code: 0, output: 'BUILD SUCCESSFUL' },
  ]);
  assert.equal(result.status, 0);
  assert.equal(result.calls.length, 3);
  assert.equal(result.read('delays.txt'), '20\n40\n');
  assert.match(result.read('build/native-build-logs/attempt-1.log'), /status code 429/);
  assert.match(result.read('build/native-build-logs/attempt-3.log'), /BUILD SUCCESSFUL/);
});

test('persistent rate limiting fails after three attempts with the original exit status', (t) => {
  const result = runBuild(t, [{ code: 17, output: transientError() }]);
  assert.equal(result.status, 17);
  assert.equal(result.calls.length, 3);
  assert.equal(result.read('delays.txt'), '20\n40\n');
  assert.match(result.stderr, /still failed after 3 attempts/);
});

for (const [description, output] of [
  ['compiler failure', 'Compilation failed; see the compiler error output for details.'],
  ['denied dependency access', transientError(403)],
  ['missing dependency', transientError(404)],
  ['unrecognized download host', transientError(429, 'example.invalid')],
  ['mixed permanent and temporary downloads', `${transientError()}\n${transientError(404)}`],
  ['missing artifact alongside rate limiting', `${transientError()}\nCould not find example:missing-library:1.0.`],
  ['compiler failure alongside rate limiting', `${transientError()}\nCompilation failed; see the compiler error output for details.`],
]) {
  test(`${description} fails immediately without being hidden by retries`, (t) => {
    const result = runBuild(t, [{ code: 23, output }]);
    assert.equal(result.status, 23);
    assert.equal(result.calls.length, 1);
    assert.match(result.stderr, /will not be retried/);
  });
}

test('a non-retryable failure after a transient error stops with its own exit code', (t) => {
  const result = runBuild(t, [
    { code: 1, output: transientError() },
    { code: 25, output: 'Android resource linking failed' },
    { code: 0, output: 'must not be reached' },
  ]);
  assert.equal(result.status, 25);
  assert.equal(result.calls.length, 2);
  assert.equal(result.read('delays.txt'), '20\n');
});

test('termination is not retried even if a previous line mentions rate limiting', (t) => {
  const result = runBuild(t, [{ code: 137, output: transientError() }]);
  assert.equal(result.status, 137);
  assert.equal(result.calls.length, 1);
});

test('Gradle wrapper HTTP 502 download failure is retried', (t) => {
  const result = runBuild(t, [
    { code: 1, output: 'java.io.IOException: Server returned HTTP response code: 502 for URL: https://services.gradle.org/distributions/gradle-8.14.3-all.zip' },
    { code: 0, output: 'BUILD SUCCESSFUL' },
  ]);
  assert.equal(result.status, 0);
  assert.equal(result.calls.length, 2);
});
