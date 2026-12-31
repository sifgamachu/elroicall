// Navigation metadata only. Private reflection text and auth credentials never
// belong in a return URL or in this short-lived session entry.
export const APP_RETURN_KEY = 'elroi:app-signin-return:v1';
export const APP_RETURN_LIFETIME = 30 * 60 * 1000;
type ReturnStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function appReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 200) return null;
  const parts = value.split('?');
  if (parts.length > 2) return null;
  const [path, query] = parts;
  const section = path.match(/^\/app\/(watch|cinema|study|calls|walk|you|membership|studio)\/?$/)?.[1];
  let normalized: string;
  if (path === '/app' || path === '/app/') normalized = '/app/';
  else if (section) normalized = `/app/${section}/`;
  else if (/^\/app\/video\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(path)) normalized = path.endsWith('/') ? path : `${path}/`;
  else return null;

  if (query !== undefined) {
    if (section !== 'study') return null;
    const day = query.match(/^day=([1-9][0-9]?)$/)?.[1];
    if (!day || Number(day) > 84) return null;
    return `${normalized}?day=${day}`;
  }
  return normalized;
}

export function appReturnFromSearch(search: string): string | null {
  const values = new URLSearchParams(search).getAll('next');
  return values.length === 1 ? appReturnPath(values[0]) : null;
}

export function appSignInUrl(destination: string): string {
  return `/account/?${new URLSearchParams({ mode: 'signin', next: appReturnPath(destination) || '/app/' })}`;
}

export function rememberAppReturn(storage: ReturnStorage, search: string, now = Date.now()): void {
  try {
    const query = new URLSearchParams(search);
    if (!query.has('next')) {
      // An explicit dashboard visit takes precedence over an abandoned sign-in.
      if (query.has('view') || query.has('plan')) storage.removeItem(APP_RETURN_KEY);
      return;
    }
    const path = appReturnFromSearch(search);
    if (!path || !Number.isFinite(now)) {
      storage.removeItem(APP_RETURN_KEY);
      return;
    }
    storage.setItem(APP_RETURN_KEY, JSON.stringify({ path, savedAt: now }));
  } catch { /* Account access remains available when session storage is blocked. */ }
}

export function takeAppReturn(storage: ReturnStorage, now = Date.now()): string | null {
  try {
    const raw = storage.getItem(APP_RETURN_KEY);
    storage.removeItem(APP_RETURN_KEY);
    if (!raw || raw.length > 512) return null;
    const entry: unknown = JSON.parse(raw);
    if (!entry || typeof entry !== 'object') return null;
    const { path, savedAt } = entry as { path?: unknown; savedAt?: unknown };
    if (typeof savedAt !== 'number' || !Number.isFinite(savedAt) || !Number.isFinite(now) || savedAt > now || now - savedAt >= APP_RETURN_LIFETIME) return null;
    return appReturnPath(path);
  } catch { return null; }
}
