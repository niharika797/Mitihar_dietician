import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeftRight, TriangleAlert } from 'lucide-react';
import { ComboEntry, DishInCombo, doctorApi, FoodItemSummary, PatientSummary, WeeklyPlanResponse } from '../../../../lib/doctorApi';
import { apiError } from '../../../../lib/apiError';
import { qk } from '../../../../lib/queryKeys';
import { RecipeForm } from '../../../components/recipes/RecipeForm';
import { OVERRIDE_CANCELLED, useSafetyOverride } from '../../../components/recipes/useSafetyOverride';
import { Empty, Field, Flag, Loading, Problem, SearchInput, Segmented } from '../../../components/ui/bits';
import { Bowl } from '../../../components/ui/Bowl';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { conflictLabel, dateLabel, firstName, kcal, listWords, slotLabel, todayIso } from '../../../lib/labels';

// The server sends the meals in alphabetical order
const MEALS = [['Breakfast', 'var(--m-b)'], ['Lunch', 'var(--m-l)'], ['Dinner', 'var(--m-d)']] as const;
const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
/** The planner fills 85% of the day. The other 15% is left for drinks and small extras. */
const PLANNED_SHARE = 0.85;

const names = (dishes: DishInCombo[]) => dishes.map(d => d.recipe_name);
const warnings = (combo: ComboEntry) => [...new Set(combo.dishes.flatMap(d => d.safety_override?.conflicts ?? []))];
const reasonsGiven = (combo: ComboEntry) => combo.dishes.map(d => d.safety_override?.reason).filter(Boolean);

interface PlanTabProps {
  patient: PatientSummary;
  plan: WeeklyPlanResponse | undefined;
  error: unknown;
  isLoading: boolean;
  onRetry: () => void;
}

export function PlanTab({ patient, plan, error, isLoading, onRetry }: PlanTabProps) {
  const queryClient = useQueryClient();
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const [meal, setMeal] = useState<string>('Breakfast');
  const [editing, setEditing] = useState<number | null>(null);   // combo id

  const swap = useMutation({
    mutationFn: (comboId: number) => doctorApi.swapCombo(patient.id, comboId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.weeklyPlan(patient.id) });
      toast.success('Swapped for another choice');
    },
    onError: (err: any) => toast.error(err?.response?.status === 409
      ? 'There is no other safe dish for this meal. Change its dishes yourself instead.'
      : 'The choice was not swapped. Please try again.'),
  });

  const first = firstName(patient.name);
  if (isLoading) return <Loading what="Loading the plan" />;
  if (!plan && error && (error as any)?.response?.status !== 404) return <Problem onRetry={onRetry}>Could not load the plan</Problem>;
  if (!plan) return <Empty title="No plan yet">{first} has no meal plan. Save the meal settings to make one.</Empty>;
  const dates = Object.keys(plan.plan).sort();
  if (dates.length === 0) return <Empty title="This plan has no meals">Save the meal settings to make a new plan.</Empty>;

  const today = todayIso();
  const day = chosenDay && dates.includes(chosenDay) ? chosenDay : dates.includes(today) ? today : dates[0];
  const combosOf = (date: string, m: string) => plan.plan[date]?.[m] ?? [];
  const dayKcal = (date: string) => MEALS.map(([m]) => combosOf(date, m)[0]?.total_calories ?? 0);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

  const target = patient.daily_calorie_target ? patient.daily_calorie_target * PLANNED_SHARE : null;
  const total = sum(dayKcal(day));
  const gap = target === null ? 0 : Math.round(target) - Math.round(total);
  const choices = combosOf(day, meal);
  const most = Math.max(...dates.flatMap(d => MEALS.map(([m]) => combosOf(d, m).length)));
  const edited = editing === null ? undefined : dates.flatMap(d => MEALS.flatMap(([m]) => combosOf(d, m).map(c => ({ c, m })))).find(x => x.c.combo_id === editing);

  return (
    <>
      {!!plan.unmatched_allergies?.length && (
        <div className="warn" role="alert" style={{ marginTop: 22, marginBottom: 0 }}>
          <TriangleAlert aria-hidden />
          <div>
            <b>Not checked for {listWords(plan.unmatched_allergies)}</b>
            No dish or ingredient uses this name. It may be another word for a food, so check this plan yourself before you approve it.
          </div>
        </div>
      )}

      <div className="strip" role="group" aria-label="Day">
        {dates.map(d => (
          <button key={d} type="button" aria-pressed={d === day} aria-label={dateLabel(d, { weekday: 'long', day: 'numeric', month: 'long' })}
            onClick={() => setChosenDay(d)}>
            {dateLabel(d, { weekday: 'short' })}<b>{dateLabel(d, { day: 'numeric' })}</b>
          </button>
        ))}
      </div>

      <div className="planner">
        <div>
          <table className="tbl week">
            <caption className="sr">Meals from {dateLabel(dates[0])} to {dateLabel(dates[dates.length - 1])}. Each cell shows the first choice.</caption>
            <thead><tr>
              <th scope="col">Day</th>
              {MEALS.map(([m, c]) => <th key={m} scope="col"><span className="sw" style={{ '--c': c } as React.CSSProperties} />{m}</th>)}
              <th scope="col" className="num">Day kcal</th>
            </tr></thead>
            <tbody>
              {dates.map(d => (
                <tr key={d} className={d === day ? 'sel' : undefined}>
                  <th scope="row">{dateLabel(d, { weekday: 'short' })}<span>{dateLabel(d, { day: 'numeric', month: 'short' })}</span></th>
                  {MEALS.map(([m, c]) => {
                    const combos = combosOf(d, m);
                    const [main, ...sides] = names(combos[0]?.dishes ?? []);
                    const unsafe = combos.filter(x => warnings(x).length > 0).length;
                    return (
                      <td key={m}>
                        {combos.length === 0 ? <span className="muted">No {m.toLowerCase()} planned</span> : (
                          <button type="button" className="cell" style={{ '--c': c } as React.CSSProperties} aria-pressed={d === day && m === meal}
                            onClick={() => { setChosenDay(d); setMeal(m); }}>
                            <span className="mn">{m}</span>
                            <b>{main}</b>
                            <em>{kcal(combos[0].total_calories)}</em>
                            <small>{sides.join(', ')}</small>
                            {unsafe > 0 && <Flag red>{unsafe === 1 ? 'One choice breaks a rule' : `${unsafe} choices break a rule`}</Flag>}
                          </button>
                        )}
                      </td>
                    );
                  })}
                  <td className="num"><b className="strong">{kcal(sum(dayKcal(d)))}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            Showing the first of {most} choices for each meal.
            {target !== null && ` The three meals should reach ${kcal(target)} kcal a day. That is 85% of the ${kcal(patient.daily_calorie_target!)} kcal ${first} needs, and the rest is left for drinks and extras.`}
          </p>
        </div>

        <aside className="detail" aria-label="Chosen meal">
          <h2>{dateLabel(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          <div className="bowl">
            <Bowl kcal={dayKcal(day)} target={target ?? total} />
            <div>
              <strong>{kcal(total)}</strong>
              <span className="muted">{target === null ? 'kcal' : `of ${kcal(target)} kcal`}</span>
              {target !== null && gap !== 0 && <span className="over">{kcal(Math.abs(gap))} {gap < 0 ? 'over' : 'under'}</span>}
            </div>
          </div>
          <h2><span className="sw" style={{ '--c': MEALS.find(([m]) => m === meal)![1] } as React.CSSProperties} />{meal}</h2>
          {choices.length === 0 ? <p className="muted">Nothing is planned for this meal.</p> : (
            <>
              <p className="muted">{choices.length === 1 ? `${first} has one choice` : `${first} picks one of these ${COUNT[choices.length] ?? choices.length}`}</p>
              <ul className="opts">
                {choices.map(c => {
                  const [main, ...sides] = names(c.dishes);
                  const bad = warnings(c);
                  return (
                    <li className="row" key={c.combo_id}>
                      <div><span className="strong">{main ?? 'Empty choice'}</span>{sides.length > 0 && <div className="muted">with {listWords(sides)}</div>}</div>
                      <span>{kcal(c.total_calories)}</span>
                      <Button busy={swap.isPending && swap.variables === c.combo_id} onClick={() => swap.mutate(c.combo_id)}
                        aria-label={`Swap ${main} for another choice`}><ArrowLeftRight aria-hidden />Swap</Button>
                      {bad.length > 0 && <Flag red>{bad.map(conflictLabel).join('. ')}</Flag>}
                      {reasonsGiven(c).length > 0 && <p>Your reason: {reasonsGiven(c).join('. ')}</p>}
                      <button type="button" className="edit" onClick={() => setEditing(c.combo_id)} aria-label={`Change the dishes of ${main}`}>Change dishes</button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </aside>
      </div>

      <PlanNote patientId={patient.id} first={first} />

      {edited && (
        <DishesDialog patientId={patient.id} dietType={patient.diet_type ?? 'Vegetarian'} combo={edited.c} meal={edited.m} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

/** One choice of a meal: swap, remove or add single dishes. */
function DishesDialog({ patientId, dietType, combo, meal, onClose }: {
  patientId: number; dietType: string; combo: ComboEntry; meal: string; onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { runWithOverride, overrideDialog } = useSafetyOverride();
  const [picking, setPicking] = useState<{ action: 'swap' | 'add'; index: number } | null>(null);
  const [from, setFrom] = useState<'library' | 'new'>('library');

  const edit = useMutation({
    mutationFn: ({ index, ...body }: { index: number; action: 'swap' | 'add' | 'remove'; food_item_id?: number }) =>
      runWithOverride(override_reason => doctorApi.patchWeeklyDish(patientId, combo.combo_id, index, { ...body, override_reason })),
    onSuccess: (_, { action }) => {
      queryClient.invalidateQueries({ queryKey: qk.weeklyPlan(patientId) });
      setPicking(null);
      toast.success({ swap: 'Dish swapped', add: 'Dish added', remove: 'Dish removed' }[action]);
    },
    onError: err => { if (err as unknown !== OVERRIDE_CANCELLED) toast.error(apiError(err, 'The dish was not changed. Please try again.')); },
  });
  const choose = (food: Pick<FoodItemSummary, 'id'>) => { if (picking) edit.mutate({ ...picking, food_item_id: food.id }); };

  const title = !picking ? `${meal} dishes`
    : picking.action === 'add' ? `Add a dish to ${meal.toLowerCase()}`
    : `Swap ${combo.dishes[picking.index]?.recipe_name ?? 'this dish'}`;

  return (
    <>
      <Modal title={title} onClose={picking ? () => setPicking(null) : onClose}
        description={picking ? undefined : 'Changes are saved at once.'}
        footer={picking
          ? <Button variant="outline" onClick={() => setPicking(null)}>Back</Button>
          : <>
              <Button onClick={() => { setFrom('library'); setPicking({ action: 'add', index: 0 }); }}>Add dish</Button>
              <Button variant="primary" onClick={onClose}>Done</Button>
            </>}>
        {!picking ? (
          <ul className="lines">
            {combo.dishes.map((d, i) => (
              <li className="row" key={i}>
                <div>
                  <b>{d.recipe_name}</b>
                  <div className="muted">{slotLabel(d.slot_type)}, {kcal(d.scaled_calories ?? d.calories)} kcal</div>
                  {d.safety_override && <Flag red>{d.safety_override.conflicts.map(conflictLabel).join('. ')}</Flag>}
                </div>
                <div className="acts">
                  <Button size="sm" disabled={edit.isPending} aria-label={`Swap ${d.recipe_name}`} onClick={() => setPicking({ action: 'swap', index: i })}>Swap</Button>
                  {combo.dishes.length > 1 && (
                    <Button size="sm" variant="danger" disabled={edit.isPending} aria-label={`Remove ${d.recipe_name}`}
                      onClick={() => edit.mutate({ action: 'remove', index: i })}>Remove</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <>
            {picking.action === 'add' && (
              <Segmented label="Where the dish comes from" options={[['library', 'From the recipes'], ['new', 'New dish']]} value={from} onChange={setFrom} />
            )}
            {picking.action === 'add' && from === 'new'
              ? <div style={{ marginTop: 18 }}>
                  <RecipeForm mealTime={meal} dietType={dietType} submitLabel="Save and add to plan"
                    onSaved={async food => { await edit.mutateAsync({ ...picking, food_item_id: food.id }).catch(() => {}); }} onCancel={() => setPicking(null)} />
                </div>
              : <DishSearch action={picking.action === 'swap' ? 'Use this' : 'Add'} busy={edit.isPending} onChoose={choose} />}
          </>
        )}
      </Modal>
      {overrideDialog}
    </>
  );
}

function DishSearch({ action, busy, onChoose }: { action: string; busy: boolean; onChoose: (food: FoodItemSummary) => void }) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  const ready = debounced.length >= 2;
  const { data = [], isFetching, isError, refetch } = useQuery({
    queryKey: qk.recipes({ search: debounced }),
    queryFn: () => doctorApi.browseRecipes({ search: debounced }),
    enabled: ready,
  });
  return (
    <>
      <div className="bar"><SearchInput label="Find a recipe" value={query} onChange={setQuery} busy={isFetching} autoFocus /></div>
      {!ready ? <p className="muted">Type at least 2 letters.</p>
        : isError ? <Problem onRetry={refetch}>Could not search</Problem>
        : data.length === 0 ? (isFetching ? null : <p className="muted">No recipe matches.</p>)
        : (
          <ul className="lines">
            {data.map(r => (
              <li className="row" key={r.id}>
                <div><b>{r.recipe_name}</b><div className="muted">{kcal(r.cal_per_serving)} kcal{r.is_verified ? '' : ', not checked yet'}</div></div>
                <Button size="sm" disabled={busy} onClick={() => onChoose(r)} aria-label={`${action === 'Add' ? 'Add' : 'Use'} ${r.recipe_name}`}>{action}</Button>
              </li>
            ))}
          </ul>
        )}
    </>
  );
}

function PlanNote({ patientId, first }: { patientId: number; first: string }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);   // null = not editing
  const { data: plan } = useQuery({ queryKey: qk.patientPlan(patientId), queryFn: () => doctorApi.getPatientPlan(patientId) });
  const save = useMutation({
    mutationFn: (notes: string) => doctorApi.overridePlan(patientId, { doctor_notes: notes }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.patientPlan(patientId) });
      setDraft(null);
      toast.success('Note saved');
    },
    onError: () => toast.error('The note was not saved. Please try again.'),
  });
  if (!plan) return null;
  return (
    <section className="narrow" style={{ marginTop: 36 }}>
      <h2>Your note on this plan</h2>
      {draft === null ? (
        <div className="form" style={{ marginTop: 6 }}>
          {plan.doctor_notes ? <p className="said">{plan.doctor_notes}</p> : <p className="muted">{first} sees this note with the plan. You have not written one.</p>}
          <div><Button onClick={() => setDraft(plan.doctor_notes ?? '')}>{plan.doctor_notes ? 'Edit note' : 'Write a note'}</Button></div>
        </div>
      ) : (
        <div className="form" style={{ marginTop: 10 }}>
          <Field id="plan-note" label="Note" hint={`${first} sees this with the plan.`}>
            <textarea id="plan-note" className="inp" rows={3} autoFocus value={draft} onChange={e => setDraft(e.target.value)} />
          </Field>
          <div className="inline">
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(draft)}>Save note</Button>
            <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </section>
  );
}
