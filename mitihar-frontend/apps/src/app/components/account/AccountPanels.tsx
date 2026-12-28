import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { apiError } from '../../../lib/apiError';
import { changePassword, getMyAccount } from '../../../lib/authService';
import { Button } from '../ui/Button';

const INPUT = 'w-full h-10 px-3 rounded-md border border-border bg-input-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent';

export const accountKey = ['my-account'] as const;
export const useMyAccount = () => useQuery({ queryKey: accountKey, queryFn: getMyAccount });

export function ProfileInfo() {
  const { data, isLoading } = useMyAccount();
  if (isLoading) return <Loader2 size={20} className="animate-spin text-primary" />;
  if (!data) return <p className="text-sm text-destructive">Could not load your profile</p>;
  return (
    <dl className="max-w-md space-y-4">
      {[['Full name', data.name], ['Email', data.email], ['Role', data.role]].map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm font-medium text-secondary-foreground">{label}</dt>
          <dd className={`text-sm text-foreground mt-1 ${label === 'Role' ? 'capitalize' : ''}`}>{value}</dd>
        </div>
      ))}
      {data.role === 'doctor' && (
        <p className="text-xs text-muted-foreground">An administrator can change these details.</p>
      )}
    </dl>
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
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); mutation.mutate(); }}>
      {([
        ['current', 'Current password', 'current-password'],
        ['next', 'New password', 'new-password'],
        ['confirm', 'Confirm new password', 'new-password'],
      ] as const).map(([key, label, autoComplete]) => (
        <div key={key}>
          <label htmlFor={`pw-${key}`} className="block text-sm font-medium text-secondary-foreground mb-1.5">{label}</label>
          <input
            id={`pw-${key}`}
            type="password"
            autoComplete={autoComplete}
            value={form[key]}
            onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
            className={INPUT}
          />
        </div>
      ))}
      {mismatch && <p role="alert" className="text-xs text-destructive">The new passwords don't match</p>}
      <Button
        type="submit"
        variant="primary"
        size="md"
        disabled={!form.current || !form.next || form.next !== form.confirm || mutation.isPending}
      >
        {mutation.isPending && <Loader2 size={14} className="animate-spin" />}
        Update password
      </Button>
    </form>
  );
}
