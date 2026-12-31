import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { checkInHousehold, fetchHouseholdPasses, lookUpPass, type PersonPass, replacePass } from "../lib/api";

const passesKey = (membershipId: string) => ["passes", membershipId];

export const useHouseholdPasses = (membershipId: string) =>
  useQuery({
    queryKey: passesKey(membershipId),
    queryFn: () => fetchHouseholdPasses(membershipId),
    // A pass is a way in, so forget the codes as soon as they are off the screen.
    gcTime: 0
  });

export const useReplacePass = (membershipId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: replacePass,
    gcTime: 0,
    onSuccess: (replaced) => {
      queryClient.setQueryData<PersonPass[]>(passesKey(membershipId), (passes) =>
        passes?.map((pass) => (pass.id === replaced.id ? replaced : pass))
      );
    }
  });
};

export const useLookUpPass = () => useMutation({ mutationFn: lookUpPass, gcTime: 0 });

export const useHouseholdCheckin = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, personIds }: { membershipId: string; personIds: string[] }) =>
      checkInHousehold(membershipId, personIds),
    onSettled: () => {
      // Not awaited, so the scanner is ready for the next person at once.
      for (const key of ["dashboard", "members", "memberships"]) void queryClient.invalidateQueries({ queryKey: [key] });
    }
  });
};
