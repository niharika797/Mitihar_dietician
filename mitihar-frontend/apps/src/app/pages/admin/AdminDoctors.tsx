import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { adminApi, CreateDoctorBody, DoctorAdminView, UpdateDoctorBody } from '../../../lib/adminApi';
import { apiError } from '../../../lib/apiError';
import { aqk } from '../../../lib/queryKeys';
import { PageHead } from '../../components/layout/PageHead';
import { Empty, Field, Flag, Loading, Pager, Problem, SearchInput, Segmented } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Modal } from '../../components/ui/Modal';
import { listWords, plural } from '../../lib/labels';

const PAGE_SIZE = 10;
const FILTERS = [['all', 'All'], ['active', 'Active'], ['inactive', 'Inactive']] as const;

const ASK = {
  activate: {
    title: 'Activate this doctor?', button: 'Activate', done: 'Doctor activated',
    text: (d: DoctorAdminView) => `${d.name} can sign in again and look after their patients.`,
  },
  deactivate: {
    title: 'Deactivate this doctor?', button: 'Deactivate', done: 'Doctor deactivated',
    text: (d: DoctorAdminView) => `${d.name} is signed out and cannot sign in. Their patients stay with them, so nobody can approve plans for those patients until the doctor is active again.`,
  },
  delete: {
    title: 'Remove this doctor?', button: 'Remove', done: 'Doctor removed',
    text: (d: DoctorAdminView) => `${d.name} is signed out and cannot sign in. All their patients lose their doctor and their access, and this cannot be undone. The doctor stays in the list as inactive.`,
  },
};

export function AdminDoctors() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<typeof FILTERS[number][0]>('all');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<DoctorAdminView | 'new' | null>(null);
  const [asking, setAsking] = useState<{ action: keyof typeof ASK; doctor: DoctorAdminView } | null>(null);

  const { data: doctors = [], isLoading, isError, refetch } = useQuery({
    queryKey: aqk.doctors(), queryFn: adminApi.listDoctors, staleTime: 60_000,
  });
  const change = useMutation({
    mutationFn: ({ action, doctor }: NonNullable<typeof asking>) =>
      ({ activate: adminApi.activateDoctor, deactivate: adminApi.deactivateDoctor, delete: adminApi.deleteDoctor })[action](doctor.id),
    onSuccess: (_, { action }) => {
      queryClient.invalidateQueries({ queryKey: aqk.doctors() });
      queryClient.invalidateQueries({ queryKey: aqk.stats() });
      toast.success(ASK[action].done);
    },
    onError: err => toast.error(apiError(err, 'Nothing was changed. Please try again.')),
  });

  const active = doctors.filter(d => d.is_active).length;
  const blocked = doctors.filter(d => !d.is_active && (d.patient_count ?? 0) > 0);
  const q = search.trim().toLowerCase();
  const found = doctors.filter(d =>
    (filter === 'all' || d.is_active === (filter === 'active')) &&
    [d.name, d.email, d.clinic_name, d.city].some(v => v?.toLowerCase().includes(q)));
  const shown = found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const ask = asking && ASK[asking.action];

  return (
    <>
      <PageHead title={doctors.length ? `${active} of ${plural(doctors.length, 'doctor')} ${active === 1 ? 'is' : 'are'} active` : 'Doctors'}
        sub={blocked.length === 1 ? `${blocked[0].name} is inactive and still has ${plural(blocked[0].patient_count ?? 0, 'patient')}.`
          : blocked.length > 1 ? `${listWords(blocked.slice(0, 3).map(d => d.name))}${blocked.length > 3 ? ' and others' : ''} are inactive and still have patients.`
          : 'Add doctors, change their details, or stop their access.'}
        action={<Button variant="lime" onClick={() => setForm('new')}>Add doctor</Button>} />
      <div className="work"><div className="wide">
        <div className="bar">
          <SearchInput label="Find a doctor, clinic or city" value={search} onChange={v => { setSearch(v); setPage(1); }} />
          <Segmented label="Status" options={FILTERS} value={filter} onChange={v => { setFilter(v); setPage(1); }} />
        </div>
        {isLoading ? <Loading what="Loading doctors" />
          : isError ? <Problem onRetry={refetch}>Could not load doctors</Problem>
          : shown.length === 0 ? <Empty title={doctors.length ? 'No doctor matches' : 'No doctors yet'}>{doctors.length ? 'Change the search or the filter.' : 'Add the first one to get started.'}</Empty>
          : (
            <table className="tbl fold dense">
              <caption className="sr">Doctors</caption>
              <thead><tr>
                <th scope="col">Doctor</th><th scope="col">Speciality</th><th scope="col">Clinic</th><th scope="col">City</th>
                <th scope="col" className="num">Patients</th><th scope="col">Status</th><th scope="col"><span className="sr">Actions</span></th>
              </tr></thead>
              <tbody>
                {shown.map(d => (
                  <tr key={d.id}>
                    <th scope="row"><span className="name">{d.name}</span><div className="muted">{d.email}</div></th>
                    <td data-l="Speciality">{d.specialization || <span className="muted">Not given</span>}</td>
                    <td data-l="Clinic">{d.clinic_name || <span className="muted">Not given</span>}</td>
                    <td data-l="City">{d.city || <span className="muted">Not given</span>}</td>
                    <td data-l="Patients" className="num">{d.patient_count ?? 'Not known'}</td>
                    <td data-l="Status">{d.is_active ? 'Active' : (d.patient_count ?? 0) > 0 ? <Flag>Inactive with patients</Flag> : <span className="muted">Inactive</span>}</td>
                    <td className="num full">
                      <div className="acts">
                        <Button size="sm" aria-label={`Edit ${d.name}`} onClick={() => setForm(d)}>Edit</Button>
                        {(d.is_active ? ['deactivate', 'delete'] as const : d.patient_count ? ['activate', 'delete'] as const : ['activate'] as const).map(action => (
                          <Button key={action} size="sm" variant={action === 'activate' ? 'soft' : 'danger'} disabled={change.isPending}
                            aria-label={`${ASK[action].button} ${d.name}`} onClick={() => setAsking({ action, doctor: d })}>{ASK[action].button}</Button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        <Pager page={page} pageSize={PAGE_SIZE} count={shown.length} total={found.length} onPage={setPage} />
      </div></div>

      {form && <DoctorForm doctor={form === 'new' ? null : form} onClose={() => setForm(null)} />}
      <ConfirmDialog
        open={asking !== null}
        title={ask?.title ?? ''}
        description={ask && asking ? ask.text(asking.doctor) : ''}
        confirmLabel={ask?.button}
        variant={asking?.action === 'activate' ? 'default' : 'danger'}
        onConfirm={() => { change.mutate(asking!); setAsking(null); }}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}

const DETAILS = [
  ['specialization', 'Speciality'], ['phone', 'Phone'], ['clinic_name', 'Clinic'], ['city', 'City'],
] as const;

/** Adds a doctor, or changes one. The email and password can only be set at the start. */
function DoctorForm({ doctor, onClose }: { doctor: DoctorAdminView | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: doctor?.name ?? '', email: '', password: '', phone: doctor?.phone ?? '',
    specialization: doctor?.specialization ?? '', clinic_name: doctor?.clinic_name ?? '', city: doctor?.city ?? '',
  });
  const input = (key: keyof typeof form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <Field key={key} id={`doc-${key}`} label={label} hint={hint}>
      <input id={`doc-${key}`} className="inp" value={form[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} {...props} />
    </Field>
  );
  const save = useMutation({
    mutationFn: () => {
      const { email, password, ...rest } = form;
      const details = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.trim()]));
      return doctor
        ? adminApi.updateDoctor(doctor.id, { ...details, name: details.name || undefined } as UpdateDoctorBody)
        : adminApi.createDoctor({ ...details, email: email.trim(), password } as CreateDoctorBody);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: aqk.doctors() });
      queryClient.invalidateQueries({ queryKey: aqk.stats() });
      toast.success(doctor ? 'Changes saved' : 'Doctor added');
      onClose();
    },
    onError: err => toast.error(apiError(err, doctor ? 'The changes were not saved. Please try again.' : 'The doctor was not added. Please try again.')),
  });
  const ready = form.name.trim() && (doctor || (form.email.trim() && form.password.length >= 8));

  return (
    <Modal title={doctor ? `Edit ${doctor.name}` : 'Add a doctor'} onClose={onClose}
      footer={<>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="doctor-form" variant="primary" busy={save.isPending} disabled={!ready}>{doctor ? 'Save changes' : 'Add doctor'}</Button>
      </>}>
      <form id="doctor-form" className="form" onSubmit={e => { e.preventDefault(); if (ready) save.mutate(); }}>
        {input('name', 'Name', { required: true, placeholder: 'For example: Dr. Priya Mehta' })}
        {!doctor && input('email', 'Email', { type: 'email', required: true, autoComplete: 'off' })}
        {!doctor && input('password', 'First password', { type: 'password', required: true, minLength: 8, autoComplete: 'new-password' }, 'At least 8 characters. Ask the doctor to change it after signing in.')}
        <div className="two">{DETAILS.map(([key, label]) => input(key, `${label} (optional)`))}</div>
      </form>
    </Modal>
  );
}
