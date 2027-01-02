import assert from 'node:assert/strict';
import { fmtDateShort } from './format.ts';
import { test } from 'node:test';
import { daysLeft, keptUntil, timeLeftText } from './syncTime.ts';

test('the time left counts days up to and with the last one, by the server’s day', () => {
  const at = (iso: string) => Date.parse(iso);
  // The app leaves the year out when it's this year, so what's expected depends on when this runs.
  const last = fmtDateShort('2027-01-21');
  assert.deepEqual(['2026-12-29T00:00:00Z', '2026-12-29T23:59:59Z', '2027-01-21T12:00:00Z', '2027-01-22T00:00:00Z'].map((t) => daysLeft('2027-01-21', at(t))), [23, 23, 0, -1]);
  assert.equal(timeLeftText('2027-01-21', at('2026-12-29T10:00:00Z')), `23 days, until ${last}`);
  assert.equal(timeLeftText('2027-01-21', at('2027-01-20T10:00:00Z')), `1 day, until ${last}`);
  assert.equal(timeLeftText('2027-01-21', at('2027-01-21T10:00:00Z')), `Today is the last day, ${last}`);
  assert.equal(timeLeftText(''), 'No end date');
  assert.equal(keptUntil('2027-01-21'), '2027-04-21');
});
