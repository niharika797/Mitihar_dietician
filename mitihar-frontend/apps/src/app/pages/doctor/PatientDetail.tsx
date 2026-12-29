import React from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { doctorApi, PatientSummary } from '../../../lib/doctorApi';
import { apiError } from '../../../lib/apiError';
import { qk } from '../../../lib/queryKeys';
import { PageHead, Tabs } from '../../components/layout/PageHead';
import { OVERRIDE_CANCELLED, useSafetyOverride } from '../../components/recipes/useSafetyOverride';
import { Empty, Flag, Loading, Problem } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { accessDays, ageFrom, agoLabel, dietLabel, firstName, listWords, plural } from '../../lib/labels';
import { ProfileTab } from './patient-tabs/ProfileTab';
import { PlanTab } from './patient-tabs/PlanTab';
import { ActivityTab } from './patient-tabs/ActivityTab';
import { NotesTab } from './patient-tabs/NotesTab';
import { VisitsTab } from './patient-tabs/VisitsTab';
import { MealConfigTab } from './patient-tabs/MealConfigTab';
import { WeeklySummaryTab } from './patient-tabs/WeeklySummaryTab';

const TABS = [
  ['profile', 'Profile'], ['plan', 'Plan'], ['activity', 'Activity'], ['notes', 'Notes'], ['visits', 'Visits'],
  ['meal-settings', 'Meal settings'], ['weekly-summary', 'Weekly summary'],
] as const;
type Tab = typeof TABS[number][0];

function Facts({ patient: p, named }: { patient: PatientSummary; named: boolean }) {
  const age = ageFrom(p.date_of_birth);
  const days = accessDays(p);
  const conditions = [...new Set([p.health_condition, ...p.medical_conditions].filter((c): c is string => !!c))];
  return (
    <>
      {p.food_allergies.length > 0 && <Flag red>Allergic to {listWords(p.food_allergies)}</Flag>}
      {named ? <span>{p.name}{age !== null && `, ${age}`}</span> : age !== null && <span>Age {age}</span>}
      {p.diet_type && <span>{dietLabel(p.diet_type)}</span>}
      {conditions.length > 0 && <span>{listWords(conditions)}</span>}
      <span>{days === null ? 'Access not started' : days <= 0 ? 'Access has ended' : `${plural(days, 'day')} of access left`}</span>
      <span>{p.last_food_log ? `Last food log ${agoLabel(p.last_food_log)}` : 'No food log yet'}</span>
    </>
  );
}

export function PatientDetail() {
  const patientId = Number(useParams<{ id: string }>().id);
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find(([t]) => t === params.get('tab'))?.[0] ?? 'profile';
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const queryClient = useQueryClient();
  const { runWithOverride, overrideDialog } = useSafetyOverride();

  const { data: patient, isLoading, error, refetch } = useQuery({
    queryKey: qk.patient(patientId),
    queryFn: () => doctorApi.getPatient(patientId),
    enabled: !isNaN(patientId),
  });
  const plan = useQuery({
    queryKey: qk.weeklyPlan(patientId),
    queryFn: () => doctorApi.getWeeklyPlan(patientId),
    enabled: tab === 'plan' && !!patient,
    retry: (count, err: any) => err?.response?.status !== 404 && count < 2,   // 404 = no plan yet
  });

  const approve = useMutation({
    mutationFn: () => runWithOverride(reason => doctorApi.approveWeeklyPlan(patientId, reason)),
    onSuccess: () => {
      // Covers the plan too: its key starts with the patient's
      queryClient.invalidateQueries({ queryKey: qk.patient(patientId) });
      queryClient.invalidateQueries({ queryKey: qk.pendingApprovals() });
      queryClient.invalidateQueries({ queryKey: ['doctor', 'patients'] });
      toast.success('Week approved. The patient can see it now.');
    },
    onError: err => { if (err as unknown !== OVERRIDE_CANCELLED) toast.error(apiError(err, 'The week was not approved. Please try again.')); },
  });

  const back = { to: '/doctor/patients', label: 'Patients' };
  if (!patient) {
    const missing = isNaN(patientId) || (error as any)?.response?.status === 404 || (error as any)?.response?.status === 403;
    return (
      <>
        <PageHead back={back} title={missing ? 'Patient not found' : 'Patient'} />
        <div className="work"><div className="wide">
          {isLoading ? <Loading what="Loading the patient" />
            : missing ? <Empty title="This patient is not on your list">Go back to <Link className="name" to="/doctor/patients">your patients</Link> and choose someone.</Empty>
            : <Problem onRetry={refetch}>Could not load this patient</Problem>}
        </div></div>
      </>
    );
  }

  const first = firstName(patient.name);
  const hasMeals = !!plan.data && Object.keys(plan.data.plan).length > 0;
  let title = patient.name, action: React.ReactNode;
  if (tab === 'plan' && hasMeals) {
    const draft = plan.data!.approval_status === 'draft';
    title = draft ? `${first}'s week is waiting for your approval` : `${first}'s week is approved`;
    if (draft) action = <Button variant="lime" busy={approve.isPending} onClick={() => approve.mutate()}>Approve this week</Button>;
  } else if (tab !== 'plan' && patient.plan_status === 'draft') {
    action = <Button variant="lime" onClick={() => setTab('plan')}>Review {first}'s plan</Button>;
  }

  return (
    <>
      <PageHead back={back} title={title} action={action} facts={<Facts patient={patient} named={title !== patient.name} />}
        tabs={<Tabs label="Patient" options={TABS} value={tab} onChange={setTab} />} />
      <div className="work"><div className="wide">
        {tab === 'profile' && <ProfileTab patient={patient} />}
        {tab === 'plan' && <PlanTab patient={patient} plan={plan.data} error={plan.error} isLoading={plan.isLoading} onRetry={plan.refetch} />}
        {tab === 'activity' && <ActivityTab patientId={patientId} patientName={patient.name} />}
        {tab === 'notes' && <NotesTab patientId={patientId} patientName={patient.name} />}
        {tab === 'visits' && <VisitsTab patientId={patientId} patientName={patient.name} />}
        {tab === 'meal-settings' && <MealConfigTab patientId={patientId} patientName={patient.name} />}
        {tab === 'weekly-summary' && <WeeklySummaryTab patientId={patientId} />}
      </div></div>
      {overrideDialog}
    </>
  );
}
