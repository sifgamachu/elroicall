import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_RETURN_KEY, APP_RETURN_LIFETIME, appReturnPath, appReturnFromSearch, appSignInUrl, rememberAppReturn, takeAppReturn } from '../src/lib/app-signin-return.ts';
import { authReturnUrl } from '../src/lib/account-auth.ts';

function storage() {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: key => entries.delete(key) };
}

test('known app destinations preserve the selected study day', () => {
  assert.equal(appReturnPath('/app'), '/app/');
  for (const tab of ['watch', 'cinema', 'study', 'calls', 'walk', 'you', 'membership', 'studio']) {
    assert.equal(appReturnPath(`/app/${tab}`), `/app/${tab}/`);
  }
  assert.equal(appReturnPath('/app/study?day=12'), '/app/study/?day=12');
  assert.equal(appReturnPath('/app/study/?day=84'), '/app/study/?day=84');
  assert.equal(appReturnPath('/app/video/in-the-beginning'), '/app/video/in-the-beginning/');
});

test('external, traversal, credential, and unknown destinations are rejected', () => {
  for (const path of [
    'https://elroicall.com/app/', 'https://attacker.invalid', '//attacker.invalid/app/',
    '/app/../account/', '/app/study/../../', '/app/%2e%2e/account/', '/app\\study/',
    '/app//watch/', '/app/study/#access_token=secret', '/app/study/?access_token=secret',
    '/app/study/?day=12&refresh_token=secret', '/app/study/?day=12&next=https://attacker.invalid',
    '/app/study/?day=0', '/app/study/?day=85', '/app/study/?day=01', '/app/study/?day=2&day=3',
    '/app/you/?email=private', '/account/', '/app/not-a-page/', '/app/video/foo/bar/',
  ]) assert.equal(appReturnPath(path), null, path);
});

test('sign-in links carry only a validated app destination', () => {
  const link = new URL(appSignInUrl('/app/study/?day=12'), 'https://elroicall.com');
  assert.equal(link.pathname, '/account/');
  assert.equal(link.searchParams.get('mode'), 'signin');
  assert.equal(appReturnFromSearch(link.search), '/app/study/?day=12');
  assert.equal(appReturnFromSearch('?next=/app/&next=https://attacker.invalid'), null);
  assert.equal(appReturnFromSearch(new URL(appSignInUrl('https://attacker.invalid'), link.origin).search), '/app/');
});

test('canonical provider return preserves only short-lived navigation metadata', () => {
  const s = storage();
  const search = new URL(appSignInUrl('/app/study/?day=12'), 'https://elroicall.com').search;
  rememberAppReturn(s, `${search}&access_token=private-token&reflection=private-text`, 1000);
  assert.deepEqual(JSON.parse(s.getItem(APP_RETURN_KEY)), { path: '/app/study/?day=12', savedAt: 1000 });
  assert.equal(authReturnUrl('/account/'), 'https://elroicall.com/account/');
  rememberAppReturn(s, '', 2000);
  assert.equal(takeAppReturn(s, 2000), '/app/study/?day=12');
  assert.equal(takeAppReturn(s, 2001), null);
});

test('expired or future metadata cannot redirect a later visit', () => {
  for (const now of [500, 1000 + APP_RETURN_LIFETIME]) {
    const s = storage();
    rememberAppReturn(s, '?next=/app/study/?day=4', 1000);
    assert.equal(takeAppReturn(s, now), null);
    assert.equal(s.getItem(APP_RETURN_KEY), null);
  }
});

test('invalid next and an explicit dashboard destination discard an older return', () => {
  for (const search of ['?next=//attacker.invalid', '?next=/app/&next=/app/watch/', '?view=settings', '?plan=known-plan']) {
    const s = storage();
    rememberAppReturn(s, '?next=/app/study/?day=4', 1000);
    rememberAppReturn(s, search, 2000);
    assert.equal(takeAppReturn(s, 3000), null);
  }
});

test('tampered and corrupt storage is consumed without accepting unsafe paths', () => {
  for (const raw of ['{', 'null', JSON.stringify({ path: '//attacker.invalid', savedAt: 1000 }), JSON.stringify({ path: '/app/', savedAt: '1000' })]) {
    const s = storage(); s.setItem(APP_RETURN_KEY, raw);
    assert.equal(takeAppReturn(s, 2000), null);
    assert.equal(s.getItem(APP_RETURN_KEY), null);
  }
});

test('blocked session storage never blocks account access', () => {
  const s = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };
  assert.doesNotThrow(() => rememberAppReturn(s, '?next=/app/watch/'));
  assert.equal(takeAppReturn(s), null);
  assert.equal(appReturnFromSearch('?next=/app/watch/'), '/app/watch/');
});
