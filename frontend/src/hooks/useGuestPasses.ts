import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type GuestCounts, postGuestPasses, postVoidGuestPass } from "../lib/api";

const useRefreshPasses = () => {
  const queryClient = useQueryClient();
  // Also after an error: the pass may have been used at the gate a moment ago.
  return () =>
    Promise.all(["members", "memberships", "admin"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
};

export const useGrantGuestPasses = (membershipId: string) => {
  const refresh = useRefreshPasses();
  return useMutation({
    mutationFn: (body: GuestCounts & { note: string }) => postGuestPasses(membershipId, body),
    onSettled: refresh
  });
};

export const useVoidGuestPass = () => {
  const refresh = useRefreshPasses();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => postVoidGuestPass(id, note),
    onSettled: refresh
  });
};
