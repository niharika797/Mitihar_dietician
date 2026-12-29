import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { adminApi, FoodAdminView } from '../../../lib/adminApi';
import { apiError } from '../../../lib/apiError';
import { aqk } from '../../../lib/queryKeys';
import { PageHead, Tabs } from '../../components/layout/PageHead';
import { DietMark, Empty, Flag, Loading, Pager, Problem, SearchInput } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { cap, dateLabel, kcal, plural, slotLabel, sourceLabel } from '../../lib/labels';
import { RejectDialog } from './RejectDialog';

const PAGE_SIZE = 50;
type FoodTab = 'pending' | 'all' | 'rejected';

export function FoodDatabase() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<FoodTab>('pending');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ search: '', page: 1 });
  const [approving, setApproving] = useState<FoodAdminView | null>(null);
  const [rejecting, setRejecting] = useState<FoodAdminView | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQuery({ search: search.trim(), page: 1 }), 300);
    return () => clearTimeout(t);
  }, [search]);

  const params = {
    ...(tab === 'pending' ? { source: 'doctor_global', is_verified: false } : tab === 'rejected' ? { source: 'rejected' } : {}),
    ...(query.search ? { search: query.search } : {}),
    page: query.page,
  };
  const { data: items = [], isLoading, isError, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: aqk.food(params),
    queryFn: () => adminApi.listFood({ ...params, page_size: PAGE_SIZE }),
    staleTime: 30_000,
    placeholderData: prev => prev,
  });
  const { data: waiting } = useQuery({ queryKey: aqk.pendingFood(), queryFn: adminApi.listPendingFood, staleTime: 30_000 });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'food'] });
  const approve = useMutation({
    mutationFn: adminApi.approveFood,
    onSuccess: () => { refresh(); toast.success('Dish approved'); },
    onError: err => toast.error(apiError(err, 'The dish was not approved. Please try again.')),
  });
  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason?: string }) => adminApi.rejectFood(id, reason),
    onSuccess: () => { refresh(); setRejecting(null); toast.success('Dish rejected'); },
    onError: err => toast.error(apiError(err, 'The dish was not rejected. Please try again.')),
  });

  const n = waiting?.length ?? 0;
  const contains = (f: FoodAdminView) =>
    f.contains === null ? <Flag>Nobody has said</Flag> : f.contains.length ? cap(f.contains.join(', ')) : 'None of the common allergens';

  return (
    <>
      <PageHead title={!waiting ? 'Food list' : n === 0 ? 'No dishes to approve' : `${plural(n, 'dish', 'dishes')} to approve`}
        sub="Doctors send dishes here so that every doctor can use them."
        tabs={<Tabs label="Food list" value={tab} onChange={t => { setTab(t); setSearch(''); setQuery({ search: '', page: 1 }); }}
          options={[['pending', n ? `To approve (${n})` : 'To approve'], ['all', 'All dishes'], ['rejected', 'Rejected']]} />} />
      <div className="work"><div className="wide">
        <div className="bar"><SearchInput label="Find a dish" value={search} onChange={setSearch} busy={isFetching && !isLoading} /></div>
        {isLoading || isPlaceholderData && items.length === 0 ? <Loading what="Loading dishes" />
          : isError ? <Problem onRetry={refetch}>Could not load dishes</Problem>
          : items.length === 0 ? (
            query.search ? <Empty title="No dish matches">Try a shorter name.</Empty>
              : tab === 'pending' ? <Empty title="Nothing to approve">New dishes from doctors appear here.</Empty>
              : <Empty title={tab === 'rejected' ? 'No rejected dishes' : 'No dishes yet'} />
          ) : tab === 'pending' ? (
            <ul className="lines" aria-busy={isPlaceholderData}>
              {items.map(f => (
                <li className="row" key={f.id}>
                  <div>
                    <b>{f.recipe_name}</b>
                    <div className="why">
                      <DietMark diet={f.diet_type} />
                      <span>{slotLabel(f.slot_type)}</span>
                      <span>{kcal(f.cal_per_serving)} kcal for one serving</span>
                      <span className="muted">Sent {dateLabel(f.created_at)}</span>
                    </div>
                    <p>Contains: {contains(f)}</p>
                    <p className="muted">Ingredients: {f.ingredients.join(', ') || 'none listed'}</p>
                  </div>
                  <div className="acts">
                    <Button variant="danger" aria-label={`Reject ${f.recipe_name}`} onClick={() => setRejecting(f)}>Reject</Button>
                    <Button variant="primary" busy={approve.isPending && approve.variables === f.id} aria-label={`Approve ${f.recipe_name}`} onClick={() => setApproving(f)}>Approve</Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <table className="tbl fold dense" aria-busy={isPlaceholderData}>
              <caption className="sr">Dishes</caption>
              <thead><tr>
                <th scope="col">Dish</th><th scope="col">Type</th><th scope="col">Diet</th><th scope="col" className="num">Calories</th>
                <th scope="col">Contains</th><th scope="col">From</th><th scope="col">Checked</th><th scope="col">Added</th>
              </tr></thead>
              <tbody>
                {items.map(f => (
                  <tr key={f.id}>
                    <th scope="row" className="name wrap">{f.recipe_name}</th>
                    <td data-l="Type">{slotLabel(f.slot_type)}</td>
                    <td data-l="Diet"><DietMark diet={f.diet_type} /></td>
                    <td data-l="Calories" className="num">{kcal(f.cal_per_serving)}</td>
                    <td data-l="Contains">{f.contains?.length ? cap(f.contains.join(', ')) : <span className="muted">{f.contains ? 'None of the common ones' : 'Nothing listed'}</span>}</td>
                    <td data-l="From">{sourceLabel(f.source)}</td>
                    <td data-l="Checked">{f.is_verified ? 'Yes' : <span className="muted">Not yet</span>}</td>
                    <td data-l="Added">{dateLabel(f.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        {!isLoading && !isError && <Pager page={query.page} pageSize={PAGE_SIZE} count={items.length} onPage={page => setQuery(q => ({ ...q, page }))} />}
      </div></div>

      <ConfirmDialog
        open={approving !== null}
        title="Approve this dish?"
        description={`Every doctor can use ${approving?.recipe_name}, and new plans may include it.`}
        confirmLabel="Approve"
        onConfirm={() => { approve.mutate(approving!.id); setApproving(null); }}
        onCancel={() => setApproving(null)}
      />
      {rejecting && (
        <RejectDialog title="Reject this dish?" about={`${rejecting.recipe_name} is not shared with other doctors.`} busy={reject.isPending}
          onReject={reason => reject.mutate({ id: rejecting.id, reason })} onClose={() => setRejecting(null)} />
      )}
    </>
  );
}
