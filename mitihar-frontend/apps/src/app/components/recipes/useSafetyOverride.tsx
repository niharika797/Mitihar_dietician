import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '../ui/Button';

export interface UnsafeDish {
  recipe_name: string;
  conflicts: string[];
}

/** Rejected with this when the doctor closes the warning: nothing was changed, so show no error. */
export const OVERRIDE_CANCELLED = 'override-cancelled';

/**
 * Runs a plan edit. If the server refuses because a dish conflicts with the patient's allergies,
 * diet or conditions, asks the doctor for a reason and tries once more with it.
 * Render `overrideDialog` somewhere in the component.
 */
export function useSafetyOverride() {
  const [dishes, setDishes] = useState<UnsafeDish[] | null>(null);
  const [reason, setReason] = useState('');
  const answer = useRef<(reason: string | null) => void>(() => {});

  const runWithOverride = useCallback(async <T,>(edit: (reason?: string) => Promise<T>): Promise<T> => {
    try {
      return await edit();
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      if (err?.response?.status !== 409 || detail?.error !== 'unsafe_dish') throw err;
      const given = await new Promise<string | null>(resolve => {
        answer.current = resolve;
        setReason('');
        setDishes(detail.dishes);
      });
      setDishes(null);
      if (given === null) throw OVERRIDE_CANCELLED;
      return edit(given);
    }
  }, []);

  const overrideDialog = dishes && (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40"
      onKeyDown={e => e.key === 'Escape' && answer.current(null)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="override-title"
        className="bg-card rounded-xl shadow-[var(--shadow-modal)] w-full max-w-md max-h-[85vh] overflow-y-auto p-5">
        <div className="flex items-center gap-2 mb-2">
          <AlertTriangle size={18} className="text-destructive shrink-0" />
          <h3 id="override-title" className="text-base font-semibold text-foreground">Not safe for this patient</h3>
        </div>
        <ul className="mb-4 space-y-2">
          {dishes.map((d, i) => (
            <li key={i} className="text-sm text-foreground">
              <span className="font-medium">{d.recipe_name}</span>
              <span className="block text-xs text-destructive">{d.conflicts.join(' · ')}</span>
            </li>
          ))}
        </ul>
        <label htmlFor="override-reason" className="block text-xs font-medium text-secondary-foreground mb-1">
          Reason to use it anyway (kept with the plan)
        </label>
        <textarea id="override-reason" autoFocus rows={2} maxLength={300} value={reason}
          onChange={e => setReason(e.target.value)}
          className="w-full px-3 py-2 rounded-md border border-border bg-input-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
        <div className="flex justify-end gap-2 mt-4">
          <Button variant="outline" onClick={() => answer.current(null)}>Choose something else</Button>
          <Button variant="destructive" disabled={reason.trim().length < 3} onClick={() => answer.current(reason.trim())}>
            Use anyway
          </Button>
        </div>
      </div>
    </div>
  );

  return { runWithOverride, overrideDialog };
}
