// Which numbers El Roi may dial. Accounts are free, so an unrestricted destination
// lets anyone bill this Twilio account for calls to premium or high-cost numbers.
export type PhonePolicyEnv = { OUTBOUND_EXTRA_PREFIXES?: string; OUTBOUND_HOURLY_CAP?: string };
// +1 also covers other countries and non-geographic services, so it is not enough on its own.
const BLOCKED_AREA_CODES = new Set([
  // Caribbean, Bermuda and Pacific destinations billed as international.
  '242','246','264','268','284','345','441','473','649','658','664','670','671','684','721','758','767','784','809','829','849','868','869','876',
  // Premium, personal, carrier-specific and government services.
  '500','521','522','523','524','525','526','527','528','529','533','544','566','577','588','600','622','700','710','900',
  // Toll-free numbers are businesses, never a member's own phone.
  '800','822','833','844','855','866','877','880','881','882','888','889',
]);
const DEFAULT_HOURLY_CAP = 40;

/** US and Canadian numbers, plus any prefixes an operator explicitly enables. */
export function canPlaceCallTo(phone: string, env: PhonePolicyEnv = {}): boolean {
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return false;
  if (phone.startsWith('+1')) {
    const match = /^\+1([2-9]\d{2})([2-9]\d{2})\d{4}$/.exec(phone);
    return Boolean(match) && !BLOCKED_AREA_CODES.has(match![1]) && !/11$/.test(match![1]) && match![2] !== '976';
  }
  return (env.OUTBOUND_EXTRA_PREFIXES || '').split(',').map(item => item.trim())
    .some(prefix => /^\+[2-9]\d{0,5}$/.test(prefix) && phone.startsWith(prefix));
}
/** Shared by every member-requested call, across all accounts. A typo never removes the cap. */
export const OUTBOUND_CAP_KEY = 'outbound-requested-total';
export function outboundHourlyCap(env: PhonePolicyEnv): number {
  const value = Number(env.OUTBOUND_HOURLY_CAP);
  return env.OUTBOUND_HOURLY_CAP && Number.isInteger(value) && value >= 0 ? value : DEFAULT_HOURLY_CAP;
}
