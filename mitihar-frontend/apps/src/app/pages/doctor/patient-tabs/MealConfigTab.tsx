import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { DishPreference, doctorApi } from '../../../../lib/doctorApi';
import { apiError } from '../../../../lib/apiError';
import { qk } from '../../../../lib/queryKeys';
import { Field, Loading, Problem, SearchInput } from '../../../components/ui/bits';
import { Button } from '../../../components/ui/Button';
import { firstName, kcal, slotLabel } from '../../../lib/labels';

const MEALS = ['Breakfast', 'Lunch', 'Dinner'] as const;
type Split = Record<typeof MEALS[number], number>;
const PLANNED = 85;   // the server's rule: the other 15% stays free

export function MealConfigTab({ patientId, patientName }: { patientId: number; patientName: string }) {
  const queryClient = useQueryClient();
  const first = firstName(patientName);
  const [split, setSplit] = useState<Split>({ Breakfast: 25, Lunch: 35, Dinner: 25 });

  const { data: config, isLoading, isError, refetch } = useQuery({
    queryKey: qk.patientMealConfig(patientId),
    queryFn: () => doctorApi.getMealConfig(patientId),
  });
  const saved = config?.meal_split;
  useEffect(() => {
    if (saved) setSplit({ Breakfast: saved.Breakfast, Lunch: saved.Lunch, Dinner: saved.Dinner });
  }, [saved?.Breakfast, saved?.Lunch, saved?.Dinner]);

  const save = useMutation({
    mutationFn: (next: Split | null) => doctorApi.patchMealConfig(patientId, { meal_split: next, regenerate_plan: true }),
    onSuccess: result => {
      // Covers the settings and the plan: their keys start with the patient's
      queryClient.invalidateQueries({ queryKey: qk.patient(patientId) });
      queryClient.invalidateQueries({ queryKey: qk.pendingApprovals() });
      queryClient.invalidateQueries({ queryKey: ['doctor', 'patients'] });
      if (result.plan_regenerated) toast.success('Saved, and a new plan is ready');
      else toast.error(`Saved, but no new plan was made${result.error ? `: ${result.error}` : ''}`);
    },
    onError: err => toast.error(apiError(err, 'The settings were not saved. Please try again.')),
  });

  if (isLoading) return <Loading what="Loading meal settings" />;
  if (isError || !config) return <Problem onRetry={refetch}>Could not load the meal settings</Problem>;

  const total = split.Breakfast + split.Lunch + split.Dinner;
  const refresh = () => queryClient.invalidateQueries({ queryKey: qk.patientMealConfig(patientId) });

  return (
    <div className="stack">
      <section className="narrow">
        <h2>Calories for each meal</h2>
        <p className="muted">Share the day between the three meals. They must add up to {PLANNED}%. The other 15% is left for drinks and extras.</p>
        <form className="form" style={{ marginTop: 14 }} onSubmit={e => { e.preventDefault(); save.mutate(split); }}>
          <div className="three">
            {MEALS.map(m => (
              <Field key={m} id={`split-${m}`} label={`${m} (%)`}>
                <input id={`split-${m}`} className="inp" type="number" min={1} max={83} value={split[m]} aria-invalid={total !== PLANNED}
                  onChange={e => setSplit(s => ({ ...s, [m]: Math.max(1, Math.min(83, Math.round(Number(e.target.value)) || 1)) }))} />
              </Field>
            ))}
          </div>
          <p role="status" className={total === PLANNED ? 'muted' : 'err'}>
            {total === PLANNED ? `Total ${total}%` : `Total ${total}%. ${total > PLANNED ? 'Take away' : 'Add'} ${Math.abs(total - PLANNED)}% to reach ${PLANNED}%.`}
          </p>
          <div className="inline">
            <Button type="submit" variant="primary" busy={save.isPending} disabled={total !== PLANNED}>Save and make a new plan</Button>
            <Button variant="outline" disabled={save.isPending} onClick={() => save.mutate(null)}>Use the usual split</Button>
          </div>
          <p className="hint">The new plan replaces the one {first} has now, and waits for your approval.</p>
        </form>
      </section>
      <div className="split" style={{ paddingTop: 0 }}>
        <DishList patientId={patientId} type="pin" title="Dishes to prefer" about="New plans choose these first."
          dishes={config.pinned_dishes} onChanged={refresh} />
        <DishList patientId={patientId} type="block" title="Dishes to leave out" about="New plans never use these."
          dishes={config.blocked_dishes} onChanged={refresh} />
      </div>
    </div>
  );
}

function DishList({ patientId, type, title, about, dishes, onChanged }: {
  patientId: number; type: 'pin' | 'block'; title: string; about: string; dishes: DishPreference[]; onChanged: () => void;
}) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const searching = debounced.length > 1;

  const { data: results = [], isFetching, isError } = useQuery({
    queryKey: qk.recipes({ search: debounced }),
    queryFn: () => doctorApi.browseRecipes({ search: debounced }),
    enabled: searching,
  });
  const add = useMutation({
    mutationFn: (id: number) => (type === 'pin' ? doctorApi.pinDish(patientId, id) : doctorApi.blockDish(patientId, id)),
    onSuccess: () => { onChanged(); setSearch(''); setDebounced(''); toast.success('Dish added'); },
    onError: () => toast.error('The dish was not added. Please try again.'),
  });
  const remove = useMutation({
    mutationFn: (id: number) => (type === 'pin' ? doctorApi.unpinDish(patientId, id) : doctorApi.unblockDish(patientId, id)),
    onSuccess: () => { onChanged(); toast.success('Dish removed'); },
    onError: () => toast.error('The dish was not removed. Please try again.'),
  });

  const row = (id: number, name: string, slot: string, cal: number, button: React.ReactNode) => (
    <li className="row" key={id}><div><b>{name}</b><div className="muted">{slotLabel(slot)}, {kcal(cal)} kcal</div></div>{button}</li>
  );
  const shown = results.filter(r => !dishes.some(d => d.food_id === r.id)).slice(0, 10);

  return (
    <section>
      <h2>{title}</h2>
      <p className="muted">{about}</p>
      <div className="bar"><SearchInput label={type === 'pin' ? 'Find a dish to prefer' : 'Find a dish to leave out'} value={search} onChange={setSearch} busy={isFetching} /></div>
      {searching ? (
        isError ? <p className="err">Could not search. Please try again.</p>
          : shown.length === 0 ? (isFetching ? null : <p className="muted">No other dish matches.</p>)
          : <ul className="lines">{shown.map(r => row(r.id, r.recipe_name, r.slot_type, r.cal_per_serving,
              <Button size="sm" disabled={add.isPending} aria-label={`Add ${r.recipe_name}`} onClick={() => add.mutate(r.id)}>Add</Button>))}</ul>
      ) : dishes.length === 0 ? <p className="muted">None yet.</p>
        : <ul className="lines">{dishes.map(d => row(d.food_id, d.recipe_name, d.slot_type, d.calories_per_serving,
            <Button size="sm" variant="danger" disabled={remove.isPending} aria-label={`Remove ${d.recipe_name}`} onClick={() => remove.mutate(d.food_id)}>Remove</Button>))}</ul>}
    </section>
  );
}
