import React from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { adminApi } from '../../../lib/adminApi';
import { aqk } from '../../../lib/queryKeys';
import { PageHead, Today } from '../../components/layout/PageHead';
import { Loading, Meter, Problem } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { listWords, plural, rupees } from '../../lib/labels';
import { useConsultations } from './Billing';

export function AdminOverview() {
  const stats = useQuery({ queryKey: aqk.stats(), queryFn: adminApi.getStats, staleTime: 60_000 });
  const doctors = useQuery({ queryKey: aqk.doctors(), queryFn: adminApi.listDoctors, staleTime: 60_000 });
  const { data: food = [] } = useQuery({ queryKey: aqk.pendingFood(), queryFn: adminApi.listPendingFood, staleTime: 60_000 });
  const { data: corrections = [] } = useQuery({
    queryKey: ['admin', 'data-requests', 'pending'],
    queryFn: () => adminApi.listDataRequests({ status: 'pending' }),
    staleTime: 60_000,
  });
  const { data: month } = useConsultations();

  if (stats.isLoading || doctors.isLoading) return <><PageHead big title="Overview" /><Loading what="Loading the overview" /></>;
  if (!stats.data || !doctors.data) {
    return <><PageHead big title="Overview" /><Problem onRetry={() => { stats.refetch(); doctors.refetch(); }}>Could not load the overview</Problem></>;
  }

  const s = stats.data;
  const active = doctors.data.filter(d => d.is_active);
  const blocked = doctors.data.filter(d => !d.is_active && (d.patient_count ?? 0) > 0);
  const stuck = blocked.reduce((n, d) => n + (d.patient_count ?? 0), 0);
  const most = [...active].filter(d => (d.patient_count ?? 0) > 0).sort((a, b) => (b.patient_count ?? 0) - (a.patient_count ?? 0)).slice(0, 5);

  const waiting = [
    {
      n: stuck, key: 'stuck', title: `${plural(stuck, 'patient')} ${stuck === 1 ? 'is' : 'are'} stuck`, row: 'Patients of an inactive doctor',
      about: `${listWords(blocked.map(d => d.name))} ${blocked.length === 1 ? 'is' : 'are'} inactive, but still ${blocked.length === 1 ? 'has' : 'have'} patients. Nobody can approve their plans.`,
      to: '/admin/doctors', button: blocked.length === 1 ? 'See the doctor' : 'See the doctors',
    },
    {
      n: s.pending_renewals_count, key: 'renewals', title: `${plural(s.pending_renewals_count, 'renewal')} to approve`, row: 'Renewals to approve',
      about: 'Patients who asked for more time. Their doctors can approve them too.', to: '/admin/billing?tab=renewals', button: 'Review renewals',
    },
    {
      n: corrections.length, key: 'corrections', title: `${plural(corrections.length, 'correction')} to check`, row: 'Corrections to check',
      about: 'Dishes with a value that looks wrong.', to: '/admin/data-review', button: 'Check corrections',
    },
    {
      n: food.length, key: 'food', title: `${plural(food.length, 'dish', 'dishes')} to approve`, row: 'Dishes to approve',
      about: 'Sent by doctors, for every doctor to use.', to: '/admin/food-database', button: food.length === 1 ? 'Review the dish' : 'Review dishes',
    },
  ].filter(w => w.n > 0);
  const [top, ...rest] = waiting;

  return (
    <>
      <PageHead big title={top?.title ?? 'Nothing is waiting for you'}
        sub={top?.about ?? 'No renewal, correction or dish needs an answer.'}
        action={top && <Button variant="lime" asChild><Link to={top.to}>{top.button}</Link></Button>}
        aside={<Today facts={[
          ['Visits this month', s.total_consultations_this_month],
          ...(month ? [['Billed this month', rupees(month.total_revenue)], ['Platform share, 2%', rupees(month.total_royalty)]] as [string, string][] : []),
        ]} />} />
      <div className="work"><div className="wide cols">
        <section>
          <h2>{top ? 'Also waiting for you' : 'Waiting for you'}</h2>
          {rest.length === 0 ? <p className="empty">Nothing else is waiting.</p> : (
            <ul className="stuck">
              {rest.map(w => (
                <li className="row" key={w.key}>
                  <span className="count">{w.n}</span>
                  <div><b>{w.row}</b><div className="muted">{w.about}</div></div>
                  <div className="acts"><Button asChild><Link to={w.to}>{w.button}</Link></Button></div>
                </li>
              ))}
            </ul>
          )}
          <h2 className="next">Doctors with the most patients</h2>
          {most.length === 0 ? <p className="empty">No active doctor has patients yet.</p> : (
            <ul className="busy">
              {most.map(d => (
                <li className="row" key={d.id}>
                  <div><b>{d.name}</b></div>
                  <span className="muted">{[d.clinic_name, d.city].filter(Boolean).join(', ')}</span>
                  <div className="kbar"><span>{d.patient_count}</span><Meter value={d.patient_count ?? 0} max={most[0].patient_count ?? 1} /></div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="side">
          <section>
            <h2>Active now</h2>
            <ul>
              {([['Doctors', active.length, doctors.data.length], ['Patients', s.active_subscriptions, s.total_patients]] as const).map(([label, n, all]) => (
                <li className="row" key={label}>
                  <span>{label}</span>
                  <span><span className="val">{n.toLocaleString('en-IN')}</span> <span className="muted">of {all.toLocaleString('en-IN')}</span></span>
                  <Meter value={n} max={all} />
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2>Good to know</h2>
            <ul>
              <li className="row"><span>Access ends within 4 days</span><span className="val">{s.expiring_soon_count}</span></li>
              <li className="row"><span>Meal plans in use</span><span className="val">{s.total_plans_generated.toLocaleString('en-IN')}</span></li>
            </ul>
          </section>
        </div>
      </div></div>
    </>
  );
}
