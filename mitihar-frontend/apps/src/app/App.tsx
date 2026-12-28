import React from 'react';
import { RouterProvider } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { router } from './routes.tsx';
import { queryClient } from '../lib/queryClient';

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      {/* The offset keeps it above the phone's bottom navigation. */}
      <Toaster
        position="bottom-center"
        mobileOffset={{ bottom: 92 }}
        toastOptions={{
          style: {
            fontFamily: 'var(--font-sans)',
            fontSize: '15px',
            borderRadius: '14px',
            background: '#10282B',
            color: '#fff',
            border: '1px solid rgb(255 255 255 / 0.14)',
          },
        }}
      />
    </QueryClientProvider>
  );
}
