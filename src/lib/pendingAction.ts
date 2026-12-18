// Done on a reminder in Due opens what it's for on the batch: the reading form, the bottling sheet
// and so on. Due sets it, then goes to the batch, which takes it once when it opens.

import type { ReminderKind } from '../db/types.ts';

/** 'finish': "Backsweeten or bottle", which asks which of the two it was. */
export type BatchAction = { kind: Exclude<ReminderKind, 'other'> } | { kind: 'dose'; lineId: string } | { kind: 'finish' };

let pending: { batchId: string; action: BatchAction } | null = null;

export function setPendingAction(batchId: string, action: BatchAction): void {
  pending = { batchId, action };
}

/** The action waiting for this batch, once: taking it clears it. */
export function takePendingAction(batchId: string): BatchAction | null {
  if (!pending || pending.batchId !== batchId) return null;
  const { action } = pending;
  pending = null;
  return action;
}
