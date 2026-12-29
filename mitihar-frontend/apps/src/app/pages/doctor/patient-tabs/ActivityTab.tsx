import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { doctorApi, MealLogEntry } from '../../../../lib/doctorApi';
import { qk } from '../../../../lib/queryKeys';
import { Empty, Loading, Problem, Segmented } from '../../../components/ui/bits';
import { dateLabel, firstName, kcal, plural } from '../../../lib/labels';

const PERIODS = [['7', '7 days'], ['14', '14 days'], ['30', '30 days']] as const;

export function ActivityTab({ patientId, patientName }: { patientId: number; patientName: string }) {
  const [period, setPeriod] = useState<typeof PERIODS[number][0]>('7');
  const days = Number(period);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: qk.patientLogs(patientId, days),
    queryFn: () => doctorApi.getPatientLogs(patientId, days),
  });

  const byDate: Record<string, MealLogEntry[]> = {};
  for (const log of data?.meal_logs ?? []) (byDate[log.logged_date] ??= []).push(log);
  const dates = Object.keys(byDate).sort().reverse();
  const grams = (n: number) => `${Math.round(n)} g`;

  return (
    <>
      <div className="bar"><Segmented label="Period" options={PERIODS} value={period} onChange={setPeriod} /></div>
      {isLoading ? <Loading what="Loading the food log" />
        : isError ? <Problem onRetry={refetch}>Could not load the food log</Problem>
        : dates.length === 0 ? <Empty title={`Nothing logged in the last ${days} days`}>Meals that {firstName(patientName)} logs in the phone app appear here.</Empty>
        : (
          <div className="stack">
            {dates.map(date => {
              const logs = byDate[date];
              return (
                <section key={date}>
                  <h2>{dateLabel(date, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
                  <p className="muted">{kcal(logs.reduce((s, l) => s + (l.calories_consumed ?? 0), 0))} kcal from {plural(logs.length, 'entry', 'entries')}</p>
                  <table className="tbl fold dense">
                    <caption className="sr">Food logged on {dateLabel(date)}</caption>
                    <thead><tr>
                      <th scope="col">Food</th><th scope="col">Meal</th>
                      {['Calories', 'Protein', 'Carbs', 'Fat'].map(h => <th key={h} scope="col" className="num">{h}</th>)}
                    </tr></thead>
                    <tbody>
                      {logs.map(l => (
                        <tr key={l.id}>
                          <th scope="row">
                            {l.custom_food_name ? <span className="strong">{l.custom_food_name}</span> : 'Meal from the plan'}
                            {l.notes && <div className="muted">{l.notes}</div>}
                          </th>
                          <td data-l="Meal">{l.meal_type}</td>
                          <td data-l="Calories" className="num">{kcal(l.calories_consumed)}</td>
                          <td data-l="Protein" className="num">{grams(l.protein_g)}</td>
                          <td data-l="Carbs" className="num">{grams(l.carbs_g)}</td>
                          <td data-l="Fat" className="num">{grams(l.fat_g)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              );
            })}
          </div>
        )}
    </>
  );
}
