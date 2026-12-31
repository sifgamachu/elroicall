import { withAppCors } from '../_shared/app-cors.ts';
import { fetchDeadline } from '../_shared/providers.ts';

export type DeletionSecrets = {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SITE_ORIGIN?: string;
  REVENUECAT_SECRET_KEY?: string;
};
type Manifest = { job_ids: string[]; shared_media: boolean; revenuecat_required: boolean; objects: { bucket: string; name: string }[] };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUTH_METHODS = new Set(['password', 'otp', 'oauth', 'totp', 'sso/saml', 'magiclink', 'passkey']);
class Failure extends Error {
  status: number;
  constructor(status: number, code: string) { super(code); this.status = status; }
}

// This is claim parsing, not signature validation. It is used ONLY after the
// same bearer token succeeds against the project's Auth /user endpoint.
export function verifiedSessionClaims(token: string, userId: string, now = Date.now()): { session: string; recent: boolean } {
  try {
    const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')));
    if (claims.sub !== userId || claims.role !== 'authenticated' || claims.is_anonymous === true || !UUID.test(claims.session_id)) throw Error();
    const recent = Array.isArray(claims.amr) && claims.amr.some((entry: { method?: unknown; timestamp?: unknown }) =>
      typeof entry.method === 'string' && AUTH_METHODS.has(entry.method) && typeof entry.timestamp === 'number' &&
      entry.timestamp <= now / 1000 + 30 && entry.timestamp >= now / 1000 - 600);
    return { session: claims.session_id, recent };
  } catch { throw new Failure(401, 'sign_in_required'); }
}

export function createAccountDeletionService(env: DeletionSecrets, client: typeof fetch = fetch) {
  const serviceHeaders = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
  const allowedOrigins = new Set(['https://elroicall.com', 'https://www.elroicall.com', 'https://elroicall.app', 'capacitor://localhost', 'http://localhost', 'https://localhost', env.SITE_ORIGIN || 'https://elroicall.com']);
  const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  async function rpc<T>(name: string, args: unknown): Promise<T> {
    const response = await fetchDeadline(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: serviceHeaders, body: JSON.stringify(args) }, 15000, client);
    if (!response.ok) throw new Failure(503, 'cleanup_unavailable');
    return response.status === 204 ? undefined as T : await response.json() as T;
  }
  function validateManifest(manifest: Manifest) {
    if (!manifest || !Array.isArray(manifest.job_ids) || !manifest.job_ids.every(id => typeof id === 'string' && UUID.test(id)) || !Array.isArray(manifest.objects) ||
      !manifest.objects.every(item => item && typeof item.bucket === 'string' && /^[a-z0-9][a-z0-9_-]*$/.test(item.bucket) && typeof item.name === 'string' && item.name.length > 0 && !item.name.split('/').some(part => part === '..' || part === '.'))) throw new Failure(503, 'cleanup_unavailable');
    if (manifest.shared_media) throw new Failure(409, 'publisher_transfer_required');
    if (manifest.revenuecat_required !== false && !env.REVENUECAT_SECRET_KEY) throw new Failure(503, 'membership_cleanup_unavailable');
  }
  async function removeFiles(manifest: Manifest) {
    const byBucket = new Map<string, Set<string>>();
    const add = (bucket: string, name: string) => {
      if (!byBucket.has(bucket)) byBucket.set(bucket, new Set());
      byBucket.get(bucket)!.add(name);
    };
    for (const { bucket, name } of manifest.objects) add(bucket, name);
    // The generator permits at most 10 chunks. Remove the complete owned job
    // namespace, including uploads whose database PATCH did not complete.
    for (const job of manifest.job_ids) for (let chunk = 0; chunk < 10; chunk++) add('scheduled-call-audio', `${job}/${chunk}.mp3`);
    for (const [bucket, names] of byBucket) {
      const paths = [...names];
      for (let offset = 0; offset < paths.length; offset += 100) {
        const response = await fetchDeadline(`${env.SUPABASE_URL}/storage/v1/object/${encodeURIComponent(bucket)}`, { method: 'DELETE', headers: serviceHeaders, body: JSON.stringify({ prefixes: paths.slice(offset, offset + 100) }) }, 20000, client);
        if (!response.ok) throw new Failure(503, 'cleanup_incomplete');
      }
    }
  }
  return withAppCors(async (request: Request) => {
    try {
      const origin = request.headers.get('origin');
      if (origin && !allowedOrigins.has(origin)) throw new Failure(403, 'origin_not_allowed');
      if (request.method === 'OPTIONS') return reply({ ok: true });
      if (request.method !== 'POST') return reply({ error: 'use_post' }, 405);
      if (![env.SUPABASE_URL, env.SUPABASE_ANON_KEY, env.SUPABASE_SERVICE_ROLE_KEY].every(Boolean)) throw new Failure(503, 'cleanup_unavailable');
      if (Number(request.headers.get('content-length') || 0) > 1024) throw new Failure(413, 'invalid_confirmation');
      const raw = await request.text();
      if (raw.length > 1024) throw new Failure(413, 'invalid_confirmation');
      let body: Record<string, unknown>;
      try { body = JSON.parse(raw); } catch { throw new Failure(400, 'invalid_confirmation'); }
      if (!body || typeof body !== 'object' || body.confirmation !== 'DELETE' || body.subscriptionAcknowledged !== true || Object.keys(body).some(key => !['confirmation', 'subscriptionAcknowledged'].includes(key))) throw new Failure(400, 'invalid_confirmation');
      const authorization = request.headers.get('authorization');
      const bearer = authorization?.match(/^Bearer (\S+)$/)?.[1];
      if (!bearer) throw new Failure(401, 'sign_in_required');
      const auth = await fetchDeadline(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: authorization!, apikey: env.SUPABASE_ANON_KEY } }, 10000, client);
      if (!auth.ok) throw new Failure(401, 'sign_in_required');
      const user = await auth.json();
      if (typeof user.id !== 'string' || !UUID.test(user.id) || user.is_anonymous === true) throw new Failure(401, 'sign_in_required');
      const claims = verifiedSessionClaims(bearer, user.id);
      if (!await rpc<boolean>('account_deletion_session', { p_user: user.id, p_session: claims.session })) throw new Failure(401, 'sign_in_required');
      if (!claims.recent) throw new Failure(403, 'recent_sign_in_required');
      const args = { p_user: user.id };
      const before = await rpc<Manifest>('account_deletion_manifest', args);
      validateManifest(before);
      const preparation = await rpc<{ ready: boolean; retry_after: number }>('account_deletion_prepare', args);
      if (!preparation.ready) return reply({ status: 'pending', retry_after: preparation.retry_after }, 202);
      const manifest = await rpc<Manifest>('account_deletion_manifest', args);
      validateManifest(manifest);
      await removeFiles(manifest);
      let membershipCleanup: 'requested' | 'complete' = 'complete';
      if (env.REVENUECAT_SECRET_KEY) {
        const response = await fetchDeadline(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(user.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${env.REVENUECAT_SECRET_KEY}`, 'Content-Type': 'application/json' } }, 15000, client);
        // An absent subscriber is already clean. Other failures must not be hidden.
        if (!response.ok && response.status !== 404) throw new Failure(503, 'membership_cleanup_incomplete');
        // A validated receipt confirms the provider accepted asynchronous
        // erasure. Report that timing honestly; do not GET/create the customer.
        if (response.ok) {
          const receipt = await response.json().catch(() => null);
          if (receipt?.deleted !== true) throw new Failure(503, 'membership_cleanup_incomplete');
          membershipCleanup = 'requested';
        }
      }
      await rpc('account_deletion_purge', args);
      // Supabase's global logout removes refresh sessions. Access tokens may
      // remain signed until expiry, so deletion follows and writes stay blocked.
      const signout = await fetchDeadline(`${env.SUPABASE_URL}/auth/v1/logout?scope=global`, { method: 'POST', headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: authorization! } }, 10000, client);
      if (!signout.ok) throw new Failure(503, 'cleanup_incomplete');
      const deletion = await fetchDeadline(`${env.SUPABASE_URL}/auth/v1/admin/users/${user.id}`, { method: 'DELETE', headers: serviceHeaders, body: JSON.stringify({ should_soft_delete: false }) }, 15000, client);
      if (!deletion.ok) throw new Failure(503, 'finish_incomplete');
      return reply({ status: 'deleted', membership_cleanup: membershipCleanup });
    } catch (issue) {
      return reply({ error: issue instanceof Failure ? issue.message : 'cleanup_incomplete' }, issue instanceof Failure ? issue.status : 503);
    }
  }, env.SITE_ORIGIN);
}
