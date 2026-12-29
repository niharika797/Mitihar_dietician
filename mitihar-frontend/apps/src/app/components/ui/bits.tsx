/** The small parts every page is built from. Their look is in src/styles/dashboard.css. */
import React from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Loader2, Search, TriangleAlert } from 'lucide-react';
import { dietLabel, plural } from '../../lib/labels';
import { Button } from './Button';

/** A warning in words. Amber = look soon, red = act or unsafe. */
export function Flag({ red, children }: { red?: boolean; children: React.ReactNode }) {
  return <span className={red ? 'flag red' : 'flag'}><TriangleAlert aria-hidden />{children}</span>;
}

/** Finished or fine. */
export function Done({ children }: { children: React.ReactNode }) {
  return <span className="done"><Check aria-hidden />{children}</span>;
}

const MARKS: Record<string, string> = { Vegetarian: '#3E8F33', Eggetarian: '#B27A0C', 'Non-Vegetarian': '#B0492F' };

/** The square diet mark used on food packets in India, with the word. */
export function DietMark({ diet }: { diet: string | null }) {
  if (!diet) return <span className="muted">Not set</span>;
  const color = MARKS[diet];
  return (
    <span className="diet">
      {color && (
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <rect x="1" y="1" width="14" height="14" rx="2.5" fill="none" stroke={color} strokeWidth="1.8" />
          {diet === 'Non-Vegetarian' ? <path d="M8 4.2 12 11.4H4Z" fill={color} /> : <circle cx="8" cy="8" r="3.4" fill={color} />}
        </svg>
      )}
      {dietLabel(diet)}
    </span>
  );
}

/** A bar next to a number that is already written out. */
export function Meter({ value, max }: { value: number; max: number }) {
  return <div className="meter" aria-hidden="true"><i style={{ width: `${max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0}%` }} /></div>;
}

export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

export function SearchInput({ label, value, onChange, busy, ...rest }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  busy?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <div className="find">
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />}
      <input type="search" className="inp" aria-label={label} placeholder={label} value={value}
        onChange={e => onChange(e.target.value)} {...rest} />
    </div>
  );
}

/** A short list to choose from, with its label on the same line. */
export function Pick<T extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <label className="pick">
      {label}
      <span>
        <select className="inp" aria-label={label} value={value} onChange={e => onChange(options.find(([v]) => String(v) === e.target.value)![0])}>
          {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
        <ChevronDown aria-hidden />
      </span>
    </label>
  );
}

export function Field({ id, label, hint, error, children }: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="hint">{hint}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  );
}

/** Without a total, "Next" stays on while a page comes back full. */
export function Pager({ page, pageSize, count, total, onPage }: {
  page: number;
  pageSize: number;
  count: number;
  total?: number;
  onPage: (page: number) => void;
}) {
  const more = total === undefined ? count === pageSize : page * pageSize < total;
  if (page === 1 && !more) return null;
  const from = (page - 1) * pageSize + 1;
  return (
    <nav className="pager" aria-label="Pages">
      <span className="muted">
        {count === 0 ? 'Nothing more' : `Showing ${from} to ${from + count - 1}${total === undefined ? '' : ` of ${total.toLocaleString('en-IN')}`}`}
      </span>
      <Button disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft aria-hidden />Previous</Button>
      <Button disabled={!more} onClick={() => onPage(page + 1)}>Next<ChevronRight aria-hidden /></Button>
    </nav>
  );
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <div className="state" role="status"><Loader2 className="animate-spin" aria-hidden /><span className="sr">{what}</span></div>;
}

export function Problem({ children, onRetry }: { children: React.ReactNode; onRetry?: () => void }) {
  return (
    <div className="state" role="alert">
      <Flag red>{children}</Flag>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="state"><p className="strong">{title}</p>{children && <p className="muted">{children}</p>}</div>;
}

/** Days of access left. Under five is a warning, because the renewal has to happen now. */
export function AccessLeft({ days }: { days: number | null }) {
  if (days === null) return <span className="muted">Not started</span>;
  if (days <= 0) return <Flag red>Ended</Flag>;
  return (
    <div className="days">
      {days < 5 ? <Flag>{plural(days, 'day')}</Flag> : <span className="muted">{plural(days, 'day')}</span>}
      <Meter value={days} max={30} />
    </div>
  );
}
