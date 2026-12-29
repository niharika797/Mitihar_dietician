import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Copy } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { doctorApi } from '../../../lib/doctorApi';
import { apiError } from '../../../lib/apiError';
import { qk } from '../../../lib/queryKeys';
import { PasswordForm, ProfileInfo } from '../../components/account/AccountPanels';
import { MfaSetupPanel } from '../../components/account/MfaSetupPanel';
import { PageHead, Tabs } from '../../components/layout/PageHead';
import { Empty, Loading, Pick, Problem } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { dateLabel, plural } from '../../lib/labels';

const TABS = [['profile', 'Your details'], ['codes', 'Doctor codes'], ['security', 'Sign-in and security']] as const;
type SettingsTab = typeof TABS[number][0];

export function DoctorSettings() {
  const [params, setParams] = useSearchParams();
  const tab: SettingsTab = TABS.find(([id]) => id === params.get('tab'))?.[0] ?? 'profile';

  return (
    <>
      <PageHead title="Settings" sub="Your details, the codes you give to new patients, and your password." tour="tour-settings"
        tabs={<Tabs label="Settings" options={TABS} value={tab} onChange={t => setParams({ tab: t }, { replace: true })} />} />
      <div className="work"><div className="wide">
        {tab === 'profile' && <section className="stack narrow"><div><h2>Your details</h2><ProfileInfo /></div></section>}
        {tab === 'codes' && <Codes />}
        {tab === 'security' && <div className="split"><section><h2>Password</h2><PasswordForm /></section><section><MfaSetupPanel /></section></div>}
      </div></div>
    </>
  );
}

function Codes() {
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState<string | null>(null);
  const [count, setCount] = useState(5);
  const [days, setDays] = useState(30);

  const { data: codes = [], isLoading, isError, refetch } = useQuery({ queryKey: qk.codes(), queryFn: doctorApi.listCodes });
  const make = useMutation({
    mutationFn: () => doctorApi.generateCodes(count, days),
    onSuccess: made => {
      queryClient.invalidateQueries({ queryKey: qk.codes() });
      toast.success(`${plural(made.length, 'code')} made`);
    },
    onError: err => toast.error(apiError(err, 'No codes were made. Please try again.')),
  });
  const copy = (code: string) => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(code);
      setTimeout(() => setCopied(null), 2000);
    }).catch(() => toast.error('Could not copy. Select the code and copy it yourself.'));
  };

  const now = Date.now();
  const ended = (iso: string | null) => !!iso && new Date(iso).getTime() < now;
  const ready = codes.filter(c => !c.is_used && !ended(c.expires_at)).length;

  return (
    <div className="stack">
      <section>
        <h2>{isLoading || isError ? 'Doctor codes' : `${plural(ready, 'code')} ready to give`}</h2>
        <p className="muted">A new patient types a code in the phone app to join your list. Each code works once.</p>
        <div className="bar">
          <Pick label="Number of codes" options={[5, 10, 15, 20, 25].map(n => [n, String(n)] as const)} value={count} onChange={setCount} />
          <Pick label="Valid for" options={[30, 60, 90, 180, 365].map(n => [n, `${n} days`] as const)} value={days} onChange={setDays} />
          <Button variant="primary" busy={make.isPending} onClick={() => make.mutate()}>Make codes</Button>
        </div>
      </section>

      <section>
        {isLoading ? <Loading what="Loading codes" />
          : isError ? <Problem onRetry={refetch}>Could not load your codes</Problem>
          : codes.length === 0 ? <Empty title="No codes yet">Make some, then give one to each new patient.</Empty>
          : (
            <table className="tbl fold dense">
              <caption className="sr">All codes</caption>
              <thead><tr>
                {['Code', 'Status', 'Made', 'Valid until', 'Used on'].map(h => <th key={h} scope="col">{h}</th>)}
                <th scope="col"><span className="sr">Action</span></th>
              </tr></thead>
              <tbody>
                {codes.map(c => {
                  const usable = !c.is_used && !ended(c.expires_at);
                  return (
                    <tr key={c.id}>
                      <th scope="row" className="code">{c.code}</th>
                      <td data-l="Status">{usable ? 'Ready' : <span className="muted">{c.is_used ? 'Used' : 'Ended'}</span>}</td>
                      <td data-l="Made">{dateLabel(c.created_at)}</td>
                      <td data-l="Valid until">{dateLabel(c.expires_at) || 'No end date'}</td>
                      <td data-l="Used on">{dateLabel(c.used_at) || <span className="muted">Not used</span>}</td>
                      <td className="num full">
                        {usable && (
                          <Button size="sm" onClick={() => copy(c.code)} aria-label={`Copy ${c.code}`}>
                            {copied === c.code ? <><Check aria-hidden />Copied</> : <><Copy aria-hidden />Copy</>}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
      </section>
    </div>
  );
}
