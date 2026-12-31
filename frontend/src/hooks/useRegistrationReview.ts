import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchRegistrationsToReview, settleRegistration } from "../lib/api";

/** Under "memberships", so editing a household refreshes this list too. */
const REVIEW_KEY = ["memberships", "needs-review"];

export const useRegistrationsToReview = ({ enabled }: { enabled: boolean }) =>
  useQuery({ queryKey: REVIEW_KEY, queryFn: fetchRegistrationsToReview, enabled });

export const useSettleRegistration = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, note }: { membershipId: string; note: string }) => settleRegistration(membershipId, note),
    // Also after a refusal, because someone else may have settled it.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["memberships"] });
      void queryClient.invalidateQueries({ queryKey: ["members"] });
    }
  });
};
