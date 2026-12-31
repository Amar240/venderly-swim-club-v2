import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { checkRegistrationPayment, fetchRegistrationsToReview, settleRegistration } from "../lib/api";

/** Under "memberships", so editing a household refreshes this list too. */
const REVIEW_KEY = ["memberships", "needs-review"];

export const useRegistrationsToReview = ({ enabled }: { enabled: boolean }) =>
  useQuery({ queryKey: REVIEW_KEY, queryFn: fetchRegistrationsToReview, enabled });

const refreshHouseholds = (queryClient: QueryClient): void => {
  void queryClient.invalidateQueries({ queryKey: ["memberships"] });
  void queryClient.invalidateQueries({ queryKey: ["members"] });
};

export const useCheckRegistrationPayment = () => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: checkRegistrationPayment, onSettled: () => refreshHouseholds(queryClient) });
};

export const useSettleRegistration = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: settleRegistration,
    // Also after a refusal, because someone else may have settled it.
    onSettled: () => refreshHouseholds(queryClient)
  });
};
