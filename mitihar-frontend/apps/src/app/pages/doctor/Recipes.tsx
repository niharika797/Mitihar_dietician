import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { TriangleAlert } from 'lucide-react';
import { ALLERGENS, AssignRecipeResult, doctorApi, FoodItemSummary } from '../../../lib/doctorApi';
import { apiError } from '../../../lib/apiError';
import { qk } from '../../../lib/queryKeys';
import { PageHead } from '../../components/layout/PageHead';
import { RecipeForm } from '../../components/recipes/RecipeForm';
import { DietMark, Empty, Field, Loading, Pager, Pick, Problem, SearchInput, Segmented } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { cap, CONDITIONS, conflictLabel, kcal, listWords, plural, slotLabel, todayIso } from '../../lib/labels';

// The server's tag names, in plain words
const AVOID = Object.fromEntries(Object.entries(CONDITIONS).map(([k, v]) => [`avoid_${k}`, v]));
const PREFER: Record<string, string> = {
  diabetes_friendly: 'Diabetes', heart_friendly: 'Heart', cholesterol_friendly: 'Cholesterol', pcos_friendly: 'PCOS',
  thyroid_support: 'Thyroid', liver_friendly: 'Liver', gut_friendly: 'Gut', gluten_free: 'Gluten-free diet',
  calcium_rich: 'Calcium', iron_rich: 'Iron',
};
const tagWords = (tags: string[], names: Record<string, string>) => listWords(tags.map(t => names[t] ?? t.replace(/_/g, ' ')));

const PAGE_SIZE = 20;
const DIETS = [['all', 'All'], ['Vegetarian', 'Vegetarian'], ['Eggetarian', 'Eggetarian'], ['Non-Vegetarian', 'Non-vegetarian']] as const;
const MEALS = [['all', 'Any meal'], ['Breakfast', 'Breakfast'], ['Lunch', 'Lunch'], ['Dinner', 'Dinner']] as const;
const STATUS = [['all', 'All dishes'], ['yes', 'Checked'], ['no', 'Not checked yet']] as const;
const WITHOUT = [['', 'Nothing'], ...ALLERGENS.map(a => [a, cap(a)] as const)] as const;

export function Recipes() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filters, setFilters] = useState({ diet: 'all', meal: 'all', status: 'all', without: '' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<{ kind: 'assign' | 'tags'; recipe: FoodItemSummary } | 'new' | null>(null);

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);
  const set = (part: Partial<typeof filters>) => { setFilters(f => ({ ...f, ...part })); setPage(1); };

  const params = {
    ...(debounced ? { search: debounced } : {}),
    ...(filters.diet !== 'all' ? { diet_type: filters.diet } : {}),
    ...(filters.meal !== 'all' ? { meal_time: filters.meal } : {}),
    ...(filters.status !== 'all' ? { is_verified: filters.status === 'yes' } : {}),
    ...(filters.without ? { without: filters.without } : {}),
    page,
  };
  const { data: recipes = [], isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: qk.recipes(params),
    queryFn: () => doctorApi.browseRecipes(params),
    placeholderData: prev => prev,
  });

  return (
    <>
      <PageHead title="Recipes" sub="Find a dish, check what it contains, and put it in a patient's plan." tour="tour-recipes"
        action={<Button variant="lime" onClick={() => setOpen('new')}>Add recipe</Button>} />
      <div className="work"><div className="wide">
        <div className="bar">
          <SearchInput label="Find a recipe" value={search} onChange={setSearch} busy={isFetching && !isLoading} />
          <Segmented label="Diet" options={DIETS} value={filters.diet as typeof DIETS[number][0]} onChange={diet => set({ diet })} />
        </div>
        <div className="bar">
          <Pick label="Meal" options={MEALS} value={filters.meal as typeof MEALS[number][0]} onChange={meal => set({ meal })} />
          <Pick label="Show" options={STATUS} value={filters.status as typeof STATUS[number][0]} onChange={status => set({ status })} />
          <Pick label="Leave out dishes with" options={WITHOUT} value={filters.without as typeof WITHOUT[number][0]} onChange={without => set({ without })} />
        </div>

        {isLoading ? <Loading what="Loading recipes" />
          : isError ? <Problem onRetry={refetch}>Could not load recipes</Problem>
          : recipes.length === 0 && page === 1 ? <Empty title="No recipe matches">Change the search or the filters, or add your own recipe.</Empty>
          : (
            <table className="tbl fold dense">
              <caption className="sr">Recipes, values for one serving</caption>
              <thead><tr>
                <th scope="col">Recipe</th><th scope="col" className="num">Calories</th><th scope="col" className="num">Protein</th>
                <th scope="col" className="num">Carbs</th><th scope="col">Diet</th><th scope="col">Contains</th>
                <th scope="col"><span className="sr">Actions</span></th>
              </tr></thead>
              <tbody>
                {recipes.map(r => (
                  <tr key={r.id}>
                    <th scope="row">
                      <span className="name wrap">{r.recipe_name}</span>
                      <div className="muted">{slotLabel(r.slot_type)}{r.meal_time_tags.length > 0 && ` for ${listWords(r.meal_time_tags).toLowerCase().replace(/_/g, ' ')}`}</div>
                      {r.avoid_tags.length > 0 && <div className="muted">Avoid with: {tagWords(r.avoid_tags, AVOID)}</div>}
                      {r.prefer_tags.length > 0 && <div className="muted">Good for: {tagWords(r.prefer_tags, PREFER)}</div>}
                    </th>
                    <td data-l="Calories" className="num">{kcal(r.cal_per_serving)}</td>
                    <td data-l="Protein" className="num">{Math.round(r.protein_per_serving)} g</td>
                    <td data-l="Carbs" className="num">{Math.round(r.carbs_per_serving)} g</td>
                    <td data-l="Diet"><DietMark diet={r.diet_type} /></td>
                    <td data-l="Contains">{r.contains?.length ? cap(r.contains.join(', ')) : <span className="muted">{r.contains ? 'None of the common ones' : 'Nothing listed'}</span>}</td>
                    <td className="num full">
                      <div className="acts">
                        {/* The server lets a doctor change tags only on their own dish, until an admin approves it */}
                        {!r.is_verified && r.source.startsWith('doctor') && (
                          <Button size="sm" variant="ghost" aria-label={`Health tags of ${r.recipe_name}`} onClick={() => setOpen({ kind: 'tags', recipe: r })}>Health tags</Button>
                        )}
                        {r.is_verified
                          ? <Button size="sm" aria-label={`Add ${r.recipe_name} to a plan`} onClick={() => setOpen({ kind: 'assign', recipe: r })}>Add to a plan</Button>
                          : <span className="muted">Not checked yet</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        {!isLoading && !isError && <Pager page={page} pageSize={PAGE_SIZE} count={recipes.length} onPage={setPage} />}
        <p className="note">"Nothing listed" means nobody has recorded an allergen for the dish. Check the ingredients before giving it to a patient with an allergy.</p>
      </div></div>

      {open === 'new' && (
        <Modal title="New recipe" onClose={() => setOpen(null)}>
          <RecipeForm onSaved={() => setOpen(null)} onCancel={() => setOpen(null)} />
        </Modal>
      )}
      {open && open !== 'new' && open.kind === 'assign' && <AssignDialog recipe={open.recipe} onClose={() => setOpen(null)} />}
      {open && open !== 'new' && open.kind === 'tags' && <TagsDialog recipe={open.recipe} onClose={() => setOpen(null)} />}
    </>
  );
}

function AssignDialog({ recipe, onClose }: { recipe: FoodItemSummary; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<number[]>([]);
  const [mealType, setMealType] = useState('Breakfast');
  const [mealDate, setMealDate] = useState(todayIso);
  const [note, setNote] = useState('');
  const [unsafe, setUnsafe] = useState<AssignRecipeResult['unsafe']>([]);
  const [reason, setReason] = useState('');

  const { data: patients = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['doctor', 'all-patients'],
    queryFn: doctorApi.listAllPatients,
    staleTime: 2 * 60 * 1000,
  });

  const assign = useMutation({
    mutationFn: () =>
      doctorApi.assignRecipe(recipe.id, {
        patient_ids: unsafe.length ? unsafe.map(u => u.patient_id) : selected,
        meal_type: mealType,
        meal_date: mealDate,
        note: note || undefined,
        override_reason: unsafe.length ? reason.trim() : undefined,
      }),
    onSuccess: data => {
      queryClient.invalidateQueries({ queryKey: ['doctor', 'patient'] });
      if (data.updated_count) toast.success(`Added to the plan of ${plural(data.updated_count, 'patient')}`);
      if (data.failed_patient_ids.length) {
        toast.error(`Not added for ${plural(data.failed_patient_ids.length, 'patient')}: no ${mealType.toLowerCase()} planned on that day`);
      }
      if (data.unsafe.length) setUnsafe(data.unsafe);
      else onClose();
    },
    onError: err => toast.error(apiError(err, 'The recipe was not added. Please try again.')),
  });

  if (unsafe.length > 0) {
    return (
      <Modal alert title={`Not safe for ${unsafe.length === 1 ? unsafe[0].name : plural(unsafe.length, 'patient')}`}
        description={`${recipe.recipe_name} was not added for them.`} onClose={onClose}
        footer={<>
          <Button variant="outline" onClick={onClose}>Leave them out</Button>
          <Button variant="destructive" busy={assign.isPending} disabled={reason.trim().length < 3} onClick={() => assign.mutate()}>Add anyway</Button>
        </>}>
        {unsafe.map(u => (
          <div className="warn" key={u.patient_id}><TriangleAlert aria-hidden /><div><b>{u.name}</b>{u.conflicts.map(conflictLabel).join('. ')}</div></div>
        ))}
        <Field id="assign-reason" label="Your reason to add it anyway" hint="It is kept with the plan.">
          <input id="assign-reason" className="inp" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} />
        </Field>
      </Modal>
    );
  }

  return (
    <Modal title={`Add ${recipe.recipe_name} to a plan`} onClose={onClose}
      footer={<>
        <span className="muted" style={{ marginRight: 'auto' }}>{selected.length ? `${plural(selected.length, 'patient')} chosen` : 'Choose a patient'}</span>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={assign.isPending} disabled={!mealDate || selected.length === 0} onClick={() => assign.mutate()}>Add to plan</Button>
      </>}>
      <div className="form">
        <div className="two">
          <Field id="assign-meal-type" label="Meal">
            <select id="assign-meal-type" className="inp" value={mealType} onChange={e => setMealType(e.target.value)}>
              {['Breakfast', 'Lunch', 'Dinner'].map(t => <option key={t}>{t}</option>)}
            </select>
          </Field>
          <Field id="assign-date" label="Day">
            <input id="assign-date" className="inp" type="date" value={mealDate} onChange={e => setMealDate(e.target.value)} />
          </Field>
        </div>
        <Field id="assign-note" label="Note for the patient (optional)">
          <input id="assign-note" className="inp" value={note} onChange={e => setNote(e.target.value)} placeholder="For example: take with warm water" />
        </Field>
        <fieldset>
          <legend className="strong">Patients</legend>
          {isLoading ? <Loading what="Loading patients" />
            : isError ? <Problem onRetry={refetch}>Could not load patients</Problem>
            : patients.length === 0 ? <p className="muted">You have no patients yet.</p>
            : (
              <div className="pick-list">
                {patients.map(p => (
                  <label key={p.id}>
                    <input type="checkbox" checked={selected.includes(p.id)}
                      onChange={() => setSelected(prev => (prev.includes(p.id) ? prev.filter(x => x !== p.id) : [...prev, p.id]))} />
                    <span>{p.name}</span>
                    <span className="muted">{p.food_allergies.length ? `Allergic to ${listWords(p.food_allergies)}` : ''}</span>
                  </label>
                ))}
              </div>
            )}
        </fieldset>
      </div>
    </Modal>
  );
}

function TagsDialog({ recipe, onClose }: { recipe: FoodItemSummary; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [avoid, setAvoid] = useState(recipe.avoid_tags);
  const [prefer, setPrefer] = useState(recipe.prefer_tags);
  const save = useMutation({
    mutationFn: () => doctorApi.patchRecipeTags(recipe.id, { avoid_tags: avoid, prefer_tags: prefer }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['doctor', 'recipes'] });
      toast.success('Health tags saved');
      onClose();
    },
    onError: err => toast.error(apiError(err, 'The tags were not saved. Please try again.')),
  });
  const group = (legend: string, names: Record<string, string>, value: string[], onChange: (v: string[]) => void) => (
    <fieldset>
      <legend className="strong">{legend}</legend>
      <div className="checks">
        {Object.entries(names).map(([tag, text]) => (
          <label key={tag}>
            <input type="checkbox" checked={value.includes(tag)}
              onChange={e => onChange(e.target.checked ? [...value, tag] : value.filter(t => t !== tag))} />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <Modal title={`Health tags of ${recipe.recipe_name}`} description="New plans use these to choose or skip the dish." onClose={onClose}
      footer={<>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>Save tags</Button>
      </>}>
      <div className="form">
        {group('Avoid with', AVOID, avoid, setAvoid)}
        {group('Good for', PREFER, prefer, setPrefer)}
      </div>
    </Modal>
  );
}
