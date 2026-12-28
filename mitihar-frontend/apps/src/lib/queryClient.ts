import { QueryClient } from '@tanstack/react-query';

// Shared so that logout can clear it: the next user in this tab must not see cached patients.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,        // 1 minute — prevents hammering the API
      retry: 1,                    // retry failed requests once before erroring
      refetchOnWindowFocus: false, // doctors switch tabs constantly; no surprise refetches
    },
  },
});
