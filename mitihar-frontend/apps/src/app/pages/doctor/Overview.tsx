import React, { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { doctorApi, PatientSummary } from '../../../lib/doctorApi';
import { qk } from '../../../lib/queryKeys';
import { PageHead, Today } from '../../components/layout/PageHead';
import { Empty, Flag, Loading, Problem } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ageFrom, agoLabel, daysLeft, firstName, listWords, plural } from '../../lib/labels';
import { Need, rankNeeds } from '../../lib/needs';

const SHOWN = 6;

const accessText = (days: number) => (days <= 0 ? 'access has ended' : `${plural(days, 'day')} of access left`);
const lower = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));   // keeps PCOS

/** "42, type 2 diabetes, allergic to peanuts" from whatever is known. */
function about(p: PatientSummary | undefined) {
  if (!p) return '';
  const condition = p.health_condition || p.medical_conditions.join(', ');
  return [
    ageFrom(p.date_of_birth),
    condition && lower(condition),
    p.food_allergies.length > 0 && `allergic to ${listWords(p.food_allergies)}`,
  ].filter(Boolean).join(', ');
}

const reasons = (n: Need) => [
  n.plan && 'plan waiting for approval',
  n.renewal && 'asked to renew',
  n.daysLeft !== null && accessText(n.daysLeft),
  n.silent && 'no food log for a week',
].filter((x): x is string => !!x);

export function DoctorOverview() {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<{ kind: 'renewal' | 'request'; id: number; name: string } | null>(null);

  const dash = useQuery({ queryKey: qk.dashboard(), queryFn: doctorApi.getDashboard });
  const requests = useQuery({ queryKey: qk.requests(), queryFn: doctorApi.listRequests });
  const plans = useQuery({ queryKey: qk.pendingApprovals(), queryFn: doctorApi.getPendingApprovals });
  const renewals = useQuery({ queryKey: qk.pendingRenewals(), queryFn: doctorApi.getPendingRenewals });
  // Age, condition and allergies for the names. The page works without it.
  const { data: patients = [] } = useQuery({
    queryKey: ['doctor', 'all-patients'], queryFn: doctorApi.listAllPatients, staleTime: 2 * 60_000,
  });

  const accept = useMutation({
    mutationFn: doctorApi.acceptRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.requests() });
      queryClient.invalidateQueries({ queryKey: qk.dashboard() });
      queryClient.invalidateQueries({ queryKey: ['doctor', 'all-patients'] });
      queryClient.invalidateQueries({ queryKey: ['doctor', 'patients'] });
      toast.success('Request accepted');
    },
    onError: () => toast.error('The request was not accepted. Please try again.'),
  });
  const renew = useMutation({
    mutationFn: doctorApi.approveRenewal,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.pendingRenewals() });
      queryClient.invalidateQueries({ queryKey: qk.dashboard() });
      queryClient.invalidateQueries({ queryKey: ['doctor', 'patients'] });
      toast.success('Renewal approved');
    },
    onError: () => toast.error('The renewal was not approved. Please try again.'),
  });

  const waiting = [dash, plans, renewals];
  if (waiting.some(q => q.isLoading)) return <><PageHead big title="Overview" tour="tour-overview" /><Loading what="Loading your overview" /></>;
  if (!dash.data || !plans.data || !renewals.data) {
    return (
      <>
        <PageHead big title="Overview" tour="tour-overview" />
        <Problem onRetry={() => waiting.forEach(q => { if (q.isError) q.refetch(); })}>Could not load your overview</Problem>
      </>
    );
  }

  const needs = rankNeeds({
    plans: plans.data.pending,
    renewals: renewals.data,
    expiring: dash.data.expiring_soon.map(p => ({ ...p, daysLeft: daysLeft(p.token_1_expiry) ?? 0 })),
    inactive: dash.data.inactive_patients,
  });
  const [top, ...others] = needs;
  const rest = others.slice(0, SHOWN);
  const find = (id: number) => patients.find(p => p.id === id);
  const newRequests = (requests.data ?? []).filter(r => r.status === 'pending');

  let title = 'Nobody is waiting for you', sub: string | undefined = 'No plan or renewal is waiting, and everyone has logged food this week.', action: React.ReactNode;
  if (top) {
    const who = about(find(top.id));
    title = `Start with ${top.name}`;
    const why = listWords(reasons(top));
    sub = `${who ? `${who}. ` : ''}${why.charAt(0).toUpperCase()}${why.slice(1)}.`;
    action = top.plan
      ? <Button variant="lime" asChild><Link to={`/doctor/patients/${top.id}?tab=plan`}>Review {firstName(top.name)}'s plan</Link></Button>
      : top.renewal
        ? <Button variant="lime" busy={renew.isPending} onClick={() => setConfirming({ kind: 'renewal', id: top.id, name: top.name })}>Approve {firstName(top.name)}'s renewal</Button>
        : <Button variant="lime" asChild><Link to={`/doctor/patients/${top.id}`}>Open {firstName(top.name)}'s page</Link></Button>;
  } else if (dash.data.total_patients === 0) {
    title = 'Welcome to Mitihar';
    sub = 'Give a patient one of your doctor codes, and they join your list.';
    action = <Button variant="lime" asChild><Link to="/doctor/settings?tab=codes">See your doctor codes</Link></Button>;
  }

  return (
    <>
      <PageHead big title={title} sub={sub} action={action} tour="tour-overview" aside={
        <Today facts={[
          ['Active patients', dash.data.active_patients],
          ['Plans waiting for approval', plans.data.pending.length],
          ['New requests', dash.data.pending_requests],
        ]} />
      } />
      <div className="work"><div className="wide cols">
        <section>
          <h2>{top ? `Who needs you after ${firstName(top.name)}` : 'Who needs you'}</h2>
          {rest.length === 0 ? <p className="empty">Nobody else is waiting.</p> : (
            <ul className="people">
              {rest.map(n => (
                <li className="row" key={n.id}>
                  <div><b>{n.name}</b><div className="muted">{about(find(n.id))}</div></div>
                  <div className="why">
                    {n.plan && <Flag>Plan waiting for approval</Flag>}
                    {n.renewal && <span className="muted">Asked to renew</span>}
                    {n.daysLeft !== null && <Flag red={n.daysLeft <= 0}>{n.daysLeft <= 0 ? 'Access has ended' : accessText(n.daysLeft)}</Flag>}
                    {n.silent && (n.plan || n.renewal || n.daysLeft !== null
                      ? <span className="muted">No food log for a week</span> : <Flag>No food log for a week</Flag>)}
                  </div>
                  {n.plan
                    ? <Button asChild><Link to={`/doctor/patients/${n.id}?tab=plan`} aria-label={`Review ${n.name}'s plan`}>Review plan</Link></Button>
                    : n.renewal
                      ? <Button busy={renew.isPending && renew.variables === n.id} aria-label={`Approve ${n.name}'s renewal`}
                          onClick={() => setConfirming({ kind: 'renewal', id: n.id, name: n.name })}>Approve renewal</Button>
                      : <Button asChild><Link to={`/doctor/patients/${n.id}`} aria-label={`Open ${n.name}`}>Open patient</Link></Button>}
                </li>
              ))}
            </ul>
          )}
          {others.length > SHOWN && (
            <p className="note">{plural(others.length - SHOWN, 'more patient')} also {others.length - SHOWN === 1 ? 'needs' : 'need'} something. <Link className="name" to="/doctor/patients">See all patients</Link></p>
          )}
        </section>

        <section className="side">
          <h2>New requests</h2>
          {requests.isLoading ? <Loading what="Loading requests" />
            : requests.isError ? <Problem onRetry={requests.refetch}>Could not load requests</Problem>
            : newRequests.length === 0 ? <p className="empty">No new requests.</p>
            : (
              <ul>
                {newRequests.slice(0, 5).map(r => (
                  <li className="row" key={r.id}>
                    <div>
                      <b>{r.patient.name}</b>
                      <div className="muted">{[ageFrom(r.patient.date_of_birth), `asked ${agoLabel(r.requested_at)}`].filter(Boolean).join(', ')}</div>
                    </div>
                    <Button busy={accept.isPending && accept.variables === r.id} aria-label={`Accept ${r.patient.name}`}
                      onClick={() => setConfirming({ kind: 'request', id: r.id, name: r.patient.name })}>Accept</Button>
                  </li>
                ))}
              </ul>
            )}
          {newRequests.length > 0 && <p className="note"><Link className="name" to="/doctor/requests">See all requests</Link></p>}
        </section>
      </div></div>

      <ConfirmDialog
        open={confirming !== null}
        title={confirming?.kind === 'request' ? 'Accept this request?' : 'Approve this renewal?'}
        description={confirming?.kind === 'request'
          ? `${confirming.name} joins your patient list.`
          : `${confirming?.name} gets another period of access.`}
        confirmLabel={confirming?.kind === 'request' ? 'Accept' : 'Approve'}
        onConfirm={() => {
          if (confirming?.kind === 'request') accept.mutate(confirming.id);
          else if (confirming) renew.mutate(confirming.id);
          setConfirming(null);
        }}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}
