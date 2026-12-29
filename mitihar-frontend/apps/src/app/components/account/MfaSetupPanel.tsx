import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { QRCodeSVG } from 'qrcode.react';
import { mfaConfirm, mfaDisable, mfaSetup } from '../../../lib/authService';
import { Done, Field } from '../ui/bits';
import { Button } from '../ui/Button';
import { accountKey, useMyAccount } from './AccountPanels';

/** Two-step sign-in: off, being turned on (scan and confirm), on, or being turned off. */
export function MfaSetupPanel() {
  const [step, setStep] = useState<'idle' | 'confirming' | 'disabling'>('idle');
  const [totpUri, setTotpUri] = useState('');
  const [code, setCode] = useState('');
  const queryClient = useQueryClient();
  const { data: account } = useMyAccount();
  const enabled = account?.mfa_enabled;
  const role = account?.role ?? 'doctor';

  const close = () => { setStep('idle'); setTotpUri(''); setCode(''); };
  const finished = (message: string) => () => {
    queryClient.invalidateQueries({ queryKey: accountKey });
    close();
    toast.success(message);
  };
  const wrongCode = () => { toast.error('That code is not right. Try the next one.'); setCode(''); };

  const setup = useMutation({
    mutationFn: () => mfaSetup(role),
    onSuccess: data => { setTotpUri(data.totp_uri); setStep('confirming'); },
    onError: () => toast.error('Two-step sign-in could not start. Please try again.'),
  });
  const confirm = useMutation({
    mutationFn: () => mfaConfirm(role, code), onSuccess: finished('Two-step sign-in is on'), onError: wrongCode,
  });
  const disable = useMutation({
    mutationFn: () => mfaDisable(role, code), onSuccess: finished('Two-step sign-in is off'), onError: wrongCode,
  });

  const codeField = (id: string) => (
    <Field id={id} label="6-digit code">
      <input id={id} className="inp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} style={{ maxWidth: 160 }}
        value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
    </Field>
  );

  return (
    <>
      <h2>Two-step sign-in</h2>
      {step === 'idle' && (
        <div className="form" style={{ marginTop: 6 }}>
          <p className="muted">
            {enabled
              ? 'Signing in needs your password and a code from your authenticator app.'
              : 'Ask for a code from your phone as well as your password. Patient records stay safe even if someone learns your password.'}
          </p>
          {enabled === undefined ? null : enabled ? (
            <div className="inline"><Done>On</Done><Button variant="danger" onClick={() => { setCode(''); setStep('disabling'); }}>Turn off</Button></div>
          ) : (
            <div><Button busy={setup.isPending} onClick={() => setup.mutate()}>Turn on</Button></div>
          )}
        </div>
      )}

      {step === 'confirming' && (
        <form className="form" style={{ marginTop: 6 }} onSubmit={e => { e.preventDefault(); confirm.mutate(); }}>
          <p className="muted">Scan this with an authenticator app, such as Google Authenticator or Authy. Then type the code it shows.</p>
          {/* A QR code needs dark on white in both colour modes */}
          <div role="img" aria-label="QR code for your authenticator app" style={{ background: '#fff', padding: 12, borderRadius: 14, width: 204 }}>
            <QRCodeSVG value={totpUri} size={180} />
          </div>
          {codeField('totp-code-enable')}
          <div className="inline">
            <Button type="submit" variant="primary" busy={confirm.isPending} disabled={code.length !== 6}>Turn on</Button>
            <Button variant="outline" onClick={close}>Cancel</Button>
          </div>
        </form>
      )}

      {step === 'disabling' && (
        <form className="form" style={{ marginTop: 6 }} onSubmit={e => { e.preventDefault(); disable.mutate(); }}>
          <p className="muted">Type a code from your authenticator app to turn this off. After that, your password alone opens your account.</p>
          {codeField('totp-code-disable')}
          <div className="inline">
            <Button type="submit" variant="destructive" busy={disable.isPending} disabled={code.length !== 6}>Turn off</Button>
            <Button variant="outline" onClick={close}>Cancel</Button>
          </div>
        </form>
      )}
    </>
  );
}
