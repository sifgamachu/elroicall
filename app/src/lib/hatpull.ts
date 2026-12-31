const HATPULL_URL = 'https://hatpull.com/?utm_source=elroicall&utm_medium=referral&utm_campaign=secret_santa';

export const HATPULL_HOME_URL = `${HATPULL_URL}&utm_content=homepage_card`;
export const HATPULL_BANNER_URL = `${HATPULL_URL}&utm_content=homepage_banner`;
export const HATPULL_FOOTER_URL = `${HATPULL_URL}&utm_content=footer`;
export const HATPULL_APP_STORE_URL = 'https://apps.apple.com/us/app/hatpull/id6835235603';

/** Secret Santa is only relevant from November through Christmas, each year. */
export function isGiftExchangeSeason(now = new Date()): boolean {
  if (!Number.isFinite(now.getTime())) return false;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit' }).format(now);
  return day >= '11-01' && day <= '12-25';
}
