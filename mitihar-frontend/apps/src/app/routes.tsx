import { createBrowserRouter, redirect } from 'react-router';
import { Login } from './pages/Login';
import { RequireAuth } from './components/auth/RequireAuth';

export const router = createBrowserRouter([
  {
    path: '/',
    Component: Login,
  },

  // ── Doctor routes — protected by RequireAuth ──────────────────────────────
  {
    path: '/doctor',
    HydrateFallback: () => null,
    element: <RequireAuth allowedRole="doctor" />,
    children: [
      {
        lazy: async () => ({ Component: (await import('./pages/doctor/DoctorShell')).DoctorShell }),
        children: [
          { index: true, loader: () => redirect('/doctor/overview') },
          { path: 'overview', lazy: async () => ({ Component: (await import('./pages/doctor/Overview')).DoctorOverview }) },
          { path: 'patients', lazy: async () => ({ Component: (await import('./pages/doctor/Patients')).Patients }) },
          { path: 'patients/:id', lazy: async () => ({ Component: (await import('./pages/doctor/PatientDetail')).PatientDetail }) },
          { path: 'requests', lazy: async () => ({ Component: (await import('./pages/doctor/Requests')).Requests }) },
          { path: 'recipes', lazy: async () => ({ Component: (await import('./pages/doctor/Recipes')).Recipes }) },
          { path: 'data-review', lazy: async () => ({ Component: (await import('./pages/doctor/DataReview')).DataReview }) },
          { path: 'settings', lazy: async () => ({ Component: (await import('./pages/doctor/Settings')).DoctorSettings }) },
        ],
      },
    ],
  },

  // ── Admin routes — protected by RequireAuth ───────────────────────────────
  {
    path: '/admin',
    HydrateFallback: () => null,
    element: <RequireAuth allowedRole="admin" />,
    children: [
      {
        lazy: async () => ({ Component: (await import('./pages/admin/AdminShell')).AdminShell }),
        children: [
          { index: true, loader: () => redirect('/admin/overview') },
          { path: 'overview', lazy: async () => ({ Component: (await import('./pages/admin/AdminOverview')).AdminOverview }) },
          { path: 'doctors', lazy: async () => ({ Component: (await import('./pages/admin/AdminDoctors')).AdminDoctors }) },
          { path: 'patients', lazy: async () => ({ Component: (await import('./pages/admin/AdminPatients')).AdminPatients }) },
          { path: 'food-database', lazy: async () => ({ Component: (await import('./pages/admin/FoodDatabase')).FoodDatabase }) },
          { path: 'data-review', lazy: async () => ({ Component: (await import('./pages/admin/DataReview')).DataReview }) },
          { path: 'billing', lazy: async () => ({ Component: (await import('./pages/admin/Billing')).AdminBilling }) },
          { path: 'audit-logs', lazy: async () => ({ Component: (await import('./pages/admin/AuditLogs')).AuditLogs }) },
          { path: 'settings', lazy: async () => ({ Component: (await import('./pages/admin/AdminSettings')).AdminSettings }) },
        ],
      },
    ],
  },
]);
