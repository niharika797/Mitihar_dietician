import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { adminApi, AdminPatientView } from '../../../lib/adminApi';
import { apiError } from '../../../lib/apiError';
import { aqk } from '../../../lib/queryKeys';
import { PageHead } from '../../components/layout/PageHead';
import { AccessLeft, Empty, Loading, Pager, Problem, SearchInput } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { accessDays, dateLabel, plural } from '../../lib/labels';

const PAGE_SIZE = 15;

export function AdminPatients() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ search: '', page: 1 });
  const [erasing, setErasing] = useState<AdminPatientView | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQuery({ search, page: 1 }), 350);
    return () => clearTimeout(t);
  }, [search]);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: aqk.patients(query.page, query.search),
    queryFn: () => adminApi.listPatients(query.page, query.search),
    placeholderData: prev => prev,
  });
  const { data: doctors } = useQuery({ queryKey: aqk.doctors(), queryFn: adminApi.listDoctors, staleTime: 60_000 });
  const doctorName = (id: number | null) =>
    id === null ? <span className="muted">No doctor</span> : doctors?.find(d => d.id === id)?.name ?? `Doctor ${id}`;

  const erase = useMutation({
    mutationFn: (id: number) => adminApi.erasePatient(id),
    onSuccess: () => {
      setErasing(null);
      queryClient.invalidateQueries({ queryKey: ['admin', 'patients'] });
      queryClient.invalidateQueries({ queryKey: aqk.stats() });
      toast.success('Patient data erased');
    },
  });
  const close = () => { if (!erase.isPending) { setErasing(null); erase.reset(); } };
  const patients = data?.patients ?? [];

  return (
    <>
      <PageHead title={data && !query.search ? plural(data.total, 'patient') : 'Patients'} sub="Everyone with an account, and the doctor who looks after them." />
      <div className="work"><div className="wide">
        <div className="bar"><SearchInput label="Find a patient" value={search} onChange={setSearch} busy={isFetching && !isLoading} /></div>
        {isLoading ? <Loading what="Loading patients" />
          : isError ? <Problem onRetry={refetch}>Could not load patients</Problem>
          : patients.length === 0 ? <Empty title={query.search ? 'No patient matches' : 'No patients yet'} />
          : (
            <table className="tbl fold dense">
              <caption className="sr">Patients</caption>
              <thead><tr>
                {['Patient', 'Doctor', 'Access left', 'Patient ID', 'BMI', 'Joined'].map(h => <th key={h} scope="col" className={h === 'BMI' ? 'num' : undefined}>{h}</th>)}
                <th scope="col"><span className="sr">Action</span></th>
              </tr></thead>
              <tbody>
                {patients.map(p => (
                  <tr key={p.id}>
                    <th scope="row"><span className="name">{p.name}</span><div className="muted">{p.email}</div></th>
                    <td data-l="Doctor">{doctorName(p.doctor_id)}</td>
                    <td data-l="Access left"><AccessLeft days={accessDays(p)} /></td>
                    <td data-l="Patient ID">{p.token_1 ? <span className="code">{p.token_1}</span> : <span className="muted">None yet</span>}</td>
                    <td data-l="BMI" className="num">{p.bmi?.toFixed(1) ?? <span className="muted">Not given</span>}</td>
                    <td data-l="Joined">{dateLabel(p.created_at)}</td>
                    <td className="num full"><Button size="sm" variant="danger" aria-label={`Erase ${p.name}`} onClick={() => setErasing(p)}>Erase</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        {data && <Pager page={query.page} pageSize={PAGE_SIZE} count={patients.length} total={data.total} onPage={page => setQuery(q => ({ ...q, page }))} />}
      </div></div>

      {erasing && (
        <Modal alert title="Erase this patient's data?" description={`${erasing.name}, account number ${erasing.id}. This cannot be undone.`} onClose={close}
          footer={<>
            <Button variant="outline" disabled={erase.isPending} onClick={close}>Cancel</Button>
            <Button variant="destructive" busy={erase.isPending} onClick={() => erase.mutate(erasing.id)}>Erase data</Button>
          </>}>
          <ul className="bullets">
            <li>The name and email are replaced, so nobody can tell who it was</li>
            <li>Food logs, progress and notes are deleted</li>
            <li>Diet plans are removed</li>
            <li>The email can be used for a new account</li>
          </ul>
          {erase.isError && <p className="err" role="alert">{apiError(erase.error, 'Nothing was erased. Please try again.')}</p>}
        </Modal>
      )}
    </>
  );
}
