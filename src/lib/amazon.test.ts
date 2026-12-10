import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amazonLinksOn, amazonSearchUrl, buildConfig } from './amazon.ts';

const site = buildConfig({ VITE_AMAZON_TAG: 'brewhive-20', VITE_AMAZON_HOST: 'brewhive.app' });

test('a build with no tag has no links: forks and self-hosted copies', () => {
  assert.deepEqual(buildConfig({}), { tag: null, host: '' });
  assert.equal(amazonLinksOn(buildConfig({}), 'brewhive.app', {}), false);
});

test('the tag shows only on its own host', () => {
  assert.equal(amazonLinksOn(site, 'brewhive.app', {}), true);
  assert.equal(amazonLinksOn(site, 'mead.example.com', {}), false);
  assert.equal(amazonLinksOn(site, 'localhost', {}), false);
});

test('a tag never goes with any host: a preview gets links with no tag', () => {
  assert.deepEqual(buildConfig({ VITE_AMAZON_TAG: 'brewhive-20', VITE_AMAZON_HOST: '*' }), { tag: '', host: '*' });
  assert.deepEqual(buildConfig({ VITE_AMAZON_TAG: 'brewhive-20' }), { tag: null, host: '' });
  const preview = buildConfig({ VITE_AMAZON_HOST: '*' });
  assert.equal(amazonLinksOn(preview, 'anything.example', {}), true);
  assert.equal(amazonSearchUrl('Fermaid O', preview), 'https://www.amazon.com/s?k=Fermaid+O');
});

test('on unless turned off in More', () => {
  assert.equal(amazonLinksOn(site, 'brewhive.app', { shoppingLinks: true }), true);
  assert.equal(amazonLinksOn(site, 'brewhive.app', { shoppingLinks: false }), false);
});

test('a search for the name, with the tag', () => {
  assert.equal(amazonSearchUrl(' Lalvin 71B ', site), 'https://www.amazon.com/s?k=Lalvin+71B&tag=brewhive-20');
  assert.equal(amazonSearchUrl('Go-Ferm & Fermaid', site), 'https://www.amazon.com/s?k=Go-Ferm+%26+Fermaid&tag=brewhive-20');
});
