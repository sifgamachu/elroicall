export type DeletionResult = { status: 'deleted'; membership_cleanup: 'requested' | 'complete' } | { status: 'pending'; retry_after: number };
export class AccountDeletionError extends Error {
  code: string;
  constructor(code: string) { super(deletionErrorMessage(code)); this.code = code; }
}
export function deletionErrorMessage(code: string): string {
  const messages: Record<string, string> = {
    invalid_confirmation: 'Type DELETE and confirm that you understand how subscriptions are managed.',
    sign_in_required: 'Sign in again to confirm that this is your account.',
    recent_sign_in_required: 'For your security, sign in again, then return here within 10 minutes to delete your account.',
    publisher_transfer_required: 'This publisher account owns films in the shared library. Contact hello@elroicall.com to transfer that content and finish deleting the account.',
    membership_cleanup_unavailable: 'Membership data cleanup is not available yet. Your account has not been deleted. Contact hello@elroicall.com for help.',
    membership_cleanup_incomplete: 'Membership data cleanup could not finish. Future calls are paused. Keep this page open and try again.',
    cleanup_unavailable: 'Account cleanup could not start. Please try again, or contact hello@elroicall.com.',
    cleanup_incomplete: 'Deletion could not be confirmed. If cleanup started, future calls remain paused. Try again to finish; do not assume your account has been deleted.',
    finish_incomplete: 'Cleanup started, but account deletion could not finish. Sign in again and return here to finish. Future calls remain paused.',
  };
  return messages[code] || messages.cleanup_incomplete;
}
export async function requestAccountDeletion(config: { url: string; anonKey: string }, token: string, client: typeof fetch = fetch): Promise<DeletionResult> {
  let response: Response;
  try {
    response = await client(`${config.url}/functions/v1/account-deletion`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, apikey: config.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation: 'DELETE', subscriptionAcknowledged: true }),
      signal: AbortSignal.timeout(120000),
    });
  } catch { throw new AccountDeletionError('cleanup_incomplete'); }
  const result: unknown = await response.json().catch(() => null);
  if (!result || typeof result !== 'object') throw new AccountDeletionError('cleanup_incomplete');
  const data = result as { status?: unknown; retry_after?: unknown; error?: unknown; membership_cleanup?: unknown };
  if (response.status === 200 && data.status === 'deleted' && ['requested', 'complete'].includes(String(data.membership_cleanup))) return { status: 'deleted', membership_cleanup: data.membership_cleanup as 'requested' | 'complete' };
  if (response.status === 202 && data.status === 'pending' && typeof data.retry_after === 'number' && Number.isFinite(data.retry_after) && data.retry_after >= 0) return { status: 'pending', retry_after: data.retry_after };
  throw new AccountDeletionError(typeof data.error === 'string' ? data.error : 'cleanup_incomplete');
}

// Clear only ElroiCall's documented device data; never clear unrelated storage.
export function clearDeletedAccountStorage(storage: Pick<Storage, 'removeItem'>): void {
  for (const key of ['elroi:schedule-draft:v1', 'elroi.scripture-library.v1', 'elroi-autumn-2026-v1', 'elroi-app-guest-study-v1', 'elroi.walk-with-me.v1', 'elroi.walk-with-me.v2']) storage.removeItem(key);
}
