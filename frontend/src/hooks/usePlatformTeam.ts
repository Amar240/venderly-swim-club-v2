import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { inviteTeamMember, listTeam, removeTeamMember, resendTeamInvite, type TeamInviteResult } from "../lib/api";
import { describeTeamError } from "../lib/apiErrors";

const TEAM_KEY = ["platform", "team"];

export const usePlatformTeam = () => useQuery({ queryKey: TEAM_KEY, queryFn: listTeam });

const announceInvite = ({ member, inviteSent }: TeamInviteResult) => {
  if (inviteSent) toast.success(`Invite sent to ${member.email}.`);
  else toast.warning(`The invite to ${member.email} was not sent. Use Resend invite to try again.`, { duration: 10_000 });
};

const useRefreshTeam = () => {
  const queryClient = useQueryClient();
  // Also after an error: another Venderly admin may have changed the team meanwhile.
  return () => queryClient.invalidateQueries({ queryKey: TEAM_KEY });
};

export const useInviteTeamMember = () => {
  const refresh = useRefreshTeam();
  return useMutation({ mutationFn: inviteTeamMember, onSuccess: announceInvite, onSettled: refresh });
};

export const useResendTeamInvite = () => {
  const refresh = useRefreshTeam();
  return useMutation({
    mutationFn: resendTeamInvite,
    onSuccess: announceInvite,
    onError: (error) => {
      toast.error(describeTeamError(error));
    },
    onSettled: refresh
  });
};

export const useRemoveTeamMember = () => {
  const refresh = useRefreshTeam();
  return useMutation({ mutationFn: removeTeamMember, onSettled: refresh });
};
