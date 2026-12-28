import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Joyride } from 'react-joyride';
import { ClipboardCheck, House, Inbox, Users, Utensils } from 'lucide-react';
import { Shell } from '../../components/layout/Shell';
import { useAuthStore } from '../../../stores/authStore';
import { doctorApi } from '../../../lib/doctorApi';
import { qk } from '../../../lib/queryKeys';
import { useProductTour } from '../../hooks/useProductTour';
import { dateLabel } from '../../lib/labels';

export function DoctorShell() {
  const userName = useAuthStore(s => s.user_name) ?? 'Doctor';

  const { data: requests = [] } = useQuery({
    queryKey: qk.requests(),
    queryFn: doctorApi.listRequests,
    staleTime: 60 * 1000,
  });

  // Doctors have no push channel — the Doctor model carries no fcm_token and
  // every notify_* helper targets patients. So the header bell, which shipped
  // hardcoded to [], is the only place a patient's answer can reach the doctor.
  const { data: answered = [] } = useQuery({
    queryKey: qk.answeredFlaggedVisits,
    queryFn: () => doctorApi.getFlaggedVisits({ answeredOnly: true, limit: 10 }),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
  });

  // No read/unread store exists, so the bell shows no count: one could never be cleared.
  const notifications = answered.map(f => ({
    id: String(f.id),
    text: `${f.patient_name} ${f.status === 'approved' ? 'confirmed' : 'denied'} the visit you flagged on ${dateLabel(f.visit_date)}`,
    time: dateLabel(f.responded_at),
  }));

  const tour = useProductTour();

  return (
    <>
      <Shell
        role="doctor"
        userName={userName}
        notifications={notifications}
        items={[
          { label: 'Overview', to: '/doctor/overview', icon: House },
          { label: 'Patients', to: '/doctor/patients', icon: Users },
          { label: 'Requests', to: '/doctor/requests', icon: Inbox, badge: requests.filter(r => r.status === 'pending').length },
          { label: 'Recipes', to: '/doctor/recipes', icon: Utensils },
          { label: 'Corrections', to: '/doctor/data-review', icon: ClipboardCheck },
        ]}
      />
      <Joyride
        run={tour.run}
        stepIndex={tour.stepIndex}
        steps={tour.steps}
        onEvent={tour.onEvent}
        continuous
        options={{
          buttons: ['back', 'close', 'primary', 'skip'],
          primaryColor: '#02525D',
          zIndex: 10000,
          skipScroll: true,
        }}
      />
    </>
  );
}
