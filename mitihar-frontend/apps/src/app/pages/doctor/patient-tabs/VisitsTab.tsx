import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { doctorApi, FLAG_VISIT_REASONS, FlagVisitReason } from '../../../../lib/doctorApi';
import { apiError } from '../../../../lib/apiError';
import { qk } from '../../../../lib/queryKeys';
import { Done, Field, Flag, Loading, Problem } from '../../../components/ui/bits';
import { Button } from '../../../components/ui/Button';
import { dateLabel, firstName, plural } from '../../../lib/labels';

export function VisitsTab({ patientId, patientName }: { patientId: number; patientName: string }) {
  const queryClient = useQueryClient();
  const first = firstName(patientName);
  const [code, setCode] = useState('');
  const [reason, setReason] = useState<FlagVisitReason>('phone_not_present');
  const [other, setOther] = useState('');

  const { data: visits = [], isLoading, isError, refetch } = useQuery({
    queryKey: qk.patientVisits(patientId),
    queryFn: () => doctorApi.getPatientVisits(patientId),
    staleTime: 30_000,
  });
  const { data: flagged = [] } = useQuery({
    queryKey: qk.patientFlaggedVisits(patientId),
    queryFn: () => doctorApi.getFlaggedVisits({ patientId }),
    staleTime: 30_000,
  });

  const record = useMutation({
    mutationFn: () => doctorApi.recordVisit(patientId, code.trim()),
    onSuccess: res => {
      queryClient.invalidateQueries({ queryKey: qk.patientVisits(patientId) });
      setCode('');
      // The server's own words: the charge amount lives in one place, there
      if (res.charged) toast.success(res.message);
      else toast.info(res.message);
    },
    onError: err => toast.error(apiError(err, 'The visit was not recorded. Please try again.')),
  });
  const ask = useMutation({
    mutationFn: () => doctorApi.flagVisit(patientId, reason, other),
    onSuccess: res => {
      setOther('');
      setReason('phone_not_present');
      queryClient.invalidateQueries({ queryKey: qk.patientVisits(patientId) });
      queryClient.invalidateQueries({ queryKey: qk.patientFlaggedVisits(patientId) });
      toast.success(res.message);
    },
    onError: err => toast.error(apiError(err, 'The request was not sent. Please try again.')),
  });

  // The newest period comes first
  const current = visits[0] && new Date(visits[0].cycle_expiry).getTime() > Date.now() ? visits[0] : null;

  return (
    <div className="stack">
      <div className="split" style={{ paddingTop: 0 }}>
        <section>
          <h2>Record a visit</h2>
          <form className="form" style={{ marginTop: 12 }} onSubmit={e => { e.preventDefault(); if (code.trim().length >= 5) record.mutate(); }}>
            <Field id="visit-code" label="Visit code" hint={`${first} finds it in the phone app.`}>
              <input id="visit-code" className="inp code" value={code} autoComplete="off" onChange={e => setCode(e.target.value)} />
            </Field>
            {/* The server needs 5 characters or more */}
            <div><Button type="submit" variant="primary" busy={record.isPending} disabled={code.trim().length < 5}>Record visit</Button></div>
            {record.data && <p role="status">{record.data.charged ? <Done>{record.data.message}</Done> : record.data.message}</p>}
          </form>
        </section>
        <section>
          <h2>No code to show?</h2>
          <form className="form" style={{ marginTop: 12 }} onSubmit={e => { e.preventDefault(); ask.mutate(); }}>
            <Field id="flag-reason" label="Reason" hint={`${first} sees the reason and confirms the visit in the phone app. Nothing is charged before that.`}>
              <select id="flag-reason" className="inp" value={reason} onChange={e => setReason(e.target.value as FlagVisitReason)}>
                {FLAG_VISIT_REASONS.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
              </select>
            </Field>
            {reason === 'other' && (
              <Field id="flag-other" label="What happened?">
                <input id="flag-other" className="inp" value={other} maxLength={1000} onChange={e => setOther(e.target.value)} />
              </Field>
            )}
            <div><Button type="submit" busy={ask.isPending} disabled={reason === 'other' && !other.trim()}>Ask {first} to confirm</Button></div>
          </form>
        </section>
      </div>

      {flagged.length > 0 && (
        <section>
          <h2>Visits without a code</h2>
          <p className="muted">Only a confirmed visit is charged.</p>
          <table className="tbl fold dense">
            <caption className="sr">Visits without a code</caption>
            <thead><tr>{['Visit', 'Reason', 'Answer', 'Answered on'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>
              {flagged.map(f => (
                <tr key={f.id}>
                  <th scope="row" className="strong">{dateLabel(f.visit_date)}</th>
                  <td data-l="Reason">{f.reason_label}{f.doctor_note && <div className="muted">{f.doctor_note}</div>}</td>
                  <td data-l="Answer">{f.status === 'approved' ? <Done>Confirmed</Done> : f.status === 'rejected' ? <Flag red>Denied</Flag> : <Flag>Waiting</Flag>}</td>
                  <td data-l="Answered on">{dateLabel(f.responded_at) || <span className="muted">Not yet</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <h2>Visit periods</h2>
        <p className="muted">
          {isLoading || isError ? ''
            : current ? `The current period ends on ${dateLabel(current.cycle_expiry)}. ${plural(current.visit_counter, 'visit')} charged so far.`
            : `There is no open period. One starts when ${first} has access.`}
        </p>
        {isLoading ? <Loading what="Loading visits" />
          : isError ? <Problem onRetry={refetch}>Could not load the visits</Problem>
          : visits.length > 0 && (
            <table className="tbl fold dense">
              <caption className="sr">Visit periods</caption>
              <thead><tr>
                <th scope="col">Started</th><th scope="col">Ends</th><th scope="col">Last charged</th><th scope="col" className="num">Visits charged</th>
              </tr></thead>
              <tbody>
                {visits.map(v => (
                  <tr key={v.id}>
                    <th scope="row">{dateLabel(v.cycle_start)}</th>
                    <td data-l="Ends">{dateLabel(v.cycle_expiry)}</td>
                    <td data-l="Last charged">{dateLabel(v.last_charged_at) || <span className="muted">Never</span>}</td>
                    <td data-l="Visits charged" className="num">{v.visit_counter}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </section>
    </div>
  );
}
