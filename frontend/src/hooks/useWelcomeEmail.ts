import { useMutation, useQueryClient } from "@tanstack/react-query";
import { sendWelcomeEmail } from "../lib/api";

export const useSendWelcomeEmail = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: sendWelcomeEmail,
    // The member details show how it went, also after a refusal.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["members", "detail"] })
  });
};
