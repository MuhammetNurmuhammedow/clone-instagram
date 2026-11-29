"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { useEffect, useRef, useState } from "react";
import api from "@/lib/api";
import { RealtimeProvider } from "@/lib/realtime";
import { useAuthStore } from "@/store/authStore";
import type { User } from "@/types";

function AuthSync() {
  const { hasHydrated, isAuthenticated, setUser } = useAuthStore();
  const syncedRef = useRef(false);

  useEffect(() => {
    if (!hasHydrated || !isAuthenticated || syncedRef.current) return;
    syncedRef.current = true;
    api
      .get<User>("/users/me")
      .then(({ data }) => setUser(data))
      .catch(() => {});
  }, [hasHydrated, isAuthenticated, setUser]);

  return null;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 5 * 60_000,
            retry: 2,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthSync />
      <RealtimeProvider>{children}</RealtimeProvider>
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
