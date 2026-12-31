// The deployed legacy function has two credential literals. Scrub them in memory
// before logging, writing, diffing, typechecking, or packaging its source.
const ROUTE_ENV = 'const TOKEN = Deno.env.get("VOICE_ROUTE_TOKEN") ?? "";';
const ANTHROPIC_ENV = 'const ANTHROPIC_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";';

export function canonicalVoiceSource(source) {
  if (typeof source !== 'string' || !source.trim() || source.length > 2_000_000) {
    throw new Error('Invalid voice source.');
  }
  return source.replaceAll('\r\n', '\n').replace(/\n*$/, '\n');
}

function singleAssignment(source, name) {
  const matches = source.match(new RegExp(`^const ${name} = [^\\n]+;$`, 'gm')) || [];
  if (matches.length !== 1) throw new Error('Voice credential configuration changed; review required.');
  return matches[0];
}

export function assertCredentialFreeVoiceSource(source) {
  if (singleAssignment(source, 'TOKEN') !== ROUTE_ENV || singleAssignment(source, 'ANTHROPIC_KEY') !== ANTHROPIC_ENV) {
    throw new Error('Voice source must use environment credentials.');
  }
  const credentialPatterns = [
    /sk-ant-[A-Za-z0-9_-]+/,
    /sk-(?:proj|svcacct)-[A-Za-z0-9_-]+/,
    /sb_secret_[A-Za-z0-9_-]+/,
    /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/,
    /(?:const|let)\s+(?:SB_KEY|TW_TOKEN|TW_SID)\s*=\s*["'][^"'\n]+["']/,
    /(?:const|let)\s+(?:SB_KEY|TW_TOKEN|TW_SID)\s*=\s*Deno\.env\.get\(["'][^"'\n]+["']\)\s*\?\?\s*["'][^"'\n]+["']/,
  ];
  if (credentialPatterns.some(pattern => pattern.test(source))) {
    throw new Error('Unexpected credential literal; source was not released.');
  }
}

export function sanitizeLegacyVoiceCredentials(input) {
  let source = canonicalVoiceSource(input);
  const route = singleAssignment(source, 'TOKEN');
  const anthropic = singleAssignment(source, 'ANTHROPIC_KEY');
  const removed = [];
  if (route !== ROUTE_ENV) {
    const legacy = route.match(/^const TOKEN = "([^"\n]+)";$/);
    if (!legacy) throw new Error('Voice route credential configuration changed; review required.');
    removed.push(legacy[1]);
    source = source.replace(route, ROUTE_ENV);
  }
  if (anthropic !== ANTHROPIC_ENV) {
    const legacy = anthropic.match(/^const ANTHROPIC_KEY = Deno\.env\.get\("ANTHROPIC_API_KEY"\) \?\? "([^"\n]+)";$/);
    if (!legacy) throw new Error('Voice provider credential configuration changed; review required.');
    removed.push(legacy[1]);
    source = source.replace(anthropic, ANTHROPIC_ENV);
  }
  // A copied credential elsewhere is source drift, not a reason to blindly
  // rewrite code. Error messages deliberately never include source or values.
  if (removed.some(value => source.includes(value))) {
    throw new Error('Credential remains outside the reviewed assignment; source was not released.');
  }
  assertCredentialFreeVoiceSource(source);
  return source;
}
