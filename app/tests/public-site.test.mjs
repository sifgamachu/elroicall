import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { isGiftExchangeSeason } from '../src/lib/hatpull.ts';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
test('the gift exchange promotion shows only from November through Christmas, in New York time', () => {
  for (const at of ['2026-11-01T05:00:00Z', '2026-12-26T04:59:00Z', '2027-11-20T12:00:00Z']) assert.equal(isGiftExchangeSeason(new Date(at)), true, at);
  for (const at of ['2026-11-01T03:59:00Z', '2026-12-26T05:00:00Z', '2026-12-31T18:00:00Z', '2027-02-01T12:00:00Z', 'bad']) assert.equal(isGiftExchangeSeason(new Date(at)), false, at);
});
test('search engines may crawl every page listed in the sitemap', async () => {
  const blocked = (await read('../public/robots.txt')).split('\n').filter(line => line.startsWith('Disallow: ')).map(line => line.slice(10).trim());
  const urls = [...(await read('../public/sitemap.xml')).matchAll(/<loc>https:\/\/elroicall\.com([^<]*)<\/loc>/g)].map(match => match[1]);
  assert.ok(urls.includes('/gift/')); assert.ok(urls.includes('/journey/84/')); assert.equal(new Set(urls).size, urls.length);
  for (const url of urls) assert.ok(!blocked.some(rule => rule.endsWith('$') ? url === rule.slice(0, -1) : url.startsWith(rule)), url);
});
test('the home page does not load the Auth SDK through shared scheduling data', async () => {
  for (const file of ['../src/lib/scheduled-calls.ts', '../src/lib/api.ts']) assert.doesNotMatch(await read(file), /supabase['"];|createClient/);
});
