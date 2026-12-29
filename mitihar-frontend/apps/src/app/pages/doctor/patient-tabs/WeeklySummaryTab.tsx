import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { doctorApi } from '../../../../lib/doctorApi';
import { qk } from '../../../../lib/queryKeys';
import { Empty, Loading, Meter, Problem } from '../../../components/ui/bits';
import { cap, dateLabel, kcal, listWords } from '../../../lib/labels';

export function WeeklySummaryTab({ patientId }: { patientId: number }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: qk.weeklySummary(patientId),
    queryFn: () => doctorApi.getWeeklySummary(patientId),
  });
  if (isLoading) return <Loading what="Loading the weekly summary" />;
  if (isError || !data) return <Problem onRetry={refetch}>Could not load the weekly summary</Problem>;

  const days = data.per_day ?? [];
  if (days.length === 0) return <Empty title="Nothing to sum up yet">The summary needs a plan for this week.</Empty>;

  const chosen = days.reduce((n, d) => n + d.meals_confirmed, 0);
  const offered = days.reduce((n, d) => n + d.meals_total, 0);
  const { preferred_dishes: liked = [], never_selected_dishes: never = [] } = data.pattern ?? {};
  const mealsOf = (d: typeof days[number]) => [
    d.breakfast_confirmed && 'breakfast', d.lunch_confirmed && 'lunch', d.dinner_confirmed && 'dinner',
  ].filter((x): x is string => !!x);
  const bowls = (b: Record<string, number>) => Object.entries(b).filter(([size, n]) => n > 0 && size !== 'none').map(([size, n]) => `${n} ${size.toLowerCase()}`).join(', ');

  return (
    <div className="stack">
      <section>
        <h2>{chosen === 0 ? 'No meals chosen this week yet' : `${chosen} of ${offered} meals chosen`}</h2>
        <p className="muted">Week from {dateLabel(data.week_start, { day: 'numeric', month: 'long' })} to {dateLabel(data.week_end, { day: 'numeric', month: 'long' })}. A meal counts when the patient picks a dish for it in the phone app.</p>
        <table className="tbl fold dense">
          <caption className="sr">Planned and chosen calories for each day</caption>
          <thead><tr>
            <th scope="col">Day</th><th scope="col" className="num">Planned kcal</th><th scope="col" className="num">Chosen kcal</th>
            <th scope="col">Share of the plan</th><th scope="col">Meals chosen</th><th scope="col">Bowl sizes</th>
          </tr></thead>
          <tbody>
            {days.map(d => {
              const share = d.planned_calories > 0 ? Math.round((d.confirmed_calories / d.planned_calories) * 100) : null;
              const meals = mealsOf(d);
              return (
                <tr key={d.date}>
                  <th scope="row" className="strong">{dateLabel(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</th>
                  <td data-l="Planned kcal" className="num">{kcal(d.planned_calories)}</td>
                  <td data-l="Chosen kcal" className="num">{kcal(d.confirmed_calories)}</td>
                  <td data-l="Share of the plan">{share === null || meals.length === 0 ? <span className="muted">None</span> : <div className="days">{share}%<Meter value={share} max={100} /></div>}</td>
                  <td data-l="Meals chosen">{meals.length ? cap(listWords(meals)) : <span className="muted">None</span>}</td>
                  <td data-l="Bowl sizes">{bowls(d.bowl_size_breakdown) || <span className="muted">None</span>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr>
            <th scope="row" className="strong">Whole week</th>
            <td data-l="Planned kcal" className="num"><b className="strong">{kcal(data.week_totals.planned_calories)}</b></td>
            <td data-l="Chosen kcal" className="num"><b className="strong">{kcal(data.week_totals.confirmed_calories)}</b></td>
            <td data-l="Share of the plan">{data.week_totals.planned_calories > 0 ? `${Math.round((data.week_totals.confirmed_calories / data.week_totals.planned_calories) * 100)}%` : ''}</td>
            <td data-l="Meals chosen">{chosen} of {offered}</td>
            <td data-l="Bowl sizes">{chosen > 0 && ['small', 'medium', 'large'].includes(data.week_totals.avg_bowl_size?.toLowerCase()) ? `Usually ${data.week_totals.avg_bowl_size.toLowerCase()}` : ''}</td>
          </tr></tfoot>
        </table>
      </section>

      {(data.dish_frequency ?? []).length > 0 && (
        <div className="split" style={{ paddingTop: 0 }}>
          <section>
            <h2>Dishes picked again and again</h2>
            <p className="muted">Chosen twice or more this week.</p>
            {liked.length ? <ul className="lines">{liked.map(d => <li className="row" key={d.food_item_id}><b>{d.recipe_name}</b></li>)}</ul> : <p className="empty">None yet.</p>}
          </section>
          <section>
            <h2>Dishes never picked</h2>
            <p className="muted">Offered three times or more.</p>
            {never.length ? <ul className="lines">{never.map(d => <li className="row" key={d.food_item_id}><b>{d.recipe_name}</b></li>)}</ul> : <p className="empty">None yet.</p>}
          </section>
        </div>
      )}
    </div>
  );
}
