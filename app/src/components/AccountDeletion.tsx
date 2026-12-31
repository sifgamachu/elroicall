import { useEffect, useId, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Link } from 'react-router';
import { LoaderCircle, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SUPABASE_ANON_KEY } from '@/lib/api';
import { SUPABASE_URL } from '@/lib/api';
import { AccountDeletionError, clearDeletedAccountStorage, requestAccountDeletion } from '@/lib/account-deletion';
import { forgetMembershipIdentity } from '@/lib/native-membership';
import { configureAndroidAccountability } from '@/lib/accountability-native';
import { DEFAULT_ACCOUNTABILITY_SETTINGS } from '@/lib/accountability';
import { useDraft } from '@/lib/draft';
import { APP_RETURN_KEY } from '@/lib/app-signin-return';

export default function AccountDeletion({ session, onDeleted }: { session: Session; onDeleted: (deviceWarning: boolean, membershipPending: boolean) => void }) {
  const id = useId();
  const { setDraft } = useDraft();
  const [confirmation, setConfirmation] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState('');
  const [reauthenticate, setReauthenticate] = useState(false);
  const [retryAt, setRetryAt] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!retryAt) return;
    const update = () => setSeconds(Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)));
    update(); const timer = setInterval(update, 1000); return () => clearInterval(timer);
  }, [retryAt]);
  async function signInAgain() {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try { const { error } = await supabase.auth.signOut({ scope: 'local' }); if (error) throw error; }
    catch { if (mounted.current) setError('Sign out could not finish. Please try again.'); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  async function remove() {
    if (pending.current || confirmation !== 'DELETE' || !acknowledged || seconds > 0) return;
    pending.current = true; setBusy(true); setError(''); setReauthenticate(false);
    try {
      const current = await supabase.auth.getSession();
      if (!current.data.session || current.data.session.user.id !== session.user.id) throw new AccountDeletionError('sign_in_required');
      await forgetMembershipIdentity();
      setAttempted(true);
      const result = await requestAccountDeletion({ url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY }, current.data.session.access_token);
      if (!mounted.current) return;
      if (result.status === 'pending') { setSeconds(result.retry_after); setRetryAt(Date.now() + result.retry_after * 1000); return; }
      // Never sign out a different account if another tab changed the session.
      const latest = await supabase.auth.getSession();
      if (latest.data.session && latest.data.session.user.id !== session.user.id) return;
      let deviceWarning = false;
      try { clearDeletedAccountStorage(window.localStorage); } catch { deviceWarning = true; }
      try { window.sessionStorage.removeItem(APP_RETURN_KEY); } catch { /* Navigation metadata contains no private data. */ }
      try { await configureAndroidAccountability(DEFAULT_ACCOUNTABILITY_SETTINGS); } catch { deviceWarning = true; }
      if (!mounted.current) return;
      setDraft('');
      // The backend already revoked sessions; clear this device's Auth cache too.
      try { const signedOut = await supabase.auth.signOut({ scope: 'local' }); if (signedOut.error) deviceWarning = true; }
      catch { deviceWarning = true; }
      onDeleted(deviceWarning, result.membership_cleanup === 'requested');
    } catch (issue) {
      if (mounted.current) {
        const failure = issue instanceof AccountDeletionError ? issue : new AccountDeletionError('cleanup_incomplete');
        setError(failure.message);
        setReauthenticate(['recent_sign_in_required', 'sign_in_required', 'finish_incomplete'].includes(failure.code));
      }
    } finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  return <section className="dash-card" aria-labelledby={`${id}-heading`}>
    <div className="dash-card-heading"><span className="elroi-icon-tile"><Trash2 size={22}/></span><div><h2 id={`${id}-heading`}>Permanently delete your account</h2><p>{session.user.email || 'Your signed-in phone account'}</p></div></div>
    <p className="dash-help">This removes your sign-in, account preferences, calling number and PIN, saved notes, account reading progress, call plans, and call records and audio linked to your account. It also clears ElroiCall reading progress, drafts, and Walk with Me settings from this device. This cannot be undone.</p>
    <p className="dash-help">Future calls will be paused when cleanup starts. A call already ringing may still arrive. If cleanup needs time or encounters an error, return to this page to finish.</p>
    <p className="dash-help"><strong>Manage billing separately.</strong> Deleting your account does not cancel an Apple or Google subscription. Cancel with the store before deleting if you want billing to stop. You may lose access to remaining membership time.</p>
    <div className="dash-account-links"><a href="https://apps.apple.com/account/subscriptions" target="_blank" rel="noreferrer">Apple subscriptions</a><a href="https://play.google.com/store/account/subscriptions" target="_blank" rel="noreferrer">Google Play subscriptions</a></div>
    <form className="dash-form-stack" onSubmit={event => { event.preventDefault(); void remove(); }}>
      <label className="dash-help"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} disabled={busy}/> I understand that account deletion does not cancel store billing.</label>
      <label className="dash-field" htmlFor={`${id}-confirmation`}>Type DELETE to confirm<input id={`${id}-confirmation`} autoComplete="off" spellCheck={false} value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy} required maxLength={6}/></label>
      {retryAt > 0 && <p className="dash-banner" role="status">Future calls are paused while cleanup settles. {seconds > 0 ? `Wait ${seconds} seconds, then continue deletion.` : 'You can now continue deletion.'} Keep this page open until deletion is confirmed.</p>}
      {error && <p className="dash-error" role="alert">{error}</p>}
      {reauthenticate ? <button type="button" className="elroi-button elroi-button-dark" disabled={busy} onClick={() => void signInAgain()}>Sign in again to continue</button> : <button type="submit" className="elroi-button elroi-button-dark" disabled={busy || seconds > 0 || confirmation !== 'DELETE' || !acknowledged}>{busy ? <><LoaderCircle size={18} className="animate-spin"/>Deleting…</> : retryAt ? 'Continue account deletion' : 'Delete my account permanently'}</button>}
      {!busy && !attempted && <Link className="elroi-text-link" to="/account/?view=settings">Keep my account</Link>}
    </form>
  </section>;
}
