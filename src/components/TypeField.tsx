// What kind of drink it is, on the batch, recipe and import forms.

import { useRef } from 'react';
import { BEVERAGE_TYPES, OFFERED_TYPES, type BeverageType } from '../db/types.ts';
import { Field } from './ui.tsx';

export function TypeField({ value, onChange }: { value: BeverageType; onChange: (type: BeverageType) => void }) {
  // Something that's already a kind no longer offered keeps it in the list, also after trying another.
  const had = useRef(new Set<BeverageType>());
  had.current.add(value);
  const types = BEVERAGE_TYPES.filter((t) => OFFERED_TYPES.includes(t) || had.current.has(t.id));
  return (
    <Field label="Type">
      <select value={value} onChange={(e) => onChange(e.target.value as BeverageType)}>
        {types.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
