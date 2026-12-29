import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { adminApi, DataChangeRequestView } from '../../../lib/adminApi';
import { apiError } from '../../../lib/apiError';
import { aqk } from '../../../lib/queryKeys';
import { PageHead, Tabs } from '../../components/layout/PageHead';
import { Done, Empty, Loading, Problem } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { dateLabel, kcal, plural } from '../../lib/labels';
import { RejectDialog } from './RejectDialog';

type Tab = 'pending' | 'approved' | 'rejected';
const FIELDS: Record<string, string> = {
  cal_per_serving: 'Calories', protein_per_serving: 'Protein', carbs_per_serving: 'Carbs', fat_per_serving: 'Fat',
  fiber_per_serving: 'Fibre', recipe_name: 'Name', diet_type: 'Diet',
};
const fieldName = (raw: string) => FIELDS[raw] ?? raw.replace(/_/g, ' ');

export function DataReview() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('pending');
  const [rejecting, setRejecting] = useState<DataChangeRequestView | null>(null);

  const { data: requests, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin', 'data-requests', tab],
    queryFn: () => adminApi.listDataRequests({ status: tab }),
    staleTime: 30_000,
  });
  const { data: doctors } = useQuery({ queryKey: aqk.doctors(), queryFn: adminApi.listDoctors, staleTime: 60_000 });
  const sender = (by: string) => by.startsWith('system:') ? 'Found by an automatic check'
    : `Sent by ${doctors?.find(d => String(d.id) === by)?.name ?? `doctor ${by}`}`;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'data-requests'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'food'] });
  };
  const approve = useMutation({
    mutationFn: (id: number) => adminApi.reviewDataRequest(id, { action: 'approve' }),
    onSuccess: ({ applied }) => {
      refresh();
      // The server only changes nutrition values by itself
      if (applied) toast.success('Correction approved. The dish is updated.');
      else toast.info('Correction approved. It has no value to fill in, so the dish still needs changing by hand.');
    },
    onError: err => toast.error(apiError(err, 'The correction was not approved. Please try again.')),
  });
  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason?: string }) => adminApi.reviewDataRequest(id, { action: 'reject', admin_reason: reason }),
    onSuccess: () => { refresh(); setRejecting(null); toast.success('Correction rejected'); },
    onError: err => toast.error(apiError(err, 'The correction was not rejected. Please try again.')),
  });

  const n = tab === 'pending' ? requests?.length : undefined;

  return (
    <>
      <PageHead title={n === undefined ? 'Corrections' : n === 0 ? 'No corrections to check' : `${plural(n, 'correction')} to check`}
        sub="Dishes with a value that looks wrong. Approving a new value changes the dish."
        tabs={<Tabs label="Corrections" options={[['pending', 'To check'], ['approved', 'Approved'], ['rejected', 'Rejected']]} value={tab} onChange={setTab} />} />
      <div className="work"><div className="wide">
        {isLoading ? <Loading what="Loading corrections" />
          : isError || !requests ? <Problem onRetry={refetch}>Could not load corrections</Problem>
          : requests.length === 0 ? <Empty title={tab === 'pending' ? 'Nothing to check' : `No ${tab} corrections`}>{tab === 'pending' && 'When a doctor reports a dish, it appears here.'}</Empty>
          : (
            <ul className="lines">
              {requests.map(r => {
                const suggested = r.new_value?.suggested ?? r.new_value?.cal_per_serving;
                return (
                  <li className="row" key={r.id}>
                    <div>
                      <b>{r.target?.recipe_name ?? `Dish ${r.target_id}`}</b>
                      <p className="said">{r.proposal_reason}</p>
                      <div className="why">
                        <span>About: {fieldName(r.field_changed)}</span>
                        {r.target && <span>{kcal(r.target.cal_per_serving)} kcal now</span>}
                        {suggested != null && <b>Suggested: {String(suggested)}</b>}
                        {r.target && !r.target.is_verified && <span className="muted">Not checked yet, so plans do not use it</span>}
                      </div>
                      <p className="muted">{sender(r.proposed_by)}{r.created_at && ` on ${dateLabel(r.created_at)}`}</p>
                    </div>
                    {tab === 'pending' ? (
                      <div className="acts">
                        <Button variant="danger" disabled={approve.isPending} aria-label={`Reject the correction of ${r.target?.recipe_name ?? 'this dish'}`} onClick={() => setRejecting(r)}>Reject</Button>
                        <Button variant="primary" disabled={approve.isPending} busy={approve.isPending && approve.variables === r.id}
                          aria-label={`Approve the correction of ${r.target?.recipe_name ?? 'this dish'}`} onClick={() => approve.mutate(r.id)}>Approve</Button>
                      </div>
                    ) : r.status === 'approved' ? <Done>Approved</Done> : <span className="muted">Rejected</span>}
                  </li>
                );
              })}
            </ul>
          )}
      </div></div>
      {rejecting && (
        <RejectDialog title="Reject this correction?" about={`${rejecting.target?.recipe_name ?? 'The dish'} stays as it is.`} busy={reject.isPending}
          onReject={reason => reject.mutate({ id: rejecting.id, reason })} onClose={() => setRejecting(null)} />
      )}
    </>
  );
}
