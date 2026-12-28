import { QueryClient } from "@tanstack/react-query";

// Shared so that every way of signing out can clear the last patient's cached data.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 1000 * 60 * 5 },
  },
});
