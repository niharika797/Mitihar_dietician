import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { doctorApi, PatientSummary, WaitingFor } from '../../../lib/doctorApi';
import { qk } from '../../../lib/queryKeys';
import { PageHead } from '../../components/layout/PageHead';
import { AccessLeft, DietMark, Done, Empty, Flag, Loading, Pager, Problem, SearchInput, Segmented } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ageFrom, agoLabel, cap, daysLeft, daysSince, firstName, listWords, plural } from '../../lib/labels';

const PAGE_SIZE = 10;

export function Patients() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState<'all' | WaitingFor>('all');
  const [page, setPage] = useState(1);
  const [confirming, setConfirming] = useState<PatientSummary | 'all' | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => { setDebouncedSearch(search); setPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const waitingFor = filter === 'all' ? undefined : filter;
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: qk.patients(page, debouncedSearch, waitingFor),
    queryFn: () => doctorApi.listPatients(page, debouncedSearch, waitingFor),
    placeholderData: (prev) => prev,
  });

  const { data: pendingRenewals = [] } = useQuery({
    queryKey: qk.pendingRenewals(),
    queryFn: doctorApi.getPendingRenewals,
    staleTime: 30_000,
  });
  const { data: approvals } = useQuery({
    queryKey: qk.pendingApprovals(),
    queryFn: doctorApi.getPendingApprovals,
    staleTime: 30_000,
  });
  const plansWaiting = approvals?.pending.length ?? 0;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['doctor', 'patients'] });
    queryClient.invalidateQueries({ queryKey: qk.pendingRenewals() });
    queryClient.invalidateQueries({ queryKey: qk.dashboard() });
  };
  const approveMut = useMutation({
    mutationFn: (patientId: number) => doctorApi.approveRenewal(patientId),
    onSuccess: () => { refresh(); toast.success('Renewal approved'); },
    onError: () => toast.error('The renewal was not approved. Please try again.'),
  });
  const approveAllMut = useMutation({
    mutationFn: doctorApi.approveAllRenewals,
    onSuccess: result => { refresh(); toast.success(`${plural(result.approved_count, 'renewal')} approved`); },
    onError: () => toast.error('The renewals were not approved. Please try again.'),
  });

  const asked = pendingRenewals.length;
  let title = 'Your patients', sub: string | undefined, action: React.ReactNode;
  if (asked > 0) {
    title = asked <= 3
      ? `${listWords(pendingRenewals.map(p => firstName(p.patient_name)))} ${asked === 1 ? 'has' : 'have'} asked to renew`
      : `${asked} patients have asked to renew`;
    sub = 'A renewal gives the patient another period of access to their plan.';
    action = (
      <Button variant="lime" busy={approveAllMut.isPending} onClick={() => setConfirming('all')}>
        {asked === 1 ? 'Approve renewal' : asked === 2 ? 'Approve both renewals' : `Approve all ${asked} renewals`}
      </Button>
    );
  } else if (plansWaiting > 0) {
    title = `${plural(plansWaiting, 'plan')} ${plansWaiting === 1 ? 'is' : 'are'} waiting for your approval`;
    sub = 'Patients see their meals only after you approve the week.';
    action = filter !== 'plan' && <Button variant="lime" onClick={() => { setFilter('plan'); setPage(1); }}>Show waiting plans</Button>;
  } else if (data) {
    sub = 'No plan or renewal is waiting for you.';
  }

  return (
    <>
      <PageHead title={title} sub={sub} action={action} tour="tour-patients" />
      <div className="work"><div className="wide">
        <div className="bar">
          <SearchInput label="Find a patient by name or email" value={search} onChange={setSearch} busy={isFetching && !isLoading} />
          <Segmented label="Show" value={filter} onChange={v => { setFilter(v); setPage(1); }}
            options={[['all', 'All'], ['plan', 'Plan waiting'], ['renewal', 'Asked to renew']]} />
          {data && <span className="muted end">{plural(data.total, 'patient')}</span>}
        </div>

        {isLoading ? <Loading what="Loading patients" />
          : isError || !data ? <Problem onRetry={refetch}>Could not load your patients</Problem>
          : data.patients.length === 0 ? (
            debouncedSearch || waitingFor
              ? <Empty title="No patient matches">Clear the search or choose All.</Empty>
              : <Empty title="No patients yet">Accept a request, or give a patient one of your doctor codes from Settings.</Empty>
          ) : (
            <table className="tbl fold">
              <caption className="sr">Patients</caption>
              <thead><tr>
                {['Patient', 'Condition', 'Diet', 'Allergy', 'Access left', 'Last food log', 'Plan'].map(h => <th key={h} scope="col">{h}</th>)}
                <th scope="col"><span className="sr">Action</span></th>
              </tr></thead>
              <tbody>
                {data.patients.map(p => (
                  <PatientRow key={p.id} patient={p} onApprove={() => setConfirming(p)}
                    approving={approveMut.isPending && approveMut.variables === p.id} />
                ))}
              </tbody>
            </table>
          )}
        {data && <Pager page={page} pageSize={PAGE_SIZE} count={data.patients.length} total={data.total} onPage={setPage} />}
      </div></div>

      <ConfirmDialog
        open={confirming !== null}
        title={confirming === 'all' && asked > 1 ? `Approve all ${asked} renewals?` : 'Approve this renewal?'}
        description={confirming === 'all' && asked > 1
          ? 'Every patient who asked gets another period of access.'
          : `${confirming === 'all' ? pendingRenewals[0]?.patient_name : confirming?.name} gets another period of access.`}
        confirmLabel="Approve"
        onConfirm={() => {
          if (confirming === 'all') approveAllMut.mutate();
          else if (confirming) approveMut.mutate(confirming.id);
          setConfirming(null);
        }}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}

/** Allergies and conditions are what the patient typed, so an empty list means "none reported", not "safe". */
const reported = (list: string[]) => (list.length ? cap(list.join(', ')) : null);

function PatientRow({ patient: p, onApprove, approving }: { patient: PatientSummary; onApprove: () => void; approving: boolean }) {
  const to = `/doctor/patients/${p.id}`;
  const age = ageFrom(p.date_of_birth);
  const allergies = reported(p.food_allergies);
  const left = p.token_1_active ? daysLeft(p.token_1_expiry) : p.token_1_expiry ? 0 : null;
  const quiet = !p.last_food_log || daysSince(p.last_food_log) >= 7;
  return (
    <tr>
      <th scope="row"><Link className="name" to={to}>{p.name}</Link>{age !== null && <div className="muted">Age {age}</div>}</th>
      <td data-l="Condition">{p.health_condition || reported(p.medical_conditions) || <span className="muted">None reported</span>}</td>
      <td data-l="Diet"><DietMark diet={p.diet_type} /></td>
      <td data-l="Allergy">{allergies ? <b className="strong">{allergies}</b> : <span className="muted">None reported</span>}</td>
      <td data-l="Access left"><AccessLeft days={left} /></td>
      <td data-l="Last food log">
        {!p.last_food_log ? <span className="muted">Never</span>
          : quiet ? <Flag>{cap(agoLabel(p.last_food_log))}</Flag> : cap(agoLabel(p.last_food_log))}
      </td>
      <td data-l="Plan">
        {p.plan_status === 'draft' ? <Flag>Waiting</Flag>
          : p.plan_status === 'approved' ? <Done>Approved</Done> : <span className="muted">No plan</span>}
      </td>
      <td className="num full">
        <div className="acts">
          {p.renewal_requested && <Button busy={approving} onClick={onApprove} aria-label={`Approve renewal for ${p.name}`}>Approve renewal</Button>}
          {p.plan_status === 'draft'
            ? <Button asChild><Link to={`${to}?tab=plan`}>Review plan</Link></Button>
            : !p.renewal_requested && <Button asChild><Link to={to} aria-label={`Open ${p.name}`}>Open</Link></Button>}
        </div>
      </td>
    </tr>
  );
}
