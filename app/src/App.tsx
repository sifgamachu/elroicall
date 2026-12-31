import { Navigate, Route, Routes } from "react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { DraftContext } from "@/lib/draft";
import RouteMeta from "@/components/RouteMeta";
import Home from "./pages/Home";
import NotFound from "./pages/NotFound";
import { PHONE_TEL } from "@/lib/phone";
import SeasonalExperienceProvider from "@/components/SeasonalExperienceProvider";
import NativeBridge from '@/components/NativeBridge';
import AppDock from '@/components/AppDock';
import { isAppShell } from '@/lib/native';

const Explore = lazy(() => import("./pages/Explore"));
const Watch = lazy(() => import("./pages/Watch"));
const BibleChallenge = lazy(() => import("./pages/AutumnHome"));
const AutumnJourney = lazy(() => import("./pages/AutumnJourney"));
const Schedule = lazy(() => import("./pages/Schedule"));
const About = lazy(() => import("./pages/About"));
const BeginWell = lazy(() => import("./pages/BeginWell"));
const Gift = lazy(() => import("./pages/Gift"));
const GiftRedeem = lazy(() => import("./pages/GiftRedeem"));
const MemberRoom = lazy(() => import("./pages/MemberRoom"));
const DeleteAccount = lazy(() => import("./pages/DeleteAccount"));
const AuthConfirm = lazy(() => import("./pages/AuthConfirm"));
const ElroiApp = lazy(() => import('./pages/ElroiApp'));

export default function App() {
  const [draft, setDraft] = useState("");
  const [draftOwner,setDraftOwner]=useState<string|null>(null);
  useEffect(()=>{
    if(!draftOwner)return;
    let active=true;let changed=false;let unsubscribe:(()=>void)|undefined;
    // Keep the public landing page light; the Auth SDK is needed only for a private continuation.
    void import('@/lib/supabase').then(({supabase})=>{
      if(!active)return;
      const check=(id:string|undefined)=>{if(active&&id!==draftOwner){setDraft('');setDraftOwner(null);}};
      const {data}=supabase.auth.onAuthStateChange((_event,session)=>{changed=true;check(session?.user.id);});
      unsubscribe=()=>data.subscription.unsubscribe();
      void supabase.auth.getSession().then(({data})=>{if(!changed)check(data.session?.user.id);}).catch(()=>check(undefined));
    }).catch(()=>{if(active){setDraft('');setDraftOwner(null);}});
    return()=>{active=false;unsubscribe?.();};
  },[draftOwner]);
  return (
    <SeasonalExperienceProvider><DraftContext.Provider value={{ draft, setDraft,setPrivateDraft:(text,owner)=>{setDraftOwner(owner);setDraft(text);} }}>
      <RouteMeta />
      <NativeBridge />
      <Suspense fallback={<main className="grid min-h-screen place-content-center gap-5 bg-[#f8f9fc] px-6 text-center text-parchment"><p role="status" className="text-lg">Opening your conversation…</p><a href={PHONE_TEL} className="min-h-11 text-gold-bright underline">Prefer voice? Call El Roi</a></main>}>
      <Routes>
        <Route path="/auth/confirm" element={<AuthConfirm />} />
        <Route path="/auth/confirm/" element={<AuthConfirm />} />
        <Route path="/" element={isAppShell() ? <Navigate to="/app/" replace/> : <Home />} />
        <Route path="/app/*" element={<ElroiApp />} />
        <Route path="/watch" element={<Watch />} />
        <Route path="/watch/" element={<Watch />} />
        <Route path="/watch/:slug" element={<Watch />} />
        <Route path="/watch/:slug/" element={<Watch />} />
        <Route path="/bible-challenge" element={<BibleChallenge />} />
        <Route path="/bible-challenge/" element={<BibleChallenge />} />
        <Route path="/journey" element={<AutumnJourney />} />
        <Route path="/journey/" element={<AutumnJourney />} />
        <Route path="/journey/:day" element={<AutumnJourney />} />
        <Route path="/journey/:day/" element={<AutumnJourney />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/explore/" element={<Explore />} />
        <Route path="/explore/:momentId" element={<Explore />} />
        <Route path="/explore/:momentId/" element={<Explore />} />
        <Route path="/begin" element={<BeginWell />} />
        <Route path="/begin/" element={<BeginWell />} />
        <Route path="/schedule" element={<Schedule />} />
        <Route path="/schedule/" element={<Schedule />} />
        <Route path="/gift" element={<Gift />} />
        <Route path="/gift/" element={<Gift />} />
        <Route path="/g" element={<GiftRedeem />} />
        <Route path="/g/" element={<GiftRedeem />} />
        <Route path="/g/:code" element={<GiftRedeem />} />
        <Route path="/about" element={<About />} />
        <Route path="/about/" element={<About />} />
        <Route path="/account" element={<MemberRoom />} />
        <Route path="/account/" element={<MemberRoom />} />
        <Route path="/delete-account" element={<DeleteAccount />} />
        <Route path="/delete-account/" element={<DeleteAccount />} />
        <Route path="/dashboard" element={<MemberRoom />} />
        <Route path="/dashboard/" element={<MemberRoom />} />
        <Route path="/signup" element={<Navigate to="/account/?mode=signup" replace />} />
        <Route path="/signup/" element={<Navigate to="/account/?mode=signup" replace />} />
        <Route path="/login" element={<Navigate to="/account/?mode=signin" replace />} />
        <Route path="/portal" element={<Navigate to="/account" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      {isAppShell() && <AppDock />}
    </DraftContext.Provider></SeasonalExperienceProvider>
  );
}
