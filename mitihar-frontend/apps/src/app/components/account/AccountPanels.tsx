import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiError } from '../../../lib/apiError';
import { changePassword, getMyAccount } from '../../../lib/authService';
import { cap } from '../../lib/labels';
import { Field, Loading, Problem } from '../ui/bits';
import { Button } from '../ui/Button';

export const accountKey = ['my-account'] as const;
export const useMyAccount = () => useQuery({ queryKey: accountKey, queryFn: getMyAccount });

export function ProfileInfo() {
  const { data, isLoading, refetch } = useMyAccount();
  if (isLoading) return <Loading what="Loading your details" />;
  if (!data) return <Problem onRetry={refetch}>Could not load your details</Problem>;
  return (
    <>
      <dl className="kv">
        <div><dt>Name</dt><dd>{data.name}</dd></div>
        <div><dt>Email</dt><dd>{data.email}</dd></div>
        <div><dt>Account</dt><dd>{cap(data.role)}</dd></div>
      </dl>
      {data.role === 'doctor' && <p className="note">Something wrong here? The admin can change it.</p>}
    </>
  );
}

export function PasswordForm() {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const mutation = useMutation({
    mutationFn: () => changePassword(form.current, form.next),
    onSuccess: () => {
      setForm({ current: '', next: '', confirm: '' });
      toast.success('Password changed. Your other devices are signed out.');
    },
    onError: (err) => toast.error(apiError(err, 'Could not change the password')),
  });
  const mismatch = form.confirm !== '' && form.next !== form.confirm;

  return (
    <form className="form narrow" style={{ marginTop: 14 }} onSubmit={e => { e.preventDefault(); mutation.mutate(); }}>
      {([
        ['current', 'Current password', 'current-password'],
        ['next', 'New password', 'new-password'],
        ['confirm', 'New password again', 'new-password'],
      ] as const).map(([key, label, autoComplete]) => (
        <Field key={key} id={`pw-${key}`} label={label} error={key === 'confirm' && mismatch && "The new passwords don't match"}>
          <input
            id={`pw-${key}`}
            className="inp"
            type="password"
            autoComplete={autoComplete}
            aria-invalid={key === 'confirm' && mismatch}
            value={form[key]}
            onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
          />
        </Field>
      ))}
      <div>
        <Button type="submit" variant="primary" busy={mutation.isPending}
          disabled={!form.current || !form.next || form.next !== form.confirm}>Change password</Button>
      </div>
    </form>
  );
}
