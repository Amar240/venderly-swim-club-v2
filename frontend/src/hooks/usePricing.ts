import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchPricing, savePricing } from "../lib/api";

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

export const useSavePricing = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: savePricing,
    onSuccess: (saved) => queryClient.setQueryData(PRICING_KEY, saved)
  });
};
