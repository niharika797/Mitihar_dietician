import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { cn } from '../ui/utils';

interface PageHeadProps {
  title: React.ReactNode;
  sub?: React.ReactNode;
  /** The one main button. */
  action?: React.ReactNode;
  /** The large version used on the overview pages, with figures on the right. */
  big?: boolean;
  aside?: React.ReactNode;
  back?: { to: string; label: string };
  /** Short facts under the title, such as allergies. */
  facts?: React.ReactNode;
  tabs?: React.ReactNode;
  /** Name of the product tour stop that points at this title. */
  tour?: string;
}

/** The teal header of a page. It joins the navigation row that the shell draws above it. */
export function PageHead({ title, sub, action, big, aside, back, facts, tabs, tour }: PageHeadProps) {
  return (
    <div className={cn('band', big && 'big', tabs && 'plan')}>
      <div className="wide">
        <div className="lead">
          <div>
            {back && <Link className="back" to={back.to}><ChevronLeft aria-hidden />{back.label}</Link>}
            <h1 data-tour={tour}>{title}</h1>
            {sub && <p>{sub}</p>}
            {facts && <div className="pfacts">{facts}</div>}
            {big && action}
          </div>
          {big ? aside : action && <div className="end">{action}</div>}
        </div>
        {tabs}
      </div>
    </div>
  );
}

/** The tabs at the bottom of the header: pass them as `tabs`. */
export function Tabs<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  // On a phone the row scrolls sideways: keep the open tab in view
  useEffect(() => {
    const tab = nav.current?.querySelector<HTMLElement>('[aria-current]');
    if (nav.current && tab) nav.current.scrollLeft = tab.offsetLeft - (nav.current.clientWidth - tab.offsetWidth) / 2;
  }, [value]);
  return (
    <nav className="tabs" aria-label={label} ref={nav}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-current={v === value ? 'page' : undefined} onClick={() => onChange(v)}>{text}</button>
      ))}
    </nav>
  );
}

export function Today({ facts }: { facts: [string, React.ReactNode][] }) {
  return (
    <div className="today">
      <p className="date">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <dl className="facts">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </div>
  );
}
