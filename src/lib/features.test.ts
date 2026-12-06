import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES, hasFeature, modeOf, switchFeature } from './features.ts';

test('no mode yet means Advanced, with everything on', () => {
  assert.equal(modeOf({}), 'advanced');
  for (const f of FEATURES) assert.ok(hasFeature({}, f.id), f.id);
});

test('Simple has none of them', () => {
  for (const f of FEATURES) assert.equal(hasFeature({ mode: 'simple', features: { [f.id]: true } }, f.id), false, f.id);
});

test('Customize switches one off in Advanced', () => {
  const s = { mode: 'advanced' as const, ...switchFeature({}, 'costs', false) };
  assert.equal(hasFeature(s, 'costs'), false);
  assert.equal(hasFeature(s, 'stock'), true);
  assert.equal(hasFeature({ ...s, ...switchFeature(s, 'costs', true) }, 'costs'), true);
});

test("suggested reminders keep their old switch", () => {
  assert.equal(hasFeature({ suggestReminders: false }, 'suggestReminders'), false);
  const on = switchFeature({}, 'suggestReminders', true);
  assert.deepEqual(on, { features: { suggestReminders: true }, suggestReminders: true });
  assert.equal(hasFeature({ ...{ suggestReminders: false }, ...on }, 'suggestReminders'), true, 'switched back on under Customize');
});
