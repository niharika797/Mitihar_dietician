import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { QRCodeSVG } from 'qrcode.react';
import { Loader2, QrCode, ShieldCheck, ShieldOff } from 'lucide-react';
import { mfaConfirm, mfaDisable, mfaSetup } from '../../../lib/authService';
import { Button } from '../ui/Button';
import { accountKey, useMyAccount } from './AccountPanels';

// ── MFA state machine ────────────────────────────────────────────────────────
type MfaState = 'idle' | 'setting_up' | 'confirming' | 'disabling';

export function MfaSetupPanel() {
  const [mfaState, setMfaState] = useState<MfaState>('idle');
  const [totpUri, setTotpUri]   = useState('');
  const [code, setCode]         = useState('');
  const queryClient = useQueryClient();
  const { data: account } = useMyAccount();
  const enabled = account?.mfa_enabled;
  const role = account?.role ?? 'doctor';

  const setupMutation = useMutation({
    mutationFn: () => mfaSetup(role),
    onSuccess: (data) => {
      setTotpUri(data.totp_uri);
      setMfaState('confirming');
    },
    onError: () => toast.error('Failed to start MFA setup'),
  });

  const confirmMutation = useMutation({
    mutationFn: () => mfaConfirm(role, code),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: accountKey });
      setMfaState('idle');
      setCode('');
      toast.success('MFA enabled — your account is now protected with TOTP');
    },
    onError: () => { toast.error('Invalid TOTP code — try again'); setCode(''); },
  });

  const disableMutation = useMutation({
    mutationFn: () => mfaDisable(role, code),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: accountKey });
      setMfaState('idle');
      setCode('');
      toast.success('MFA disabled');
    },
    onError: () => { toast.error('Invalid TOTP code — try again'); setCode(''); },
  });

  // ── Idle state ──────────────────────────────────────────────────────────────
  if (mfaState === 'idle') {
    return (
      <div className="pt-4 border-t border-border">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-foreground">
              Two-Factor Authentication
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {enabled
                ? 'Your account is protected with TOTP (Google Authenticator / Authy).'
                : 'Add an extra layer of security with TOTP authentication.'}
            </p>
          </div>
          {enabled === undefined ? null : enabled ? (
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="flex items-center gap-1 text-xs text-brand-700 font-medium">
                <ShieldCheck size={14} /> Enabled
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setCode(''); setMfaState('disabling'); }}
                className="border-destructive/30 text-destructive hover:bg-red-50 hover:text-destructive"
              >
                Disable
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setupMutation.mutate()}
              disabled={setupMutation.isPending}
              className="flex-shrink-0"
            >
              {setupMutation.isPending
                ? <Loader2 size={14} className="animate-spin" />
                : <QrCode size={14} />}
              Enable MFA
            </Button>
          )}
        </div>
      </div>
    );
  }

  // ── QR + confirm state ──────────────────────────────────────────────────────
  if (mfaState === 'confirming') {
    return (
      <div className="pt-4 border-t border-border">
        <p className="text-sm font-medium text-foreground mb-3">Scan with Authenticator App</p>
        <div className="flex gap-5 items-start flex-wrap">
          <div className="flex-shrink-0">
            <div
              role="img"
              aria-label="MFA QR code"
              className="rounded border border-border p-1 bg-card inline-block"
            >
              <QRCodeSVG value={totpUri} size={180} />
            </div>
            <p className="text-[10px] text-muted-foreground mt-1 text-center">Scan with Google Authenticator</p>
          </div>
          <div className="flex-1 min-w-[200px]">
            <p className="text-xs text-muted-foreground mb-3 leading-relaxed">
              1. Open Google Authenticator or Authy.<br />
              2. Scan the QR code on the left.<br />
              3. Enter the 6-digit code below to confirm.
            </p>
            <label htmlFor="totp-code-enable" className="block text-xs font-medium text-secondary-foreground mb-1.5">
              Verification Code
            </label>
            <input
              id="totp-code-enable"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-36 h-10 px-3 rounded-md border border-border bg-input-background text-base font-mono text-center text-foreground tracking-[0.3em] placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <div className="flex gap-2 mt-3">
              <Button
                variant="primary"
                size="md"
                onClick={() => confirmMutation.mutate()}
                disabled={code.length !== 6 || confirmMutation.isPending}
              >
                {confirmMutation.isPending
                  ? <Loader2 size={14} className="animate-spin" />
                  : <ShieldCheck size={14} />}
                Confirm & Enable
              </Button>
              <Button
                variant="outline"
                size="md"
                onClick={() => { setMfaState('idle'); setTotpUri(''); setCode(''); }}
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Disable state ───────────────────────────────────────────────────────────
  return (
    <div className="pt-4 border-t border-border">
      <div className="flex items-center gap-2 mb-3">
        <ShieldOff size={16} className="text-destructive" />
        <p className="text-sm font-medium text-foreground">Disable Two-Factor Authentication</p>
      </div>
      <p className="text-xs text-muted-foreground mb-3">
        Enter your current authenticator code to confirm.
      </p>
      <div className="flex items-end gap-2">
        <div>
          <label htmlFor="totp-code-disable" className="block text-xs font-medium text-secondary-foreground mb-1.5">Verification Code</label>
          <input
            id="totp-code-disable"
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="w-36 h-10 px-3 rounded-md border border-border bg-input-background text-base font-mono text-center text-foreground tracking-[0.3em] placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-destructive"
          />
        </div>
        <Button
          variant="destructive"
          size="md"
          onClick={() => disableMutation.mutate()}
          disabled={code.length !== 6 || disableMutation.isPending}
        >
          {disableMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <ShieldOff size={14} />}
          Disable MFA
        </Button>
        <Button
          variant="outline"
          size="md"
          onClick={() => { setMfaState('idle'); setCode(''); }}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
