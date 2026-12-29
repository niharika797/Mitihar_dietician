import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { doctorApi, PatientRequestDetail } from '../../../lib/doctorApi';
import { qk } from '../../../lib/queryKeys';
import { PageHead } from '../../components/layout/PageHead';
import { DietMark, Empty, Field, Loading, Problem } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Modal } from '../../components/ui/Modal';
import { ageFrom, agoLabel, cap, plural } from '../../lib/labels';

export function Requests() {
  const queryClient = useQueryClient();
  const [accepting, setAccepting] = useState<PatientRequestDetail | null>(null);
  const [rejecting, setRejecting] = useState<PatientRequestDetail | null>(null);
  const [note, setNote] = useState('');

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: qk.requests(),
    queryFn: doctorApi.listRequests,
  });
  const requests = (data ?? []).filter(r => r.status === 'pending');

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: qk.requests() });
    queryClient.invalidateQueries({ queryKey: qk.dashboard() });
    queryClient.invalidateQueries({ queryKey: ['doctor', 'patients'] });
    queryClient.invalidateQueries({ queryKey: ['doctor', 'all-patients'] });
  };
  const accept = useMutation({
    mutationFn: doctorApi.acceptRequest,
    onSuccess: () => { refresh(); toast.success('Request accepted'); },
    onError: () => toast.error('The request was not accepted. Please try again.'),
  });
  const reject = useMutation({
    mutationFn: ({ id, note }: { id: number; note?: string }) => doctorApi.rejectRequest(id, note),
    onSuccess: () => { refresh(); setRejecting(null); toast.success('Request rejected'); },
    onError: () => toast.error('The request was not rejected. Please try again.'),
  });
  const busy = accept.isPending || reject.isPending;

  return (
    <>
      <PageHead tour="tour-requests"
        title={!data ? 'Requests' : requests.length === 0 ? 'No new requests'
          : `${plural(requests.length, 'person', 'people')} ${requests.length === 1 ? 'wants' : 'want'} to be your ${requests.length === 1 ? 'patient' : 'patients'}`}
        sub="Accept someone and they join your patient list." />
      <div className="work"><div className="wide">
        {isLoading ? <Loading what="Loading requests" />
          : isError ? <Problem onRetry={refetch}>Could not load requests</Problem>
          : requests.length === 0 ? <Empty title="Nobody is waiting">New requests from patients appear here.</Empty>
          : (
            <table className="tbl fold">
              <caption className="sr">New requests</caption>
              <thead><tr>
                {['Name', 'Age', 'Gender', 'Condition', 'Diet', 'Allergy', 'Asked'].map(h => <th key={h} scope="col">{h}</th>)}
                <th scope="col"><span className="sr">Action</span></th>
              </tr></thead>
              <tbody>
                {requests.map(r => {
                  const p = r.patient;
                  return (
                    <tr key={r.id}>
                      <th scope="row"><span className="name">{p.name}</span><div className="muted">{p.email}</div></th>
                      <td data-l="Age">{ageFrom(p.date_of_birth) ?? <span className="muted">Not given</span>}</td>
                      <td data-l="Gender">{cap(p.gender ?? '') || <span className="muted">Not given</span>}</td>
                      <td data-l="Condition">{p.health_condition || cap(p.medical_conditions.join(', ')) || <span className="muted">None reported</span>}</td>
                      <td data-l="Diet"><DietMark diet={p.diet_type} /></td>
                      <td data-l="Allergy">{p.food_allergies.length ? <b className="strong">{cap(p.food_allergies.join(', '))}</b> : <span className="muted">None reported</span>}</td>
                      <td data-l="Asked">{cap(agoLabel(r.requested_at))}</td>
                      <td className="num full">
                        <div className="acts">
                          <Button variant="danger" disabled={busy} aria-label={`Reject ${p.name}`}
                            onClick={() => { setNote(''); setRejecting(r); }}>Reject</Button>
                          <Button variant="primary" disabled={busy} busy={accept.isPending && accept.variables === r.id}
                            aria-label={`Accept ${p.name}`} onClick={() => setAccepting(r)}>Accept</Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
      </div></div>

      <ConfirmDialog
        open={accepting !== null}
        title="Accept this request?"
        description={`${accepting?.patient.name} joins your patient list.`}
        confirmLabel="Accept"
        onConfirm={() => { accept.mutate(accepting!.id); setAccepting(null); }}
        onCancel={() => setAccepting(null)}
      />
      {rejecting && (
        <Modal
          alert
          title="Reject this request?"
          description={`${rejecting.patient.name} is told, and does not join your list.`}
          onClose={() => setRejecting(null)}
          footer={<>
            <Button variant="outline" onClick={() => setRejecting(null)}>Cancel</Button>
            <Button variant="destructive" busy={reject.isPending}
              onClick={() => reject.mutate({ id: rejecting.id, note: note.trim() || undefined })}>Reject</Button>
          </>}
        >
          <Field id="reject-note" label="Message to the patient (optional)">
            <input id="reject-note" className="inp" value={note} onChange={e => setNote(e.target.value)}
              placeholder="For example: I am not taking new patients now" />
          </Field>
        </Modal>
      )}
    </>
  );
}
