import React, { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { adminApi } from '../../../lib/adminApi';
import { apiError } from '../../../lib/apiError';
import apiClient from '../../../lib/axios';
import { aqk } from '../../../lib/queryKeys';
import { PageHead, Tabs } from '../../components/layout/PageHead';
import { Empty, Loading, Pick, Problem } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { dateLabel, plural, rupees } from '../../lib/labels';

interface Consultations {
  month: string;
  total_consultations_this_month: number;
  total_revenue: number;
  total_royalty: number;
  per_doctor: {
    doctor_id: number; doctor_name: string; doctor_email: string; patient_count: number;
    consultations_this_month: number; revenue_generated: number; platform_royalty: number;
  }[];
}
interface AnnualStats {
  financial_year?: string;
  year?: number;
  ytd_consultations: number;
  ytd_revenue: number;
  // The names are older than the rates: the server now sends 2% and 0.67%
  royalty_pool_6pct: number;
  royalty_per_member_2pct: number;
}
interface Renewal {
  patient_id: number;
  patient_name: string;
  patient_email: string;
  doctor_name: string | null;
  token_1: string | null;
  token_1_expiry: string | null;
  renewal_requested_at: string | null;
}

export const useConsultations = () => useQuery({
  queryKey: aqk.consultations(),
  queryFn: () => apiClient.get<Consultations>('/admin/consultations').then(r => r.data),
  staleTime: 60_000,
});
const useDoctors = () => useQuery({ queryKey: aqk.doctors(), queryFn: adminApi.listDoctors, staleTime: 60_000 });

const TABS = [['visits', 'Visits'], ['codes', 'Doctor codes'], ['renewals', 'Renewals']] as const;

export function AdminBilling() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(([id]) => id === params.get('tab'))?.[0] ?? 'visits';
  return (
    <>
      <PageHead title="Visits and codes" sub="What clinics billed, the codes that let patients join, and requests for more time."
        tabs={<Tabs label="Visits and codes" options={TABS} value={tab} onChange={t => setParams({ tab: t }, { replace: true })} />} />
      <div className="work"><div className="wide">
        {tab === 'visits' && <Visits />}
        {tab === 'codes' && <Codes />}
        {tab === 'renewals' && <Renewals />}
      </div></div>
    </>
  );
}

function Figures({ title, rows }: { title: string; rows: [string, React.ReactNode][] }) {
  return (
    <section>
      <h2>{title}</h2>
      <dl className="kv">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
}

function Visits() {
  const { data, isLoading, isError, refetch } = useConsultations();
  const { data: year } = useQuery({
    queryKey: aqk.annualStats(),
    queryFn: () => apiClient.get<AnnualStats>('/admin/consultations/annual').then(r => r.data),
    staleTime: 60_000,
  });
  if (isLoading) return <Loading what="Loading visits" />;
  if (isError || !data) return <Problem onRetry={refetch}>Could not load the visits</Problem>;
  return (
    <div className="stack">
      <div className="split" style={{ paddingTop: 0 }}>
        <Figures title="This month" rows={[
          ['Charged visits', data.total_consultations_this_month],
          ['Billed', rupees(data.total_revenue)],
          ['Platform share, 2%', rupees(data.total_royalty)],
        ]} />
        {year && (
          <Figures title={`Financial year ${(year.financial_year ?? String(year.year)).replace(/^FY /, '')}`} rows={[
            ['Charged visits', year.ytd_consultations.toLocaleString('en-IN')],
            ['Billed', rupees(year.ytd_revenue)],
            ['Platform share, 2%', rupees(year.royalty_pool_6pct)],
            ['For each member, 0.67%', rupees(year.royalty_per_member_2pct)],
          ]} />
        )}
      </div>
      <section>
        <h2>Each doctor this month</h2>
        <p className="muted">Active doctors only.</p>
        {data.per_doctor.length === 0 ? <p className="empty">No active doctors yet.</p> : (
          <table className="tbl fold dense">
            <caption className="sr">Visits of each doctor in {data.month}</caption>
            <thead><tr>
              <th scope="col">Doctor</th>
              {['Patients', 'Charged visits', 'Billed', 'Platform share'].map(h => <th key={h} scope="col" className="num">{h}</th>)}
            </tr></thead>
            <tbody>
              {data.per_doctor.map(d => (
                <tr key={d.doctor_id}>
                  <th scope="row"><span className="name">{d.doctor_name}</span><div className="muted">{d.doctor_email}</div></th>
                  <td data-l="Patients" className="num">{d.patient_count}</td>
                  <td data-l="Charged visits" className="num">{d.consultations_this_month}</td>
                  <td data-l="Billed" className="num">{rupees(d.revenue_generated)}</td>
                  <td data-l="Platform share" className="num">{rupees(d.platform_royalty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Codes() {
  const queryClient = useQueryClient();
  const { data: doctors = [] } = useDoctors();
  const [doctorId, setDoctorId] = useState(0);   // 0 = not chosen
  const [count, setCount] = useState(10);
  const [days, setDays] = useState(30);
  const [shown, setShown] = useState(100);

  const { data: codes = [], isLoading, isError, refetch } = useQuery({
    queryKey: aqk.codes(), queryFn: () => adminApi.listCodes(), staleTime: 30_000,
  });
  const make = useMutation({
    mutationFn: adminApi.generateCodes,
    onSuccess: made => {
      queryClient.invalidateQueries({ queryKey: aqk.codes() });
      toast.success(`${plural(made.length, 'code')} made`);
      setDoctorId(0);
    },
    onError: err => toast.error(apiError(err, 'No codes were made. Please try again.')),
  });
  const now = Date.now();

  return (
    <div className="stack">
      <section>
        <h2>Make doctor codes</h2>
        <p className="muted">A doctor gives one code to each new patient. The code connects the patient to that doctor.</p>
        <div className="bar">
          <Pick label="Doctor" value={doctorId} onChange={setDoctorId}
            options={[[0, 'Choose a doctor'], ...doctors.filter(d => d.is_active).map(d => [d.id, d.name] as const)]} />
          <Pick label="Number of codes" value={count} onChange={setCount} options={[5, 10, 15, 20, 25, 50].map(n => [n, String(n)] as const)} />
          <Pick label="Valid for" value={days} onChange={setDays} options={[7, 14, 30, 60, 90].map(n => [n, `${n} days`] as const)} />
          <Button variant="primary" busy={make.isPending} disabled={!doctorId}
            onClick={() => make.mutate({ doctor_id: doctorId, count, expires_in_days: days })}>Make codes</Button>
        </div>
      </section>
      <section>
        <h2>{isLoading || isError ? 'All codes' : plural(codes.length, 'code')}</h2>
        {isLoading ? <Loading what="Loading codes" />
          : isError ? <Problem onRetry={refetch}>Could not load the codes</Problem>
          : codes.length === 0 ? <p className="empty">No codes yet.</p>
          : (
            <table className="tbl fold dense">
              <caption className="sr">All codes</caption>
              <thead><tr>{['Code', 'Doctor', 'Status', 'Valid until', 'Made'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {codes.slice(0, shown).map(c => (
                  <tr key={c.id}>
                    <th scope="row" className="code">{c.code}</th>
                    <td data-l="Doctor">{doctors.find(d => d.id === c.doctor_id)?.name ?? `Doctor ${c.doctor_id}`}</td>
                    <td data-l="Status">
                      {c.is_used ? <span className="muted">{c.used_by_patient_id ? `Used by patient ${c.used_by_patient_id}` : 'Used'}</span>
                        : c.expires_at && new Date(c.expires_at).getTime() < now ? <span className="muted">Ended</span> : 'Ready'}
                    </td>
                    <td data-l="Valid until">{dateLabel(c.expires_at) || 'No end date'}</td>
                    <td data-l="Made">{dateLabel(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        {codes.length > shown && <div className="tight"><Button onClick={() => setShown(n => n + 100)}>Show more ({codes.length - shown} left)</Button></div>}
      </section>
    </div>
  );
}

function Renewals() {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<Renewal | null>(null);
  const { data: renewals = [], isLoading, isError, refetch } = useQuery({
    queryKey: aqk.renewals(),
    queryFn: () => apiClient.get<Renewal[]>('/admin/renewals').then(r => r.data),
    staleTime: 30_000,
  });
  const approve = useMutation({
    mutationFn: (patientId: number) => apiClient.post(`/admin/renewals/${patientId}/override-approve`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: aqk.renewals() });
      queryClient.invalidateQueries({ queryKey: aqk.stats() });
      toast.success('Renewal approved');
    },
    onError: err => toast.error(apiError(err, 'The renewal was not approved. Please try again.')),
  });

  if (isLoading) return <Loading what="Loading renewals" />;
  if (isError) return <Problem onRetry={refetch}>Could not load renewals</Problem>;
  if (renewals.length === 0) return <Empty title="No renewals waiting">When a patient asks for more time, it appears here and with their doctor.</Empty>;
  return (
    <section style={{ paddingTop: 34 }}>
      <h2>{plural(renewals.length, 'renewal')} to approve</h2>
      <p className="muted">Doctors usually approve these. You can do it for them.</p>
      <table className="tbl fold dense">
        <caption className="sr">Renewals to approve</caption>
        <thead><tr>
          {['Patient', 'Doctor', 'Patient ID', 'Access ends', 'Asked on'].map(h => <th key={h} scope="col">{h}</th>)}
          <th scope="col"><span className="sr">Action</span></th>
        </tr></thead>
        <tbody>
          {renewals.map(r => (
            <tr key={r.patient_id}>
              <th scope="row"><span className="name">{r.patient_name}</span><div className="muted">{r.patient_email}</div></th>
              <td data-l="Doctor">{r.doctor_name ?? <span className="muted">No doctor</span>}</td>
              <td data-l="Patient ID">{r.token_1 ? <span className="code">{r.token_1}</span> : <span className="muted">None yet</span>}</td>
              <td data-l="Access ends">{dateLabel(r.token_1_expiry) || <span className="muted">Not started</span>}</td>
              <td data-l="Asked on">{dateLabel(r.renewal_requested_at) || <span className="muted">Not known</span>}</td>
              <td className="num full">
                <Button disabled={approve.isPending} busy={approve.isPending && approve.variables === r.patient_id}
                  aria-label={`Approve ${r.patient_name}'s renewal`} onClick={() => setConfirming(r)}>Approve renewal</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ConfirmDialog
        open={confirming !== null}
        title="Approve this renewal?"
        description={`${confirming?.patient_name} gets another period of access. You are doing this in place of their doctor.`}
        confirmLabel="Approve"
        onConfirm={() => { approve.mutate(confirming!.patient_id); setConfirming(null); }}
        onCancel={() => setConfirming(null)}
      />
    </section>
  );
}
