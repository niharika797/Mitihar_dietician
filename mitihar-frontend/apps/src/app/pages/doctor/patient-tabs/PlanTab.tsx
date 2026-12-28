import React, { useState, useRef, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { doctorApi, FoodItemSummary, ComboEntry } from '../../../../lib/doctorApi';
import { apiError } from '../../../../lib/apiError';
import { qk } from '../../../../lib/queryKeys';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { RecipeForm } from '../../../components/recipes/RecipeForm';
import { OVERRIDE_CANCELLED, useSafetyOverride } from '../../../components/recipes/useSafetyOverride';
import { EASE_OUT } from '../../../lib/motion-tokens';
import {
  Flame, Plus, X, Loader2, CalendarDays, Pencil, Save, Search, ArrowLeftRight,
} from 'lucide-react';

interface PlanTabProps {
  patientId: number;
  patientName: string;
  patientDietType: string;
}

const failed = (err: unknown, message: string) => {
  if (err !== OVERRIDE_CANCELLED) toast.error(apiError(err, message));
};

function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      weekday: 'short', day: 'numeric', month: 'short',
    });
  } catch { return dateStr; }
}

// ── Autocomplete search hook ─────────────────────────────────────
// results and loading are merged into one state object so they update
// atomically — eliminates the intermediate render where loading=true
// but results still show stale data from the previous query.
function useRecipeSearch(query: string) {
  const [state, setState] = useState<{ results: FoodItemSummary[]; loading: boolean }>(
    { results: [], loading: false },
  );
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (query.length < 2) {
      setState({ results: [], loading: false });
      return;
    }
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      setState({ results: [], loading: true });       // clear stale + show spinner in one render
      try {
        const data = await doctorApi.browseRecipes({ search: query });
        setState({ results: data, loading: false });  // data + hide spinner in one render
      } catch {
        setState({ results: [], loading: false });
      }
    }, 300);
    return () => clearTimeout(timerRef.current);
  }, [query]);

  return { results: state.results, loading: state.loading };
}

// ── DaySelector ────────────────────────────────────────────────────────────────
interface DaySelectorProps {
  dates: string[];
  activeDateIdx: number;
  onSelect: (idx: number) => void;
}

function DaySelector({ dates, activeDateIdx, onSelect }: DaySelectorProps) {
  return (
    <div className="flex items-center gap-2 mb-5 flex-wrap">
      {dates.map((date, idx) => (
        <Button key={date} onClick={() => onSelect(idx)}
          variant={activeDateIdx === idx ? 'primary' : 'outline'} size="sm">
          {formatDate(date)}
        </Button>
      ))}
    </div>
  );
}

// ── ComboDishSearchModal ──────────────────────────────────────────────────
function ComboDishSearchModal({ mealType, mode, onClose, onSelect }: {
  mealType: string;
  mode: 'swap' | 'add';
  onClose: () => void;
  onSelect: (fi: FoodItemSummary) => void;
}) {
  const [query, setQuery] = useState('');
  const { results, loading } = useRecipeSearch(query);
  const prefersReducedMotion = useReducedMotion();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div className="absolute inset-0 bg-black/40" onClick={onClose}
        onKeyDown={e => e.key === 'Escape' && onClose()} role="button" tabIndex={-1} aria-label="Close"
        initial={prefersReducedMotion ? undefined : { opacity: 0 }}
        animate={prefersReducedMotion ? undefined : { opacity: 1 }}
        exit={prefersReducedMotion ? undefined : { opacity: 0 }}
        transition={{ duration: 0.2 }} />
      <motion.div className="relative bg-card rounded-xl shadow-[var(--shadow-modal)] w-full max-w-md flex flex-col max-h-[85vh]"
        initial={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.96 }}
        animate={prefersReducedMotion ? undefined : { opacity: 1, scale: 1 }}
        exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.2, ease: EASE_OUT }}>
        <div className="flex items-center justify-between p-4 border-b border-border">
          <p className="text-sm font-semibold text-foreground">
            {mode === 'swap' ? 'Swap Dish' : 'Add Dish'} — {mealType}
          </p>
          <button onClick={onClose} className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground hover:bg-accent">
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <div className="relative mb-3">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input type="text" value={query} onChange={e => setQuery(e.target.value)}
              placeholder="Search recipes…" autoFocus
              className="w-full h-9 pl-8 pr-3 rounded-md border border-border bg-input-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
          </div>
          {loading && <div className="flex justify-center py-4"><Loader2 size={16} className="animate-spin text-primary" /></div>}
          {!loading && query.length >= 2 && results.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-4">No matches found</p>
          )}
          <div className="space-y-1.5">
            {results.map(r => (
              <div key={r.id} className="flex items-center justify-between p-2.5 rounded-md border border-border hover:border-muted-foreground/40">
                <div>
                  <p className="text-sm font-medium text-foreground">{r.recipe_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {Math.round(r.cal_per_serving)} kcal · {r.is_verified ? '✓ Verified' : 'Unverified'}
                  </p>
                </div>
                <Button onClick={() => onSelect(r)} variant="primary" size="sm" className="h-7 px-3 text-xs">
                  {mode === 'swap' ? 'Swap' : 'Add'}
                </Button>
              </div>
            ))}
          </div>
        </div>
      </motion.div>
    </div>
  );
}

// ── ComboCard (v2 weekly plan) ────────────────────────────────────────────
function ComboCard({ combo, mealType, patientId, swapping, onSwap }: {
  combo: ComboEntry;
  mealType: string;
  patientId: number;
  swapping: boolean;
  onSwap: (comboId: number) => void;
}) {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [searchTarget, setSearchTarget] = useState<{ dishIndex: number; action: 'swap' | 'add' } | null>(null);
  const { runWithOverride, overrideDialog } = useSafetyOverride();

  const dishEditMut = useMutation({
    mutationFn: ({ dishIndex, body }: {
      dishIndex: number;
      body: { action: 'swap' | 'add' | 'remove'; food_item_id?: number };
    }) => runWithOverride(override_reason =>
      doctorApi.patchWeeklyDish(patientId, combo.combo_id, dishIndex, { ...body, override_reason })),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.weeklyPlan(patientId) });
      setSearchTarget(null);
      toast.success('Dish updated');
    },
    onError: err => failed(err, 'Dish update failed'),
  });

  const dishNames = combo.dishes.length > 0
    ? combo.dishes.map(d => d.recipe_name).join(' + ')
    : combo.slot_composition;
  const slotTypes = [...new Set(combo.dishes.map(d => d.slot_type))];

  return (
    <Card variant="interactive" className="p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
          Combo {combo.combo_index + 1}
        </span>
        <span className="flex items-center gap-1 text-[10px] text-destructive">
          <Flame size={9} />
          <span className="tabular-nums font-medium">{Math.round(combo.total_calories)}</span>
          <span className="text-muted-foreground">kcal</span>
        </span>
      </div>

      {!expanded ? (
        <>
          <p
            className="text-xs font-medium text-foreground leading-snug flex-1 cursor-pointer hover:text-primary"
            onClick={() => setExpanded(true)}
          >
            {dishNames}
          </p>
          <div className="flex flex-wrap gap-1">
            {slotTypes.map(t => (
              <span key={t} className="text-[9px] px-1.5 py-0.5 rounded-full bg-secondary text-muted-foreground">{t}</span>
            ))}
          </div>
          <Button
            onClick={() => onSwap(combo.combo_id)}
            disabled={swapping}
            variant="outline"
            className="mt-1 h-7 gap-1.5 text-xs"
          >
            {swapping ? <Loader2 size={11} className="animate-spin" /> : <ArrowLeftRight size={11} />}
            Swap
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1.5 mt-1">
            {combo.dishes.map((dish, idx) => (
              <div key={idx} className="flex items-center gap-1.5 text-xs">
                <span className="flex-1 text-foreground truncate leading-snug">{dish.recipe_name}</span>
                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-secondary text-muted-foreground shrink-0">{dish.slot_type}</span>
                <button
                  onClick={() => setSearchTarget({ dishIndex: idx, action: 'swap' })}
                  disabled={dishEditMut.isPending}
                  className="p-0.5 rounded hover:bg-border text-muted-foreground hover:text-primary disabled:opacity-50 shrink-0"
                  title="Swap dish"
                >
                  <ArrowLeftRight size={11} />
                </button>
                <button
                  onClick={() => {
                    if (combo.dishes.length <= 1) { toast.error('Cannot remove last dish'); return; }
                    dishEditMut.mutate({
                      dishIndex: idx,
                      body: { action: 'remove' },
                    });
                  }}
                  disabled={dishEditMut.isPending}
                  className="p-0.5 rounded hover:bg-red-50 text-muted-foreground hover:text-destructive disabled:opacity-50 shrink-0"
                  title="Remove dish"
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
          <button
            onClick={() => setSearchTarget({ dishIndex: -1, action: 'add' })}
            className="flex items-center gap-1 text-xs text-primary hover:underline mt-0.5"
          >
            <Plus size={11} /> Add Dish
          </button>
          <Button
            onClick={() => setExpanded(false)}
            variant="outline"
            className="mt-1 h-7 text-xs"
          >
            Done
          </Button>
        </>
      )}

      <AnimatePresence>
        {searchTarget && (
          <ComboDishSearchModal
            mealType={mealType}
            mode={searchTarget.action}
            onClose={() => setSearchTarget(null)}
            onSelect={(fi) => dishEditMut.mutate({
              dishIndex: searchTarget.dishIndex,
              body: { action: searchTarget.action, food_item_id: fi.id },
            })}
          />
        )}
      </AnimatePresence>
      {overrideDialog}
    </Card>
  );
}

// ── AddCustomMealModal (v2) ───────────────────────────────────────────────
function AddCustomMealModal({ patientId, dietType, mealType, combos, onClose, onSuccess }: {
  patientId: number;
  dietType: string;
  mealType: string;
  combos: ComboEntry[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [tab, setTab] = useState<'library' | 'custom'>('library');
  const [comboIndex, setComboIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [query, setQuery] = useState('');
  const { runWithOverride, overrideDialog } = useSafetyOverride();
  const { results, loading } = useRecipeSearch(query);
  const prefersReducedMotion = useReducedMotion();

  const handleLibrarySelect = async (fi: Pick<FoodItemSummary, 'id'>) => {
    const comboId = combos[comboIndex]?.combo_id;
    if (!comboId) return;
    setSubmitting(true);
    try {
      await runWithOverride(override_reason =>
        doctorApi.patchWeeklyDish(patientId, comboId, 0, { action: 'add', food_item_id: fi.id, override_reason }));
      toast.success('Dish added');
      onSuccess();
    } catch (err) {
      failed(err, 'Failed to add dish');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div className="absolute inset-0 bg-black/40" onClick={onClose}
        onKeyDown={e => e.key === 'Escape' && onClose()} role="button" tabIndex={-1} aria-label="Close"
        initial={prefersReducedMotion ? undefined : { opacity: 0 }}
        animate={prefersReducedMotion ? undefined : { opacity: 1 }}
        exit={prefersReducedMotion ? undefined : { opacity: 0 }}
        transition={{ duration: 0.2 }} />
      <motion.div className="relative bg-card rounded-xl shadow-[var(--shadow-modal)] w-full max-w-md flex flex-col max-h-[85vh]"
        initial={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.96 }}
        animate={prefersReducedMotion ? undefined : { opacity: 1, scale: 1 }}
        exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.2, ease: EASE_OUT }}>
        <div className="flex items-center justify-between p-4 border-b border-border">
          <p className="text-sm font-semibold text-foreground">Add dish — {mealType}</p>
          <button onClick={onClose} className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground hover:bg-accent">
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {/* Combo selector */}
          <div className="mb-3">
            <p className="text-xs text-muted-foreground mb-1.5">Add to combo</p>
            <div className="flex gap-2 flex-wrap">
              {combos.map((c, i) => (
                <Button
                  key={c.combo_id}
                  onClick={() => setComboIndex(i)}
                  variant={comboIndex === i ? 'primary' : 'outline'}
                  size="sm"
                  className="h-7 px-3 text-xs"
                >
                  Combo {i + 1}
                </Button>
              ))}
            </div>
          </div>

          {/* Tab toggle */}
          <div className="flex gap-1 mb-3 p-1 bg-secondary rounded-lg">
            {(['library', 'custom'] as const).map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`flex-1 h-7 rounded-md text-xs font-medium transition-colors ${
                  tab === t ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                }`}
              >
                {t === 'library' ? 'From library' : 'New dish'}
              </button>
            ))}
          </div>

          {tab === 'library' ? (
            <>
              <div className="relative mb-3">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input type="text" value={query} onChange={e => setQuery(e.target.value)}
                  placeholder="Search recipes…" autoFocus
                  className="w-full h-9 pl-8 pr-3 rounded-md border border-border bg-input-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
              </div>
              {loading && <div className="flex justify-center py-4"><Loader2 size={16} className="animate-spin text-primary" /></div>}
              {!loading && query.length >= 2 && results.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">No matches found</p>
              )}
              <div className="space-y-1.5">
                {results.map(r => (
                  <div key={r.id} className="flex items-center justify-between p-2.5 rounded-md border border-border hover:border-muted-foreground/40">
                    <div>
                      <p className="text-sm font-medium text-foreground">{r.recipe_name}</p>
                      <p className="text-xs text-muted-foreground">{Math.round(r.cal_per_serving)} kcal · {r.is_verified ? '✓ Verified' : 'Unverified'}</p>
                    </div>
                    <Button onClick={() => handleLibrarySelect(r)} disabled={submitting}
                      variant="primary" size="sm" className="h-7 px-3 text-xs">
                      Add
                    </Button>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <RecipeForm mealTime={mealType} dietType={dietType} submitLabel="Save and add to plan"
              onSaved={handleLibrarySelect} onCancel={onClose} />
          )}
        </div>
      </motion.div>
      {overrideDialog}
    </div>
  );
}

export function PlanTab({ patientId, patientName, patientDietType }: PlanTabProps) {
  const queryClient  = useQueryClient();
  const [activeDateIdx,  setActiveDateIdx]  = useState(0);
  const [editingNotes,   setEditingNotes]    = useState(false);
  const [notesValue,     setNotesValue]      = useState('');
  const [addCustomFor,   setAddCustomFor]    = useState<{ mealType: string; combos: ComboEntry[] } | null>(null);
  const { runWithOverride, overrideDialog } = useSafetyOverride();

  const overrideMutation = useMutation({
    mutationFn: (notes: string) =>
      doctorApi.overridePlan(patientId, { doctor_notes: notes }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.patientPlan(patientId) });
      setEditingNotes(false);
      toast.success('Plan notes saved');
    },
    onError: () => toast.error('Failed to save notes'),
  });

  const { data: plan } = useQuery({
    queryKey: qk.patientPlan(patientId),
    queryFn: () => doctorApi.getPatientPlan(patientId),
  });

  const { data: weeklyPlan, isLoading, error } = useQuery({
    queryKey: qk.weeklyPlan(patientId),
    queryFn: () => doctorApi.getWeeklyPlan(patientId),
    retry: (count, err: any) => err?.response?.status !== 404 && count < 2,   // 404 = no plan yet
  });

  const swapMut = useMutation({
    mutationFn: (comboId: number) => doctorApi.swapCombo(patientId, comboId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.weeklyPlan(patientId) });
      toast.success('Combo swapped');
    },
    onError: (err: any) => {
      const status = err?.response?.status;
      if (status === 409) toast.error('No dishes available for this slot — pool exhausted');
      else if (status === 404) toast.error('Combo not found');
      else toast.error('Swap failed — please try again');
    },
  });

  const approveMut = useMutation({
    mutationFn: () => runWithOverride(reason => doctorApi.approveWeeklyPlan(patientId, reason)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.weeklyPlan(patientId) });
      toast.success('Plan approved — patient can now view it');
    },
    onError: err => failed(err, 'Approval failed'),
  });

  if (isLoading) return (
    <div className="flex items-center justify-center py-20">
      <Loader2 size={24} className="animate-spin text-primary" />
    </div>
  );

  const loadFailed = !!error && (error as any)?.response?.status !== 404;
  if (loadFailed) return (
    <Card className="max-w-4xl py-14 text-center">
      <p className="text-base font-medium text-foreground">Could not load the plan</p>
      <p className="text-sm text-muted-foreground mt-1">{apiError(error, 'Please reload the page.')}</p>
    </Card>
  );

  if (!weeklyPlan) return (
    <Card className="max-w-4xl py-14 text-center">
      <CalendarDays size={36} className="text-muted-foreground mx-auto mb-3" />
      <p className="text-base font-medium text-foreground">No active plan</p>
      <p className="text-sm text-muted-foreground mt-1">
        {patientName} doesn't have an active meal plan yet.
      </p>
    </Card>
  );

  const dates = Object.keys(weeklyPlan.plan).sort();

  if (dates.length === 0) return (
    <Card className="max-w-4xl py-14 text-center">
      <CalendarDays size={36} className="text-muted-foreground mx-auto mb-3" />
      <p className="text-base font-medium text-foreground">Plan has no meals yet</p>
    </Card>
  );

  const activeDate = dates[activeDateIdx] ?? dates[0];

  return (
    <div className="max-w-4xl">
      {/* Plan-level doctor notes */}
      {plan?.doctor_notes && !editingNotes && (
        <div className="mb-5 px-4 py-3 bg-brand-50 border border-brand-100 rounded-lg">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs font-medium text-brand-700">Doctor Notes</p>
            <button
              onClick={() => { setNotesValue(plan?.doctor_notes ?? ''); setEditingNotes(true); }}
              className="flex items-center gap-1 text-xs text-primary hover:underline"
            >
              <Pencil size={11} /> Edit
            </button>
          </div>
          <p className="text-sm text-secondary-foreground">{plan?.doctor_notes}</p>
        </div>
      )}
      {editingNotes && (
        <div className="mb-5 px-4 py-3 bg-brand-50 border border-brand-100 rounded-lg">
          <p className="text-xs font-medium text-brand-700 mb-1">Doctor Notes</p>
          <textarea value={notesValue} onChange={e => setNotesValue(e.target.value)}
            rows={3}
            className="w-full resize-none bg-card border border-brand-100 rounded
                       px-2 py-1.5 text-sm text-secondary-foreground focus:outline-none
                       focus:ring-2 focus:ring-ring"
            placeholder="Notes visible to the patient on their plan…"
          />
          <div className="flex gap-2 mt-2">
            <Button onClick={() => overrideMutation.mutate(notesValue)}
              disabled={overrideMutation.isPending}
              variant="primary" size="sm" className="h-7 gap-1.5 px-3 text-xs">
              {overrideMutation.isPending
                ? <Loader2 size={11} className="animate-spin" />
                : <Save size={11} />} Save
            </Button>
            <Button onClick={() => setEditingNotes(false)}
              variant="outline" size="sm" className="h-7 px-3 text-xs">
              Cancel
            </Button>
          </div>
        </div>
      )}
      {!plan?.doctor_notes && !editingNotes && (
        <button
          onClick={() => { setNotesValue(''); setEditingNotes(true); }}
          className="flex items-center gap-2 h-8 px-3 mb-4 rounded-md border
                     border-dashed border-border text-xs text-muted-foreground
                     hover:border-primary hover:text-primary"
        >
          <Pencil size={12} /> Add doctor notes to this plan
        </button>
      )}

      {!!weeklyPlan.unmatched_allergies?.length && (
        <p role="alert" className="mb-4 px-4 py-3 rounded-lg bg-amber-50 border border-amber-500/30 text-sm text-amber-700">
          Not filtered for: <strong>{weeklyPlan.unmatched_allergies.join(', ')}</strong>. No dish or ingredient uses this name.
          If it is another word for a food, check this plan yourself before approving it.
        </p>
      )}

      <div className="mb-4 flex items-center justify-between gap-3">
        {weeklyPlan.approval_status === 'draft' ? (
          <Button
            onClick={() => approveMut.mutate()}
            disabled={approveMut.isPending}
            variant="primary"
            className="gap-2 px-5"
          >
            {approveMut.isPending && <Loader2 size={13} className="animate-spin" />}
            Approve Week
          </Button>
        ) : (
          <span className="flex items-center gap-1.5 text-sm text-brand-700 font-medium">
            <CalendarDays size={14} /> Plan approved — visible to patient
          </span>
        )}
      </div>

      <DaySelector dates={dates} activeDateIdx={activeDateIdx} onSelect={setActiveDateIdx} />

      <h2 className="text-lg font-semibold text-foreground mb-5">{formatDate(activeDate)}</h2>

      <div className="space-y-6">
        {Object.entries(weeklyPlan.plan[activeDate] ?? {}).map(([mealType, combos]) => (
          <div key={mealType}>
            <h3 className="text-sm font-semibold text-secondary-foreground mb-3 uppercase tracking-wide">
              {mealType}
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {combos.map(combo => (
                <ComboCard
                  key={combo.combo_id}
                  combo={combo}
                  mealType={mealType}
                  patientId={patientId}
                  swapping={swapMut.isPending && swapMut.variables === combo.combo_id}
                  onSwap={(id) => swapMut.mutate(id)}
                />
              ))}
            </div>
            <button
              onClick={() => setAddCustomFor({ mealType, combos })}
              className="mt-2 flex items-center gap-2 h-8 px-3 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:border-primary hover:text-primary w-full justify-center transition-colors"
            >
              <Plus size={12} /> Add dish
            </button>
          </div>
        ))}
      </div>

      <AnimatePresence>
        {addCustomFor && (
          <AddCustomMealModal
            patientId={patientId}
            dietType={patientDietType}
            mealType={addCustomFor.mealType}
            combos={addCustomFor.combos}
            onClose={() => setAddCustomFor(null)}
            onSuccess={() => {
              queryClient.invalidateQueries({ queryKey: qk.weeklyPlan(patientId) });
              setAddCustomFor(null);
            }}
          />
        )}
      </AnimatePresence>
      {overrideDialog}
    </div>
  );
}
