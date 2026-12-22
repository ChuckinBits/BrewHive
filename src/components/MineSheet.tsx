// A recipe someone shared stays as they wrote it. "Make it mine" gives you a copy to change; your
// notes on theirs can change without one.

import { useState } from 'react';
import { recipes } from '../db/store.ts';
import type { Recipe } from '../db/types.ts';
import { makeMine } from '../lib/recipeShare.ts';
import { navigate } from '../lib/router.tsx';
import { Field, Sheet, toast } from './ui.tsx';

export function MakeMineSheet({ recipe, edit, onClose }: { recipe: Recipe; /** Asked for from Edit: on to the form. */ edit: boolean; onClose: () => void }) {
  const by = recipe.sharedFrom?.by;
  const [saving, setSaving] = useState(false);
  const make = async () => {
    setSaving(true);
    const copy = await recipes.save(makeMine(recipe));
    toast('This copy is yours');
    // The recipe page stays, with the copy on it, so the sheet has to close itself.
    onClose();
    navigate(`/recipes/${copy.id}`);
    if (edit) navigate(`/recipes/${copy.id}/edit`);
  };
  return (
    <Sheet title="Make it mine?" onClose={onClose}>
      <p>{by ? `This is ${by}’s recipe, kept as ${by} wrote it.` : 'This recipe was shared with you, and is kept as it was written.'} To change it, make your own copy:</p>
      <ul className="version-diff">
        {['Yours to edit, with its own versions', `Says “Based on ${recipe.name.trim()}${by ? ` by ${by}` : ''}”, also when you share it`, `${by ? `${by}’s` : 'The'} original stays, and can still be updated`].map((line) => (
          <li key={line} className="diff-add">
            <b aria-hidden="true">✓</b>
            <span>{line}</span>
          </li>
        ))}
      </ul>
      <div className="make-mine">
        <button type="button" className="btn btn-primary btn-block" disabled={saving} onClick={() => void make()}>
          Make my own copy
        </button>
        <button type="button" className="btn btn-block" onClick={onClose}>
          Cancel
        </button>
      </div>
      <p className="field-hint">Your rating, notes and cover photo can change without a copy.</p>
    </Sheet>
  );
}

export function RecipeNotesSheet({ recipe, onClose }: { recipe: Recipe; onClose: () => void }) {
  const [notes, setNotes] = useState(recipe.notes);
  return (
    <Sheet title="Notes" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void recipes.save({ ...recipe, notes: notes.trim() }).then(() => {
            toast('Notes saved');
            onClose();
          });
        }}
      >
        <Field label="Notes">
          <textarea name="recipe-notes" rows={5} value={notes} autoFocus onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <button type="submit" className="btn btn-primary btn-block">
          Save notes
        </button>
      </form>
    </Sheet>
  );
}
