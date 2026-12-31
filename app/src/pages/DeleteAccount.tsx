import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Link } from 'react-router';
import { Check, LoaderCircle } from 'lucide-react';
import Brand from '@/components/Brand';
import AccountSignIn from '@/components/AccountSignIn';
import AccountDeletion from '@/components/AccountDeletion';
import { supabase } from '@/lib/supabase';
import { watchAccountSession } from '@/lib/account-session';
import '@/dashboard.css';
import '@/account-flow.css';

export default function DeleteAccount() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleted, setDeleted] = useState(false);
  const [deviceWarning, setDeviceWarning] = useState(false);
  const [membershipPending, setMembershipPending] = useState(false);
  useEffect(() => watchAccountSession(supabase.auth, next => { setSession(next); setLoading(false); }, () => { setLoading(false); setError('Your sign-in could not be restored. Sign in again below.'); }), []);
  return <div className="elroi-site min-h-screen bg-[#f8f9fc] px-5 py-8">
    <div className="mx-auto max-w-2xl"><Brand/><main id="main-content" className="mt-10 grid gap-6">
      <header><p className="elroi-kicker">ACCOUNT & DATA</p><h1 className="text-3xl font-semibold">{deleted ? 'Your account has been deleted.' : 'Delete your ElroiCall account'}</h1></header>
      {deleted ? <section className="dash-card"><p className="dash-banner" role="status"><Check size={20}/>Your ElroiCall sign-in and directly linked app data were deleted.</p>{membershipPending && <p className="dash-help">Our subscription service accepted your data deletion request and is processing it separately.</p>}<p className="dash-help">Store subscriptions are managed by Apple or Google. If you had one, check your store subscription settings to stop future billing.</p>{deviceWarning && <p className="dash-error" role="alert">Your account was deleted, but some device settings could not be cleared. Close the app and clear its stored data or uninstall it. Check Walk with Me settings if device reminders continue.</p>}<Link className="elroi-button elroi-button-primary" to="/">Return to ElroiCall</Link></section> : <>
        <p>Use this page in the app or on the web to permanently delete your account. Sign in to the account you want to remove. You will review the effects and confirm before deletion starts.</p>
        {loading ? <p role="status"><LoaderCircle className="animate-spin inline" size={20}/> Checking your sign-in…</p> : session ? <AccountDeletion key={session.user.id} session={session} onDeleted={(warning, membership) => { setDeviceWarning(warning); setMembershipPending(membership); setDeleted(true); }}/> : <section className="dash-card"><AccountSignIn initialMode="signin" initialError={error}/><p className="dash-help">After signing in, return to this page or choose Preferences → Delete account. If you no longer have access to your sign-in, email <a href="mailto:hello@elroicall.com?subject=ElroiCall%20account%20deletion" className="elroi-text-link">hello@elroicall.com</a> for help verifying ownership.</p></section>}
      </>}
      <section className="dash-card"><h2>Earlier calls and other data requests</h2><p className="dash-help">Some earlier phone calls, gift messages, and phone-only records were created before account linking was available. A phone number alone cannot identify who created those records. To request deletion of that data, contact <a href="mailto:hello@elroicall.com?subject=ElroiCall%20data%20deletion" className="elroi-text-link">hello@elroicall.com</a> so we can verify which records belong to you. Do not send passwords or your calling PIN.</p><div className="dash-account-links"><a href="/privacy/">Privacy policy</a><Link to="/account/?view=settings">Account preferences</Link></div></section>
    </main></div>
  </div>;
}
