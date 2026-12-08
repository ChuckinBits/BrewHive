// Every reminder: what's due now and everything later, for all batches and none, with Add.

import { useState } from 'react';
import { DueList } from '../components/DueList.tsx';
import { EmptyState, TopBar } from '../components/ui.tsx';
import { Icon } from '../icons/Icon.tsx';
import { batches, events, reminders, useFeature, useQuery } from '../db/store.ts';
import type { Reminder } from '../db/types.ts';
import { isActive } from '../lib/batch.ts';
import { nowLocal } from '../lib/format.ts';
import { setPendingAction, type BatchAction } from '../lib/pendingAction.ts';
import { dueItems, type DueItem } from '../lib/reminders.ts';
import { navigate } from '../lib/router.tsx';
import { ReminderSheet } from './ReminderSheet.tsx';

export function RemindersScreen() {
  const data = useQuery(async () => ({ batches: await batches.list(), events: await events.list(), reminders: await reminders.list() }));
  const [editing, setEditing] = useState<Reminder | true | null>(null);
  const nutrientsOn = useFeature('nutrients');
  if (!data) return <TopBar title="Reminders" back="/more" />;
  const now = nowLocal();
  // Due now, and everything later: no horizon here, unlike Due on the batch list.
  const { due } = dueItems(data.reminders, data.batches, data.events, now, nutrientsOn);
  const later = dueItems(data.reminders, data.batches, data.events, '9999-12-31T23:59', nutrientsOn).due.filter((i) => i.dueAt > now);
  const act = (item: DueItem, action: BatchAction) => {
    if (!item.batch) return;
    setPendingAction(item.batch.id, action);
    navigate(`/batches/${item.batch.id}`);
  };
  return (
    <>
      <TopBar title="Reminders" back="/more" />
      {due.length === 0 && later.length === 0 ? (
        <EmptyState art={<Icon name="flag" size={64} />} title="No reminders">
          <p>Add one from a batch, such as a reading in 3 days, or one of your own here. Nutrient doses show up on their own.</p>
        </EmptyState>
      ) : (
        <>
          {due.length > 0 && (
            <section className="card due-card" aria-labelledby="reminders-due">
              <h2 id="reminders-due">Due now · {due.length}</h2>
              <DueList items={due} showBatch label="Due now" onAct={act} onEdit={(r) => setEditing(r)} />
            </section>
          )}
          {later.length > 0 && (
            <section className="card due-card" aria-labelledby="reminders-later">
              <h2 id="reminders-later">Later · {later.length}</h2>
              <DueList items={later} showBatch label="Later" onAct={act} onEdit={(r) => setEditing(r)} />
            </section>
          )}
        </>
      )}
      <button type="button" className="fab" aria-label="Add reminder" onClick={() => setEditing(true)}>
        <Icon name="plus" size={28} />
      </button>
      {editing && <ReminderSheet batches={data.batches.filter((b) => isActive(b.status))} existing={editing === true ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
