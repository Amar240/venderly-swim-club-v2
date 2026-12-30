import { type Query, QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 1_000,
      refetchOnWindowFocus: true
    }
  }
});

/** Refreshes a list every 10 seconds, but leaves an error on screen until the person retries. */
export const pollOnceLoaded = (query: Pick<Query, "state">): number | false =>
  query.state.data === undefined ? false : 10_000;
