import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Plus, X } from 'lucide-react';
import { ALLERGENS, Allergen, doctorApi, FoodItemSummary, SimilarDish } from '../../../lib/doctorApi';
import { apiError } from '../../../lib/apiError';
import { cap, kcal, listWords, SLOTS } from '../../lib/labels';
import { Field } from '../ui/bits';
import { Button } from '../ui/Button';

const MACROS = [
  ['calories', 'Calories (kcal)', 5000], ['protein', 'Protein (g)', 500], ['carbs', 'Carbs (g)', 500],
  ['fat', 'Fat (g)', 500], ['fiber', 'Fibre (g)', 200], ['weight', 'Serving (g)', 10000],
] as const;
type Macro = typeof MACROS[number][0];

const NO_MACROS: Record<Macro, string> = { calories: '', protein: '', carbs: '', fat: '', fiber: '', weight: '' };
const num = (v: string) => Number(v) || 0;

interface RecipeFormProps {
  mealTime?: string;
  dietType?: string;
  submitLabel?: string;
  onSaved: (recipe: FoodItemSummary) => void | Promise<void>;
  onCancel: () => void;
}

/**
 * The one form for a doctor's own dish. Typing the name is enough to start: similar dishes can be copied
 * whole, and likely allergens are ticked. Ingredients are optional; what the dish contains is not.
 */
export function RecipeForm({ mealTime = 'Breakfast', dietType = 'Vegetarian', submitLabel = 'Save recipe', onSaved, onCancel }: RecipeFormProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [slot, setSlot] = useState('main_dish');
  const [diet, setDiet] = useState(dietType);
  const [meal, setMeal] = useState(mealTime);
  const [macros, setMacros] = useState(NO_MACROS);
  const [ingredients, setIngredients] = useState<{ name: string; amount_g: string }[]>([]);
  const [contains, setContains] = useState<Allergen[] | null>(null);   // null = not answered
  const [touched, setTouched] = useState(false);
  const [suggested, setSuggested] = useState<Allergen[]>([]);
  const [similar, setSimilar] = useState<SimilarDish[]>([]);
  const [share, setShare] = useState(false);

  const ingredientNames = ingredients.map(i => i.name.trim()).filter(Boolean).join('|');
  useEffect(() => {
    if (name.trim().length < 3) { setSimilar([]); setSuggested([]); return; }
    let stale = false;
    const timer = setTimeout(() => {
      doctorApi.checkRecipe(name.trim(), ingredientNames ? ingredientNames.split('|') : [])
        .then(r => { if (!stale) { setSuggested(r.contains); setSimilar(r.similar); } })
        .catch(() => {});   // only a helper: the form works without it
    }, 400);
    return () => { stale = true; clearTimeout(timer); };
  }, [name, ingredientNames]);

  // Until the doctor touches the list, it follows the suggestion. No suggestion is not an answer.
  useEffect(() => { if (!touched) setContains(suggested.length ? suggested : null); }, [suggested, touched]);
  const missed = touched ? suggested.filter(a => !contains?.includes(a)) : [];

  const answer = (next: Allergen[]) => { setTouched(true); setContains(next); };

  const copy = (d: SimilarDish) => {
    setSlot(d.slot_type); setDiet(d.diet_type);
    setMacros({
      calories: String(d.cal_per_serving), protein: String(d.protein_per_serving), carbs: String(d.carbs_per_serving),
      fat: String(d.fat_per_serving), fiber: String(d.fiber_per_serving),
      weight: String(d.serving_weight_g ?? (Math.round(d.ingredients.reduce((s, i) => s + i.amount_g, 0)) || '')),
    });
    setIngredients(d.ingredients.map(i => ({ name: i.name, amount_g: String(i.amount_g) })));
    answer(d.contains);
  };

  const estimate = useMutation({
    mutationFn: () => doctorApi.estimateNutrition(name.trim()),
    onSuccess: r => {
      setMacros(m => ({ ...m, calories: String(r.calories), protein: String(r.protein), carbs: String(r.carbs), fat: String(r.fat) }));
      toast.success(`Estimate for ${r.serving_description || 'one serving'}. Please check it.`);
    },
    onError: err => toast.error(apiError(err, 'No estimate available. Please fill in the values.')),
  });

  const save = useMutation({
    mutationFn: () => doctorApi.addRecipe({
      recipe_name: name.trim(), slot_type: slot, diet_type: diet, meal_time_tags: [meal],
      cal_per_serving: num(macros.calories), protein_per_serving: num(macros.protein), carbs_per_serving: num(macros.carbs),
      fat_per_serving: num(macros.fat), fiber_per_serving: num(macros.fiber),
      serving_weight_g: macros.weight ? num(macros.weight) : undefined,
      contains: contains ?? [],
      ingredients: ingredients.filter(i => i.name.trim()).map(i => ({ name: i.name.trim(), amount_g: num(i.amount_g) })),
      submit_to_global: share,
    }),
    onSuccess: async recipe => {
      queryClient.invalidateQueries({ queryKey: ['doctor', 'recipes'] });
      toast.success(share ? 'Saved to your library and sent to the admin for approval' : 'Saved to your library');
      await onSaved(recipe);
    },
    onError: err => toast.error(apiError(err, 'Could not save the recipe')),
  });

  return (
    <form className="form" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
      <div>
        <Field id="rf-name" label="Dish name">
          <input id="rf-name" className="inp" required minLength={2} maxLength={200} autoFocus value={name}
            onChange={e => setName(e.target.value)} placeholder="For example: Moong Dal Cheela" />
        </Field>
        {similar.length > 0 && (
          <>
            <p className="hint">Similar dishes. Copy one, then change what is different.</p>
            <div className="tight">
              {similar.map(d => (
                <Button key={d.id} size="sm" onClick={() => copy(d)}>
                  <Copy aria-hidden />{d.recipe_name}, {kcal(d.cal_per_serving)} kcal
                </Button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="three">
        <Field id="rf-slot" label="Type">
          <select id="rf-slot" className="inp" value={slot} onChange={e => setSlot(e.target.value)}>
            {SLOTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </Field>
        <Field id="rf-diet" label="Diet">
          <select id="rf-diet" className="inp" value={diet} onChange={e => setDiet(e.target.value)}>
            <option>Vegetarian</option><option>Eggetarian</option><option value="Non-Vegetarian">Non-vegetarian</option>
          </select>
        </Field>
        <Field id="rf-meal" label="Meal">
          <select id="rf-meal" className="inp" value={meal} onChange={e => setMeal(e.target.value)}>
            {['Breakfast', 'Lunch', 'Dinner'].map(m => <option key={m}>{m}</option>)}
          </select>
        </Field>
      </div>

      <fieldset>
        <legend className="strong">Contains</legend>
        <p className="hint">The dish stays away from patients with that allergy.</p>
        <div className="checks">
          {ALLERGENS.map(a => (
            <label key={a}>
              <input type="checkbox" checked={contains?.includes(a) ?? false}
                onChange={e => answer(e.target.checked ? [...(contains ?? []), a] : (contains ?? []).filter(x => x !== a))} />
              {cap(a)}
            </label>
          ))}
          <label>
            <input type="checkbox" checked={contains?.length === 0} onChange={() => answer([])} />
            None of these
          </label>
        </div>
        {missed.length > 0 && <p className="err">Usually contains {listWords(missed)}. Please check.</p>}
      </fieldset>

      <fieldset>
        <legend className="strong">Nutrition for one serving</legend>
        <div className="three" style={{ marginTop: 10 }}>
          {MACROS.map(([key, label, max]) => (
            <Field key={key} id={`rf-${key}`} label={label}>
              <input id={`rf-${key}`} className="inp" type="number" step="any" min={key === 'calories' || key === 'weight' ? 1 : 0} max={max}
                required={key === 'calories'} value={macros[key]}
                onChange={e => setMacros(m => ({ ...m, [key]: e.target.value }))} />
            </Field>
          ))}
        </div>
        <div className="tight">
          <Button size="sm" disabled={name.trim().length < 2} busy={estimate.isPending} onClick={() => estimate.mutate()}>Estimate from the name</Button>
        </div>
      </fieldset>

      <fieldset>
        <legend className="strong">Ingredients (optional)</legend>
        <p className="hint">Used for the patient's shopping list.</p>
        {ingredients.map((ing, i) => {
          const change = (part: Partial<typeof ing>) => setIngredients(list => list.map((x, j) => (j === i ? { ...x, ...part } : x)));
          return (
            <div key={i} className="ing">
              <input className="inp" aria-label={`Ingredient ${i + 1}`} maxLength={100} value={ing.name}
                onChange={e => change({ name: e.target.value })} placeholder="Ingredient" />
              <input className="inp" aria-label={`Grams of ingredient ${i + 1}`} type="number" step="any" min={0.1} required={!!ing.name.trim()}
                value={ing.amount_g} onChange={e => change({ amount_g: e.target.value })} placeholder="Grams" />
              <button type="button" className="icon-btn on-page" aria-label={`Remove ingredient ${i + 1}`}
                onClick={() => setIngredients(list => list.filter((_, j) => j !== i))}><X /></button>
            </div>
          );
        })}
        <div className="tight">
          <Button size="sm" onClick={() => setIngredients(list => [...list, { name: '', amount_g: '' }])}><Plus aria-hidden />Add ingredient</Button>
        </div>
      </fieldset>

      <div className="checks">
        <label>
          <input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} />
          Also send it to the admin, so every doctor can use it
        </label>
      </div>

      <div className="inline">
        <Button type="submit" variant="primary" disabled={contains === null} busy={save.isPending}>{submitLabel}</Button>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        {contains === null && name.trim().length > 2 && <p className="hint">Answer “Contains” to save.</p>}
      </div>
    </form>
  );
}
