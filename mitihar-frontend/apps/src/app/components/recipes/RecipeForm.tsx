import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Loader2, Plus, Sparkles, X } from 'lucide-react';
import { ALLERGENS, Allergen, doctorApi, FoodItemSummary, SimilarDish } from '../../../lib/doctorApi';
import { apiError } from '../../../lib/apiError';
import { Button } from '../ui/Button';

const SLOTS: [string, string][] = [
  ['main_dish', 'Main dish'], ['sabzi', 'Sabzi'], ['dal_protein', 'Dal / protein'], ['grain', 'Roti / rice'],
  ['one_pot', 'One-pot meal'], ['snack_item', 'Snack'], ['accompaniment', 'Side'], ['condiment', 'Chutney / pickle'],
  ['beverage', 'Drink'],
];
const MACROS = [
  ['calories', 'Calories (kcal) *', 5000], ['protein', 'Protein (g)', 500], ['carbs', 'Carbs (g)', 500],
  ['fat', 'Fat (g)', 500], ['fiber', 'Fibre (g)', 200], ['weight', 'Serving (g)', 10000],
] as const;
type Macro = typeof MACROS[number][0];

const NO_MACROS: Record<Macro, string> = { calories: '', protein: '', carbs: '', fat: '', fiber: '', weight: '' };
const inputClass = 'w-full h-9 px-3 rounded-md border border-border bg-input-background text-sm text-foreground ' +
  'placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring';
const labelClass = 'block text-xs font-medium text-secondary-foreground mb-1';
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
    <form onSubmit={e => { e.preventDefault(); save.mutate(); }} className="space-y-4">
      <div>
        <label htmlFor="rf-name" className={labelClass}>Dish name *</label>
        <input id="rf-name" required minLength={2} maxLength={200} autoFocus value={name} onChange={e => setName(e.target.value)}
          placeholder="e.g. Moong Dal Cheela" className={inputClass} />
        {similar.length > 0 && (
          <div className="mt-2">
            <p className="text-xs text-muted-foreground mb-1">Similar dishes: copy one, then change what differs</p>
            <div className="flex flex-wrap gap-1.5">
              {similar.map(d => (
                <Button key={d.id} type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => copy(d)}>
                  <Copy size={11} /> {d.recipe_name} · {Math.round(d.cal_per_serving)} kcal
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div>
          <label htmlFor="rf-slot" className={labelClass}>Type</label>
          <select id="rf-slot" value={slot} onChange={e => setSlot(e.target.value)} className={inputClass}>
            {SLOTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="rf-diet" className={labelClass}>Diet</label>
          <select id="rf-diet" value={diet} onChange={e => setDiet(e.target.value)} className={inputClass}>
            {['Vegetarian', 'Eggetarian', 'Non-Vegetarian'].map(d => <option key={d}>{d}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="rf-meal" className={labelClass}>Meal</label>
          <select id="rf-meal" value={meal} onChange={e => setMeal(e.target.value)} className={inputClass}>
            {['Breakfast', 'Lunch', 'Dinner'].map(m => <option key={m}>{m}</option>)}
          </select>
        </div>
      </div>

      <fieldset>
        <legend className={labelClass}>Contains * (keeps it away from patients with that allergy)</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {ALLERGENS.map(a => (
            <label key={a} className="flex items-center gap-1.5 text-sm text-foreground capitalize">
              <input type="checkbox" checked={contains?.includes(a) ?? false}
                onChange={e => answer(e.target.checked ? [...(contains ?? []), a] : (contains ?? []).filter(x => x !== a))} />
              {a}
            </label>
          ))}
          <label className="flex items-center gap-1.5 text-sm text-foreground">
            <input type="checkbox" checked={contains?.length === 0} onChange={() => answer([])} />
            None of these
          </label>
        </div>
        {missed.length > 0 && (
          <p className="text-xs text-destructive mt-1">Usually contains {missed.join(', ')}. Please check.</p>
        )}
      </fieldset>

      <div>
        <div className="flex items-center justify-between mb-1">
          <p className={labelClass}>Nutrition for one serving</p>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs"
            disabled={name.trim().length < 2 || estimate.isPending} onClick={() => estimate.mutate()}>
            {estimate.isPending ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} Estimate
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {MACROS.map(([key, label, max]) => (
            <div key={key}>
              <label htmlFor={`rf-${key}`} className={labelClass}>{label}</label>
              <input id={`rf-${key}`} type="number" step="any" min={key === 'calories' || key === 'weight' ? 1 : 0} max={max}
                required={key === 'calories'} value={macros[key]}
                onChange={e => setMacros(m => ({ ...m, [key]: e.target.value }))} className={inputClass} />
            </div>
          ))}
        </div>
      </div>

      <div>
        <p className={labelClass}>Ingredients, in grams (optional: used for the shopping list)</p>
        <div className="space-y-1.5">
          {ingredients.map((ing, i) => {
            const change = (part: Partial<typeof ing>) => setIngredients(list => list.map((x, j) => (j === i ? { ...x, ...part } : x)));
            return (
              <div key={i} className="flex gap-2">
                <input aria-label={`Ingredient ${i + 1}`} maxLength={100} value={ing.name}
                  onChange={e => change({ name: e.target.value })} placeholder="Ingredient" className={inputClass} />
                <input aria-label={`Grams of ingredient ${i + 1}`} type="number" step="any" min={0.1} required={!!ing.name.trim()}
                  value={ing.amount_g} onChange={e => change({ amount_g: e.target.value })} placeholder="g" className={`${inputClass} !w-24`} />
                <button type="button" aria-label={`Remove ingredient ${i + 1}`} onClick={() => setIngredients(list => list.filter((_, j) => j !== i))}
                  className="px-1 text-muted-foreground hover:text-destructive"><X size={14} /></button>
              </div>
            );
          })}
        </div>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 mt-1 text-xs"
          onClick={() => setIngredients(list => [...list, { name: '', amount_g: '' }])}>
          <Plus size={12} /> Add ingredient
        </Button>
      </div>

      <label className="flex items-center gap-2 text-sm text-foreground">
        <input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} />
        Also send it to the admin, so every doctor can use it
      </label>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={contains === null || save.isPending}>
          {save.isPending && <Loader2 size={14} className="animate-spin" />} {submitLabel}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        {contains === null && name.trim().length > 2 && (
          <p className="text-xs text-muted-foreground">Answer “Contains” to save.</p>
        )}
      </div>
    </form>
  );
}
