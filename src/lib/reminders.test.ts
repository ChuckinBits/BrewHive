import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, BatchEvent, Reminder } from '../db/types.ts';
import { canSnooze, closedBy, daysAhead, doneNow, dueBadge, dueFor, dueItems, actionFor, isBacksweetenOrBottle, kindOfEntry, nextTime, reminderTitle, snoozed, suggestion, tickedBy } from './reminders.ts';

const r = (over: Partial<Reminder> = {}): Reminder =>
  ({ id: 'r' + Math.random(), batchId: 'b', kind: 'reading', text: '', dueAt: '2026-12-02T18:00', repeat: 'none', note: '', doneAt: null, createdAt: '', updatedAt: '', deletedAt: null, ...over }) as Reminder;
const ev = (over: Partial<BatchEvent>) => ({ id: 'e', batchId: 'b', date: '2026-12-02T09:00', note: '', value: null, ...over }) as BatchEvent;
const batch = (over: Partial<Batch> = {}) => ({ id: 'b', name: 'B', status: 'primary', ingredients: [], deletedAt: null, ...over }) as Batch;

test('titles', () => {
  assert.equal(reminderTitle(r()), 'Take a reading');
  assert.equal(reminderTitle(r({ kind: 'other', text: 'Order more Fermaid O' })), 'Order more Fermaid O');
});

test('entries that tick reminders off', () => {
  assert.equal(kindOfEntry(ev({ type: 'gravity', value: 1.05 })), 'reading');
  assert.equal(kindOfEntry(ev({ type: 'gravity', og: true })), null);
  assert.equal(kindOfEntry(ev({ type: 'status', toStatus: 'secondary' })), 'rack');
  assert.equal(kindOfEntry(ev({ type: 'status', toStatus: 'bottled' })), 'bottle');
  assert.equal(kindOfEntry(ev({ type: 'tasting' })), 'taste');
  assert.equal(kindOfEntry(ev({ type: 'note' })), null);
  const open = [r(), r({ dueAt: '2026-12-09T18:00' }), r({ kind: 'taste' }), r({ batchId: 'other' })];
  // logged today: the reading due today, not next week's, not a tasting, not another batch's
  assert.deepEqual(tickedBy(ev({ type: 'gravity', value: 1.04 }), open), [open[0]]);
  assert.deepEqual(closedBy(ev({ type: 'status', toStatus: 'bottled' }), open).length, 3);
});

test('times: 6 pm a few days on, repeats, snoozing', () => {
  assert.equal(daysAhead('2026-12-02T09:30', 3), '2026-12-05T18:00');
  assert.equal(nextTime('2026-12-31T18:00', 'daily'), '2027-01-01T18:00');
  assert.equal(nextTime('2026-12-02T18:00', 'weekly'), '2026-12-09T18:00');
  assert.equal(nextTime('2026-01-31T18:00', 'monthly'), '2026-02-28T18:00');
  assert.equal(nextTime('2026-12-15T18:00', 'monthly'), '2027-01-15T18:00');
  assert.equal(doneNow(r(), '2026-12-02T19:00').doneAt, '2026-12-02T19:00');
  // a monthly tasting two months late moves on past now, once
  const late = doneNow(r({ repeat: 'monthly', dueAt: '2026-10-01T18:00' }), '2026-12-02T19:00');
  assert.equal(late.dueAt, '2027-01-01T18:00');
  assert.equal(late.doneAt, null);
  assert.equal(snoozed(r(), '2026-12-02T19:00', 1).dueAt, '2026-12-03T19:00');
  // a reading due Dec 6, snoozed a day: Dec 7, never earlier
  assert.equal(snoozed(r({ dueAt: '2026-12-06T18:00' }), '2026-12-02T19:00', 1).dueAt, '2026-12-07T18:00');
  assert.equal(canSnooze(r({ dueAt: '2026-12-03T18:00' }), '2026-12-02T19:00'), true);
  assert.equal(canSnooze(r({ dueAt: '2026-12-06T18:00' }), '2026-12-02T19:00'), false);
});

test('due and coming up, with nutrient doses', () => {
  const b = batch({ ingredients: [{ id: 'd1', name: 'Fermaid O', amount: '1 g' }], nutrientPlan: { pitchedAt: '2026-12-01T09:00', og: 1.1, need: 'medium', lineIds: ['d1'] } });
  const items = dueItems([r(), r({ dueAt: '2026-12-05T18:00' }), r({ dueAt: '2026-12-20T18:00' }), r({ doneAt: 'x' })], [b], [], '2026-12-02T19:00');
  assert.equal(items.due.length, 2);
  assert.deepEqual(items.due.map((i) => i.kind), ['dose', 'reminder']);
  assert.equal(items.comingUp.length, 1);
  assert.equal(dueBadge(dueFor('b', items.due)), '2 due');
  assert.equal(dueBadge(dueFor('b', items.due.filter((i) => i.kind === 'dose'))), 'Nutrients due');
  assert.equal(dueBadge(dueFor('none', items.due)), undefined);
});

test('suggestions after entries', async () => {
  const { suggestAfter } = await import('./reminders.ts');
  const b = batch({ status: 'primary' });
  const g = (id: string, date: string, value: number) => ev({ id, type: 'gravity', date, value });
  const t = [g('1', '2026-11-28T18:00', 1.1), g('2', '2026-12-01T18:00', 1.08)];
  assert.equal(suggestAfter(t[1], b, t, [])?.prompt, 'Take another reading in 3 days?');
  const steady = [...t, g('3', '2026-12-04T18:00', 1.0805)];
  assert.equal(suggestAfter(steady[2], b, steady, [])?.kind, 'rack');
  // already reminded: nothing
  assert.equal(suggestAfter(t[1], b, t, [r({ kind: 'reading' })]), null);
  assert.equal(suggestAfter(ev({ type: 'status', toStatus: 'aging' }), batch({ status: 'aging' }), [], [])?.repeat, 'monthly');
  assert.equal(suggestAfter(ev({ type: 'stabilize' }), b, [], [])?.days, 1);
  assert.equal(suggestAfter(ev({ type: 'ingredient', ingredient: 'Oak cubes' }), b, [], [])?.text, 'Taste the oak');
  assert.equal(suggestAfter(ev({ type: 'status', toStatus: 'primary' }), batch({ nutrientPlan: { pitchedAt: 'x', og: 1.1, need: 'low', lineIds: [] } }), [], []), null);
  assert.equal(suggestAfter(ev({ type: 'note' }), b, [], []), null);
});

test('"Backsweeten or bottle": Done asks which, and backsweetening ticks it off', () => {
  const after = suggestion(ev({ type: 'stabilize' }), batch({ status: 'aging' }), []);
  const either = r({ kind: 'bottle', text: after?.text ?? '' });
  const bottle = r({ kind: 'bottle' });
  assert.ok(isBacksweetenOrBottle(either));
  assert.ok(!isBacksweetenOrBottle(bottle));
  assert.ok(!isBacksweetenOrBottle(r({ kind: 'reading', text: 'Backsweeten or bottle' })));
  const item = (reminder: Reminder, b = batch({ status: 'aging' })) => ({ kind: 'reminder' as const, reminder, batch: b, dueAt: reminder.dueAt });
  assert.deepEqual(actionFor(item(either)), { kind: 'finish' });
  assert.deepEqual(actionFor(item(bottle)), { kind: 'bottle' });
  // A batch that's been split has nothing left to log: Done just ticks its reminders off.
  assert.equal(actionFor(item(either, batch({ status: 'split' }))), null);
  assert.equal(actionFor(item(r(), batch({ status: 'split' }))), null);
  // Backsweetened: ticks off "Backsweeten or bottle" for its batch, not a plain Bottle reminder or another batch's.
  const other = r({ kind: 'bottle', text: 'Backsweeten or bottle', batchId: 'other' });
  assert.deepEqual(tickedBy(ev({ type: 'backsweeten', value: 1.01 }), [either, bottle, other]), [either]);
  // Bottling still ticks it off too.
  assert.deepEqual(tickedBy(ev({ type: 'status', toStatus: 'bottled' }), [either, bottle]), [either, bottle]);
});
