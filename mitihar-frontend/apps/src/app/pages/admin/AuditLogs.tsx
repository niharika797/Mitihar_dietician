import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { adminApi, AuditLogEntry } from '../../../lib/adminApi';
import { aqk } from '../../../lib/queryKeys';
import { PageHead } from '../../components/layout/PageHead';
import { Empty, Loading, Pager, Pick, Problem, Segmented } from '../../components/ui/bits';
import { ACTIONS, actionLabel, cap, dateLabel, entityLabel } from '../../lib/labels';

const PAGE_SIZE = 50;
const ROLES = [['', 'Everyone'], ['doctor', 'Doctors'], ['patient', 'Patients'], ['admin', 'Admins']] as const;
const ACTION_OPTIONS: [string, string][] = [['', 'Anything'], ...ACTIONS];

export function AuditLogs() {
  const [query, setQuery] = useState({ role: '' as typeof ROLES[number][0], action: '', page: 1 });
  const params = {
    page: query.page,
    ...(query.role ? { actor_role: query.role } : {}),
    ...(query.action ? { action: query.action } : {}),
  };
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: aqk.auditLogs(params),
    queryFn: () => adminApi.getAuditLogs(params),
    staleTime: 30_000,
    placeholderData: prev => prev,
  });
  const { data: doctors } = useQuery({ queryKey: aqk.doctors(), queryFn: adminApi.listDoctors, staleTime: 60_000 });
  const doctorName = (id: number | null) => doctors?.find(d => d.id === id)?.name ?? `Doctor ${id ?? ''}`;
  const who = (l: AuditLogEntry) => (l.actor_role === 'doctor' ? doctorName(l.actor_id) : `${cap(l.actor_role)} ${l.actor_id}`);
  const what = (l: AuditLogEntry) => (!l.entity_type ? '' : l.entity_type === 'doctor' ? doctorName(l.entity_id) : `${entityLabel(l.entity_type)} ${l.entity_id ?? ''}`);
  const logs = data?.logs ?? [];

  return (
    <>
      <PageHead title="Activity log" sub="Who opened or changed what, and when. Patients are shown by number, not by name." />
      <div className="work"><div className="wide">
        <div className="bar">
          <Segmented label="Who" options={ROLES} value={query.role} onChange={role => setQuery(q => ({ ...q, role, page: 1 }))} />
          <Pick label="Action" options={ACTION_OPTIONS} value={query.action} onChange={action => setQuery(q => ({ ...q, action, page: 1 }))} />
        </div>
        {isLoading ? <Loading what="Loading the activity log" />
          : isError ? <Problem onRetry={refetch}>Could not load the activity log</Problem>
          : logs.length === 0 ? <Empty title="Nothing matches">Change the filters to see more.</Empty>
          : (
            <table className="tbl fold dense">
              <caption className="sr">Activity log</caption>
              <thead><tr>{['When', 'Who', 'Action', 'About', 'Internet address'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {logs.map(l => (
                  <tr key={l.id}>
                    <td data-l="When">{dateLabel(l.created_at, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
                    <td data-l="Who">{who(l)}</td>
                    <td data-l="Action"><span className="strong">{actionLabel(l.action)}</span></td>
                    <td data-l="About">{what(l) || <span className="muted">Nothing else</span>}</td>
                    <td data-l="Internet address">{l.ip_address ?? <span className="muted">Not known</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        {data && <Pager page={query.page} pageSize={PAGE_SIZE} count={logs.length} total={data.total} onPage={page => setQuery(q => ({ ...q, page }))} />}
      </div></div>
    </>
  );
}
