import React, { useCallback, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { conflictLabel } from '../../lib/labels';
import { Field } from '../ui/bits';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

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
    <Modal alert title="Not safe for this patient" onClose={() => answer.current(null)}
      footer={<>
        <Button variant="outline" onClick={() => answer.current(null)}>Choose something else</Button>
        <Button variant="destructive" disabled={reason.trim().length < 3} onClick={() => answer.current(reason.trim())}>Use anyway</Button>
      </>}>
      {dishes.map((d, i) => (
        <div className="warn" key={i}><TriangleAlert aria-hidden /><div><b>{d.recipe_name}</b>{d.conflicts.map(conflictLabel).join('. ')}</div></div>
      ))}
      <Field id="override-reason" label="Your reason to use it anyway" hint="It is kept with the plan.">
        <textarea id="override-reason" className="inp" autoFocus rows={2} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} />
      </Field>
    </Modal>
  );

  return { runWithOverride, overrideDialog };
}
