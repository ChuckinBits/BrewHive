// Small building blocks shared by every screen.

import { Children, cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { Icon, type IconName } from '../icons/Icon.tsx';
import { Link, goBack, useFrom } from '../lib/router.tsx';
import { fmtRating } from '../lib/format.ts';
import { fieldName } from '../lib/fieldName.ts';

// --- Rating -----------------------------------------------------------------

const STAR = 'M12 2.2l2.9 6 6.6 1-4.8 4.6 1.1 6.6L12 17.3l-5.8 3.1 1.1-6.6L2.5 9.2l6.6-1z';

/** The 0 to 10 rating shown at a glance, as a number inside a star. With `reserve`, an unrated item keeps the same space. */
export function RatingBadge({ rating, reserve = false, small = false }: { rating: number | null | undefined; reserve?: boolean; small?: boolean }) {
  if (rating == null) return reserve ? <span className="rating rating-none" aria-hidden="true" /> : null;
  return (
    <span className={small ? 'rating rating-small' : 'rating'} role="img" aria-label={`Rated ${fmtRating(rating)} out of 10`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={STAR} />
      </svg>
      <span className="rating-number" aria-hidden="true">
        {fmtRating(rating)}
      </span>
    </span>
  );
}

export function RatingInput({ value, onChange }: { value: number | null; onChange: (value: number | null) => void }) {
  const id = useId();
  return (
    <div className="rating-input">
      <div className="rating-input-head">
        <label htmlFor={id}>Rating</label>
        {value == null ? <span className="muted">Not rated</span> : <RatingBadge rating={value} />}
      </div>
      <div className="rating-input-row">
        <input
          id={id}
          type="range"
          min="0"
          max="10"
          step="0.5"
          value={value ?? 5}
          onChange={(e) => onChange(Number(e.target.value))}
          className={value == null ? 'range-unset' : undefined}
        />
        {value != null && (
          <button type="button" className="btn btn-quiet btn-small" onClick={() => onChange(null)}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * The rating on a batch, recipe or bottle page. It only shows the rating: a scroll on a phone that
 * lands on a slider used to change it. Rate / Change opens a sheet with the slider, and nothing is
 * saved until Save.
 */
export function RatingCard({ value, name, onChange }: { value: number | null; name: string; onChange: (value: number | null) => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="card rating-card">
      <div className="rating-card-row">
        <span className="rating-card-label">Rating</span>
        {value == null ? <span className="muted">Not rated</span> : <RatingBadge rating={value} />}
        <button type="button" className="btn btn-small" onClick={() => setEditing(true)}>
          {value == null ? 'Rate' : 'Change'}
        </button>
      </div>
      {editing && (
        <RatingSheet
          name={name}
          value={value}
          onClose={() => setEditing(false)}
          onSave={(rating) => {
            setEditing(false);
            if (rating !== value) onChange(rating);
          }}
        />
      )}
    </section>
  );
}

function RatingSheet({ name, value, onSave, onClose }: { name: string; value: number | null; onSave: (value: number | null) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <Sheet title={`Rate ${name}`} onClose={onClose}>
      <RatingInput value={draft} onChange={setDraft} />
      <div className="button-row">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onSave(draft)}>
          Save
        </button>
      </div>
    </Sheet>
  );
}

// --- Layout -----------------------------------------------------------------

interface TopBarProps {
  title: string;
  /** Address of the parent screen. Shows a back arrow when given. */
  back?: string;
  children?: ReactNode;
}

export function TopBar({ title, back, children }: TopBarProps) {
  // Back goes to the page you came from. Opened first (from a bookmark or a link outside the app), it
  // goes to where withFrom says it was opened from, or else to the page's usual parent.
  const from = useFrom();
  const fallback = from ?? back;
  return (
    <header className="topbar">
      {back && (
        <a
          href={'#' + fallback}
          className="icon-btn"
          aria-label="Back"
          onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            goBack(fallback as string);
          }}
        >
          <Icon name="back" />
        </a>
      )}
      <h1 className={back ? 'topbar-title topbar-title-small' : 'topbar-title'}>{title}</h1>
      <div className="topbar-actions">{children}</div>
    </header>
  );
}

export function Fab({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="fab" aria-label={label}>
      <Icon name="plus" size={28} />
    </Link>
  );
}

export function EmptyState({ art, title, children }: { art: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-art">{art}</div>
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Stat({ label, value, highlight = false, extra }: { label: string; value: ReactNode; highlight?: boolean; extra?: ReactNode }) {
  return (
    <div className={highlight ? 'stat stat-highlight' : 'stat'}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
      {extra && <span className="stat-extra">{extra}</span>}
    </div>
  );
}

// --- Form controls ----------------------------------------------------------

interface FieldProps {
  label: string;
  hint?: string;
  children: ReactNode;
}

/** A label wrapped around its control, so tapping the label focuses it. */
const FIELD_TAGS = new Set(['input', 'select', 'textarea']);

/**
 * Gives a field's input, select or textarea a name from its label when it has neither an id nor a
 * name. Browsers expect one, and list each field without one in their developer tools.
 */
function named(children: ReactNode, label: string): ReactNode {
  return Children.map(children, (child) => {
    if (!isValidElement<{ id?: string; name?: string }>(child) || typeof child.type !== 'string' || !FIELD_TAGS.has(child.type)) return child;
    return child.props.id || child.props.name ? child : cloneElement(child, { name: fieldName(label) });
  });
}

export function Field({ label, hint, children }: FieldProps) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {named(children, label)}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { id: T; label: string; icon?: IconName }[];
  onChange: (value: T) => void;
  /** Hides the option text and shows only the icons. */
  iconsOnly?: boolean;
  /** For lessons to point at it (and each option, as `${tour}-${id}`). */
  tour?: string;
}

export function Segmented<T extends string>({ label, value, options, onChange, iconsOnly = false, tour }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="group" aria-label={label} data-tour={tour}>
      {options.map((option) => (
        <button
          key={option.id}
          data-tour={tour ? `${tour}-${option.id}` : undefined}
          type="button"
          className={option.id === value ? 'segment segment-on' : 'segment'}
          aria-pressed={option.id === value}
          aria-label={iconsOnly ? option.label : undefined}
          onClick={() => onChange(option.id)}
        >
          {option.icon && <Icon name={option.icon} size={20} />}
          {!iconsOnly && option.label}
        </button>
      ))}
    </div>
  );
}

interface UnitFieldProps<T extends string> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  unit: T;
  units: { id: T; label: string; name: string }[];
  onUnit: (unit: T) => void;
  placeholder?: string;
  hint?: ReactNode;
  autoFocus?: boolean;
  name?: string;
  /** What the unit switch is called, when "Volume unit" and the like won't do. */
  unitLabel?: string;
}

/** A number with a small unit switch beside it, such as gal / L or °F / °C. */
export function UnitField<T extends string>({ label, value, onChange, unit, units, onUnit, placeholder, hint, autoFocus, name, unitLabel = `${label} unit` }: UnitFieldProps<T>) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="unit-input">
        <input id={id} name={name} type="text" inputMode="decimal" value={value} placeholder={placeholder} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
        <div className="unit-switch" role="group" aria-label={unitLabel}>
          {units.map((u) => (
            <button key={u.id} type="button" aria-pressed={u.id === unit} aria-label={u.name} className={u.id === unit ? 'unit-on' : undefined} onClick={() => onUnit(u.id)}>
              {u.label}
            </button>
          ))}
        </div>
      </div>
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

export const VOLUME_UNITS = [
  { id: 'gal' as const, label: 'gal', name: 'Gallons' },
  { id: 'L' as const, label: 'L', name: 'Liters' },
];

/** What a gravity is typed in. Brix is turned into a gravity, which is what's saved. */
export const GRAVITY_UNITS = [
  { id: 'sg' as const, label: 'SG', name: 'SG' },
  { id: 'brix' as const, label: '°Brix', name: 'Brix' },
];

export const TEMP_UNITS = [
  { id: 'F' as const, label: '°F', name: 'Fahrenheit' },
  { id: 'C' as const, label: '°C', name: 'Celsius' },
];

// --- Sheets (dialogs that slide up from the bottom) -------------------------

interface SheetProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

// Open sheets, oldest first. A sheet can open another on top (an ingredient's page over a batch's
// ingredient): Escape closes only the top one, and the page stays locked until the last one closes.
const openSheets: object[] = [];

export function Sheet({ title, onClose, children }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const me = {};
    openSheets.push(me);
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openSheets[openSheets.length - 1] === me) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('sheet-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      openSheets.splice(openSheets.indexOf(me), 1);
      if (openSheets.length === 0) document.body.classList.remove('sheet-open');
      previous?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

interface ConfirmProps {
  title: string;
  message: string;
  confirmLabel: string;
  /** "danger" (the default) for deleting; "normal" for actions that can be undone. */
  tone?: 'danger' | 'normal';
  cancelLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmSheet({ title, message, confirmLabel, tone = 'danger', cancelLabel = 'Cancel', onConfirm, onClose }: ConfirmProps) {
  return (
    <Sheet title={title} onClose={onClose}>
      <p>{message}</p>
      <div className="button-row">
        <button type="button" className="btn" onClick={onClose}>
          {cancelLabel}
        </button>
        <button type="button" className={tone === 'danger' ? 'btn btn-danger' : 'btn btn-primary'} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Sheet>
  );
}

// --- Toasts (short confirmations at the bottom of the screen) ---------------

/** A button on a toast, such as Undo. */
export interface ToastAction {
  label: string;
  run: () => void;
}

let toastMessage: { id: number; text: string; action?: ToastAction } | null = null;
const toastListeners = new Set<() => void>();
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const hideToast = () => {
  toastMessage = null;
  for (const listener of toastListeners) listener();
};

/** Shows a short message. One with an action (Undo) stays longer, so there's time to tap it. */
export function toast(text: string, action?: ToastAction): void {
  toastMessage = { id: Date.now(), text, action };
  for (const listener of toastListeners) listener();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 8000 : 3200);
}

export function Toaster() {
  const message = useSyncExternalStore(
    (listener) => {
      toastListeners.add(listener);
      return () => toastListeners.delete(listener);
    },
    () => toastMessage,
  );
  return (
    <div className="toaster" role="status" aria-live="polite">
      {message && (
        <div className={message.action ? 'toast toast-action' : 'toast'} key={message.id}>
          {message.text}
          {message.action && (
            <button
              type="button"
              className="toast-btn"
              onClick={() => {
                clearTimeout(toastTimer);
                hideToast();
                message.action!.run();
              }}
            >
              {message.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// --- Misc -------------------------------------------------------------------

/**
 * Tracks an element's width, for layouts that depend on it. Measured before the first draw: after it,
 * the layout for no width would show for a moment (the shelf's 3 columns, then a PC's 6).
 */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** An on / off switch, with its label beside it. */
/** `name` is what a screen reader says, when the label needs the card around it to make sense. */
export function Switch({ label, name = label, hint, on, onChange }: { label: string; name?: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="switch-row">
      <span className="switch-text">
        <span>{label}</span>
        {hint && <span className="field-hint">{hint}</span>}
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={name} className={on ? 'switch switch-on' : 'switch'} onClick={() => onChange(!on)}>
        <span className="switch-knob" />
      </button>
    </div>
  );
}
