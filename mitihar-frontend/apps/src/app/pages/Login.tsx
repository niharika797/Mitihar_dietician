import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import {
  loginDoctor,
  loginDoctorMfa,
  loginAdmin,
  loginAdminMfa,
  commitLogin,
} from '../../lib/authService';
import { isMFARequired } from '../../lib/types';
import { useTheme } from '../hooks/useTheme';
import { Bowl, BowlColors, Logo } from '../components/ui/Bowl';
import { Button } from '../components/ui/Button';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '../components/ui/input-otp';

type Role = 'doctor' | 'admin';

// Lighter than the plan page's colours, because this bowl stands on the teal side
const ART: BowlColors = [['#2C838A', '#4A9EA4'], ['#7FB9B5', '#A3D0CC'], ['#67A75A', '#8CC47F']];

function extractError(error: unknown): string {
  if (error instanceof AxiosError) {
    const detail = error.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (error.response?.status === 401) return 'Incorrect email or password';
    if (error.response?.status === 429) return 'Too many attempts. Please wait a moment.';
  }
  return 'Something went wrong. Please try again.';
}

export function Login() {
  const [role, setRole] = useState<Role>('doctor');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [partialToken, setPartialToken] = useState<string | null>(null);   // set = waiting for the code
  const [otpValue, setOtpValue] = useState('');
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const loginMutation = useMutation({
    mutationFn: () => (role === 'doctor' ? loginDoctor(email, password) : loginAdmin(email, password)),
  });
  const mfaMutation = useMutation({
    mutationFn: ({ partial_token, totp_code }: { partial_token: string; totp_code: string }) =>
      role === 'doctor' ? loginDoctorMfa(partial_token, totp_code) : loginAdminMfa(partial_token, totp_code),
  });

  const enter = (result: Parameters<typeof commitLogin>[0]) => {
    commitLogin(result, role);
    navigate(role === 'doctor' ? '/doctor/overview' : '/admin/overview');
  };

  const signIn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    loginMutation.mutate(undefined, {
      onSuccess: result => (isMFARequired(result) ? setPartialToken(result.partial_token) : enter(result)),
    });
  };

  const verify = (code: string) => {
    if (code.length !== 6 || !partialToken || mfaMutation.isPending) return;
    mfaMutation.mutate({ partial_token: partialToken, totp_code: code }, {
      onSuccess: enter,
      onError: () => setOtpValue(''),
    });
  };

  const choose = (next: Role) => { setRole(next); loginMutation.reset(); };
  const fillDev = (next: Role) => {
    choose(next);
    setEmail((next === 'doctor' ? import.meta.env.VITE_DEV_DOCTOR_EMAIL : import.meta.env.VITE_DEV_ADMIN_EMAIL) ?? '');
    setPassword((next === 'doctor' ? import.meta.env.VITE_DEV_DOCTOR_PASSWORD : import.meta.env.VITE_DEV_ADMIN_PASSWORD) ?? '');
  };

  const themeLabel = theme === 'dark' ? 'Use light colours' : 'Use dark colours';

  return (
    <div className="login">
      <div className="login-side">
        <span className="brand"><Logo />Mitihar</span>
        <h1>{role === 'doctor' ? "Your patients' meals, planned and checked by you" : 'See what the clinics are waiting for'}</h1>
        <div className="art"><Bowl kcal={[467, 653, 467]} target={1600} colors={ART} /></div>
      </div>

      <main className="login-form">
        <button type="button" className="icon-btn on-page" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
          {theme === 'dark' ? <Sun /> : <Moon />}
        </button>

        {partialToken ? (
          <form onSubmit={e => { e.preventDefault(); verify(otpValue); }}>
            <div>
              <h2>Enter your code</h2>
              <p className="muted">Type the 6-digit code from your authenticator app.</p>
            </div>
            <InputOTP maxLength={6} value={otpValue} autoFocus aria-label="6-digit code" disabled={mfaMutation.isPending}
              onChange={setOtpValue} onComplete={verify}>
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map(i => <InputOTPSlot key={i} index={i} />)}
              </InputOTPGroup>
            </InputOTP>
            {mfaMutation.error && <p className="err" role="alert">{extractError(mfaMutation.error)}</p>}
            <Button type="submit" variant="lime" busy={mfaMutation.isPending} disabled={otpValue.length !== 6}>Verify code</Button>
            <Button variant="ghost" onClick={() => {
              setPartialToken(null); setOtpValue('');
              loginMutation.reset(); mfaMutation.reset();
            }}>
              Back to sign in
            </Button>
          </form>
        ) : (
          <form onSubmit={signIn}>
            <h2>Sign in</h2>
            <fieldset className="seg">
              <legend className="sr">I am signing in as</legend>
              {([['doctor', 'Doctor'], ['admin', 'Admin']] as const).map(([value, label]) => (
                <label key={value}>
                  <input className="sr" type="radio" name="role" value={value} checked={role === value} onChange={() => choose(value)} />
                  {label}
                </label>
              ))}
            </fieldset>
            <div className="field">
              <label htmlFor="login-email">Email</label>
              <input id="login-email" className="inp" type="email" autoComplete="username" required
                value={email} onChange={e => setEmail(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="login-password">Password</label>
              <input id="login-password" className="inp has-eye" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required
                value={password} onChange={e => setPassword(e.target.value)} />
              <button type="button" className="icon-btn on-page" onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}>
                {showPassword ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {loginMutation.error && <p className="err" role="alert">{extractError(loginMutation.error)}</p>}
            <Button type="submit" variant="lime" busy={loginMutation.isPending} disabled={!email || !password}>Sign in</Button>

            {/* Only in dev builds: Vite strips this in production. Values come from .env (VITE_DEV_*), never from source. */}
            {import.meta.env.DEV && (
              <div className="acts">
                <span className="muted">Fill in a test account</span>
                <Button size="sm" onClick={() => fillDev('doctor')}>Test doctor</Button>
                <Button size="sm" onClick={() => fillDev('admin')}>Test admin</Button>
              </div>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
