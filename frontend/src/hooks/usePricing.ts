import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ClubPricing, fetchPricing, type PricingInput, savePricing } from "../lib/api";
import { authStore } from "../lib/auth";

const PRICING_KEY = ["admin", "settings", "pricing"];

/** Read fresh each time the page opens, then left alone, so a refresh cannot change prices under the admin's hands. */
export const usePricing = () =>
  useQuery({
    queryKey: PRICING_KEY,
    queryFn: fetchPricing,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false
  });

/** Saves the prices, then shows their season in the sidebar at once. */
export const savePricingAndSeason = async (input: PricingInput): Promise<ClubPricing> => {
  const saved = await savePricing(input);
  authStore.setSeasonYear(saved.seasonYear);
  return saved;
};

export const useSavePricing = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: savePricingAndSeason,
    onSuccess: (saved) => queryClient.setQueryData(PRICING_KEY, saved)
  });
};
