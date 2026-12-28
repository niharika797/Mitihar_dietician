import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Key, User, Shield, Copy, RefreshCw, Check, Loader2, AlertCircle } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { doctorApi } from '../../../lib/doctorApi';
import { qk } from '../../../lib/queryKeys';
import { PasswordForm, ProfileInfo } from '../../components/account/AccountPanels';
import { Button } from '../../components/ui/Button';
import { MfaSetupPanel } from '../../components/account/MfaSetupPanel';
import { Card } from '../../components/ui/Card';

type SettingsTab = 'profile' | 'codes' | 'security';

export function DoctorSettings() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as SettingsTab) ?? 'profile';
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [copied, setCopied] = useState<string | null>(null);
  const [generateCount, setGenerateCount] = useState(5);
  const [expiresInDays, setExpiresInDays] = useState(30);

  // ── Codes query ──────────────────────────────────────────────────────────
  const { data: codes = [], isLoading: codesLoading, isError: codesError } = useQuery({
    queryKey: qk.codes(),
    queryFn: doctorApi.listCodes,
    enabled: activeTab === 'codes',
  });

  const generateMutation = useMutation({
    mutationFn: () => doctorApi.generateCodes(generateCount, expiresInDays),
    onSuccess: (newCodes) => {
      queryClient.invalidateQueries({ queryKey: qk.codes() });
      toast.success(`${newCodes.length} new codes generated`);
    },
    onError: () => toast.error('Failed to generate codes'),
  });

  const copyCode = (code: string) => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(code);
      setTimeout(() => setCopied(null), 2000);
    });
  };

  const available = codes.filter(c => !c.is_used).length;
  const used = codes.filter(c => c.is_used).length;

  const formatDate = (iso: string | null) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return iso;
    }
  };

  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'profile',  label: 'Profile',             icon: <User size={16} />   },
    { id: 'codes',    label: 'Subscription Codes',  icon: <Key size={16} />    },
    { id: 'security', label: 'Security',            icon: <Shield size={16} /> },
  ];

  return (
    <div className="p-6 max-w-4xl">
      <div className="mb-6">
        <h1 data-tour="tour-settings" className="text-2xl font-semibold text-foreground tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Manage your profile, codes, and security</p>
      </div>

      <div className="flex gap-6">
        {/* Sidebar nav */}
        <div className="w-44 flex-shrink-0">
          <nav className="flex flex-col gap-0.5">
            {tabs.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2.5 h-9 px-3 rounded-md text-sm transition-colors text-left ${
                  activeTab === tab.id
                    ? 'bg-brand-100 text-primary font-medium'
                    : 'text-secondary-foreground hover:bg-accent'
                }`}
              >
                <span className={activeTab === tab.id ? 'text-primary' : 'text-muted-foreground'}>
                  {tab.icon}
                </span>
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Content */}
        <div className="flex-1">
          {/* ── Profile tab ─────────────────────────────────────── */}
          {activeTab === 'profile' && (
            <Card className="p-6">
              <h2 className="text-base font-medium text-foreground mb-5">Profile Information</h2>
              <ProfileInfo />
            </Card>
          )}

          {/* ── Codes tab ───────────────────────────────────────── */}
          {activeTab === 'codes' && (
            <div className="space-y-5">
              {/* Stats + generate */}
              <Card className="p-5">
                <h2 className="text-base font-medium text-foreground mb-4">Subscription Codes</h2>

                {codesLoading ? (
                  <div className="flex justify-center py-6">
                    <Loader2 size={20} className="animate-spin text-primary" />
                  </div>
                ) : codesError ? (
                  <div className="flex items-center gap-2 text-destructive text-sm py-4">
                    <AlertCircle size={16} />
                    Could not load codes
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-6 mb-5">
                      <div>
                        <p className="text-3xl font-bold text-primary tabular-nums">{available}</p>
                        <p className="text-sm text-muted-foreground">Available</p>
                      </div>
                      <div>
                        <p className="text-3xl font-bold text-muted-foreground tabular-nums">{used}</p>
                        <p className="text-sm text-muted-foreground">Used</p>
                      </div>
                      <div>
                        <p className="text-3xl font-bold text-foreground tabular-nums">{codes.length}</p>
                        <p className="text-sm text-muted-foreground">Total</p>
                      </div>
                    </div>

                    {/* Generate controls */}
                    <div className="flex items-center gap-3 p-3 bg-input-background rounded-lg border border-border flex-wrap">
                      <label htmlFor="codes-count" className="text-sm text-secondary-foreground">Generate:</label>
                      <select
                        id="codes-count"
                        value={generateCount}
                        onChange={e => setGenerateCount(Number(e.target.value))}
                        className="h-8 px-2 rounded border border-border bg-card text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        {[5, 10, 15, 20, 25].map(n => (
                          <option key={n} value={n}>{n} codes</option>
                        ))}
                      </select>
                      <label htmlFor="codes-expiry" className="text-sm text-secondary-foreground">Expires in:</label>
                      <select
                        id="codes-expiry"
                        value={expiresInDays}
                        onChange={e => setExpiresInDays(Number(e.target.value))}
                        className="h-8 px-2 rounded border border-border bg-card text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        {[30, 60, 90, 180, 365].map(n => (
                          <option key={n} value={n}>{n} days</option>
                        ))}
                      </select>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => generateMutation.mutate()}
                        disabled={generateMutation.isPending}
                      >
                        {generateMutation.isPending ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <RefreshCw size={14} />
                        )}
                        Generate
                      </Button>
                    </div>
                  </>
                )}
              </Card>

              {/* Code list */}
              {!codesLoading && !codesError && codes.length > 0 && (
                <Card className="overflow-hidden">
                  <div className="px-5 py-3 bg-input-background border-b border-border">
                    <p className="text-sm font-medium text-foreground">All Codes ({codes.length})</p>
                  </div>
                  <div className="max-h-[480px] overflow-y-auto">
                    <table className="w-full">
                      <thead className="sticky top-0 bg-card">
                        <tr className="border-b border-border">
                          {['Code', 'Status', 'Expires', 'Issued At', 'Used At', ''].map(h => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {codes.map(c => (
                          <tr key={c.id} className="border-b border-border last:border-0 hover:bg-input-background">
                            <td className="px-4 py-3">
                              <code className="text-sm font-mono text-secondary-foreground">{c.code}</code>
                            </td>
                            <td className="px-4 py-3">
                              {c.is_used ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-muted text-muted-foreground">
                                  Used
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-brand-100 text-brand-700">
                                  Available
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-sm text-muted-foreground">
                              {formatDate(c.expires_at)}
                            </td>
                            <td className="px-4 py-3 text-sm text-muted-foreground">
                              {formatDate(c.created_at)}
                            </td>
                            <td className="px-4 py-3 text-sm text-muted-foreground">
                              {formatDate(c.used_at)}
                            </td>
                            <td className="px-4 py-3">
                              {!c.is_used && (
                                <Button variant="outline" size="sm" onClick={() => copyCode(c.code)}>
                                  {copied === c.code ? (
                                    <Check size={14} className="text-primary" />
                                  ) : (
                                    <Copy size={14} />
                                  )}
                                  {copied === c.code ? 'Copied' : 'Copy'}
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* ── Security tab ─────────────────────────────────────── */}
          {activeTab === 'security' && (
            <Card className="p-6">
              <h2 className="text-base font-medium text-foreground mb-5">Security Settings</h2>
              <div className="max-w-md space-y-4">
                <PasswordForm />

                <MfaSetupPanel />
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
