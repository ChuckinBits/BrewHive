// What the person mostly brews: on the welcome and in Settings.

import { OFFERED_TYPES, BEVERAGE_TYPES, type BeverageType } from '../db/types.ts';
import { FlavorIcon } from '../icons/FlavorIcon.tsx';
import { defaultIcon } from '../lib/suggest.ts';

export function BrewsPicker({ value, onChange }: { value: BeverageType | undefined; onChange: (type: BeverageType) => void }) {
  return (
    <div className="brews-picker" role="radiogroup" aria-label="What you mostly brew">
      {BEVERAGE_TYPES.filter((t) => OFFERED_TYPES.includes(t)).map((t) => (
        <button key={t.id} type="button" role="radio" aria-checked={value === t.id} className={value === t.id ? 'welcome-mode brews-choice welcome-mode-on' : 'welcome-mode brews-choice'} onClick={() => onChange(t.id)}>
          <FlavorIcon id={defaultIcon(t.id)} size={36} />
          <strong>{t.label}</strong>
        </button>
      ))}
    </div>
  );
}
