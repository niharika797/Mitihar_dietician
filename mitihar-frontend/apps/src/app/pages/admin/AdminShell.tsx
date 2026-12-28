import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck, House, ReceiptIndianRupee, ScrollText, Stethoscope, Users, Utensils } from 'lucide-react';
import { Shell } from '../../components/layout/Shell';
import { useAuthStore } from '../../../stores/authStore';
import { adminApi } from '../../../lib/adminApi';
import { aqk } from '../../../lib/queryKeys';

export function AdminShell() {
  const userName = useAuthStore(s => s.user_name) ?? 'Admin';

  // Dishes doctors sent for everyone to use
  const { data: pendingFood = [] } = useQuery({
    queryKey: aqk.pendingFood(),
    queryFn: adminApi.listPendingFood,
    staleTime: 3 * 60 * 1000,
  });

  return (
    <Shell
      role="admin"
      userName={userName}
      items={[
        { label: 'Overview', to: '/admin/overview', icon: House },
        { label: 'Doctors', to: '/admin/doctors', icon: Stethoscope },
        { label: 'Patients', to: '/admin/patients', icon: Users },
        { label: 'Food list', to: '/admin/food-database', icon: Utensils, badge: pendingFood.length },
        { label: 'Corrections', to: '/admin/data-review', icon: ClipboardCheck },
        { label: 'Visits and codes', to: '/admin/billing', icon: ReceiptIndianRupee },
        { label: 'Activity log', to: '/admin/audit-logs', icon: ScrollText },
      ]}
    />
  );
}
