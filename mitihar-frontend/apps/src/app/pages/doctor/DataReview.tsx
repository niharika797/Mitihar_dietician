import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { doctorApi, DataReviewDish } from '../../../lib/doctorApi';
import { apiError } from '../../../lib/apiError';
import { PageHead, Tabs } from '../../components/layout/PageHead';
import { DietMark, Done, Empty, Field, Flag, Loading, Problem, SearchInput } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { dateLabel, kcal, slotLabel } from '../../lib/labels';

type Tab = 'dishes' | 'mine';

export function DataReview() {
  const [tab, setTab] = useState<Tab>('dishes');
  const mine = useQuery({
    queryKey: ['doctor', 'data-review', 'my-flags'],
    queryFn: doctorApi.myFlags,
    staleTime: 30_000,
  });
  const count = mine.data?.length ?? 0;

  return (
    <>
      <PageHead title="Something wrong with a dish?"
        sub="Tell the admin which value looks wrong. The dish changes only after the admin agrees."
        tabs={<Tabs label="Corrections" value={tab} onChange={setTab}
          options={[['dishes', 'Dishes'], ['mine', count ? `Your reports (${count})` : 'Your reports']]} />} />
      <div className="work"><div className="wide">
        {tab === 'dishes' ? <Dishes /> : (
          mine.isLoading ? <Loading what="Loading your reports" />
            : mine.isError ? <Problem onRetry={mine.refetch}>Could not load your reports</Problem>
            : count === 0 ? <Empty title="No reports yet">Report a dish and you can follow it here.</Empty>
            : (
              <table className="tbl fold">
                <caption className="sr">Your reports</caption>
                <thead><tr>{['What looks wrong', 'Dish number', 'Sent', 'Answer'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
                <tbody>
                  {mine.data!.map(f => (
                    <tr key={f.id}>
                      <th scope="row"><span className="said">{f.reason}</span></th>
                      <td data-l="Dish number">{f.target_id}</td>
                      <td data-l="Sent">{dateLabel(f.created_at)}</td>
                      <td data-l="Answer">
                        {f.status === 'approved' ? <Done>Approved</Done>
                          : f.status === 'rejected' ? <span className="muted">Rejected</span> : <Flag>Waiting</Flag>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
        )}
      </div></div>
    </>
  );
}

function Dishes() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [reporting, setReporting] = useState<DataReviewDish | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const { data: dishes = [], isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['doctor', 'data-review', 'dishes', debounced],
    queryFn: () => doctorApi.dataReviewDishes(debounced || undefined),
    staleTime: 30_000,
    placeholderData: prev => prev,
  });

  return (
    <>
      <div className="bar"><SearchInput label="Find a dish" value={search} onChange={setSearch} busy={isFetching && !isLoading} /></div>
      {isLoading ? <Loading what="Loading dishes" />
        : isError ? <Problem onRetry={refetch}>Could not load dishes</Problem>
        : dishes.length === 0 ? <Empty title="No dish matches">Try a shorter name.</Empty>
        : (
          <>
            <table className="tbl fold dense">
              <caption className="sr">Dishes</caption>
              <thead><tr>
                <th scope="col">Dish</th><th scope="col">Type</th><th scope="col">Diet</th>
                <th scope="col" className="num">Calories</th><th scope="col">Checked</th>
                <th scope="col"><span className="sr">Action</span></th>
              </tr></thead>
              <tbody>
                {dishes.map(d => (
                  <tr key={d.id}>
                    <th scope="row" className="name">{d.recipe_name}</th>
                    <td data-l="Type">{slotLabel(d.slot_type)}</td>
                    <td data-l="Diet"><DietMark diet={d.diet_type} /></td>
                    <td data-l="Calories" className="num">{kcal(d.cal_per_serving)}</td>
                    <td data-l="Checked">{d.is_verified ? 'Yes' : <span className="muted">Not yet</span>}</td>
                    <td className="num full"><Button size="sm" onClick={() => setReporting(d)} aria-label={`Report ${d.recipe_name}`}>Report</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {dishes.length === 50 && <p className="note">Showing the first 50. Search by name to find another dish.</p>}
          </>
        )}
      {reporting && <ReportDialog dish={reporting} onClose={() => setReporting(null)} />}
    </>
  );
}

function ReportDialog({ dish, onClose }: { dish: DataReviewDish; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [suggested, setSuggested] = useState('');
  const send = useMutation({
    mutationFn: () => doctorApi.flagDish({ food_item_id: dish.id, reason: reason.trim(), suggested_value: suggested.trim() || undefined }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['doctor', 'data-review', 'my-flags'] });
      toast.success('Report sent');
      onClose();
    },
    onError: err => toast.error(apiError(err, 'The report was not sent. Please try again.')),
  });
  return (
    <Modal title={`Report ${dish.recipe_name}`} description={`It is listed with ${kcal(dish.cal_per_serving)} kcal for one serving.`} onClose={onClose}
      footer={<>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={send.isPending} disabled={reason.trim().length < 5} onClick={() => send.mutate()}>Send report</Button>
      </>}>
      <div className="form">
        <Field id="report-reason" label="What looks wrong?" hint="At least 5 letters.">
          <textarea id="report-reason" className="inp" rows={3} value={reason} onChange={e => setReason(e.target.value)} />
        </Field>
        <Field id="report-value" label="The right value, if you know it">
          <input id="report-value" className="inp" value={suggested} onChange={e => setSuggested(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
