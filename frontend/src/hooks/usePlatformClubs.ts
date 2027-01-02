import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  type AdminInviteResult,
  type ClubAdmin,
  createWebhookSecret,
  fetchTestPayments,
  fetchWelcomeProgress,
  getRegistrationEvent,
  listClubAdmins,
  listClubs,
  listRegistrationEvents,
  type PlatformClub,
  processRegistrationEvent,
  removeClubAdmin,
  removeGhlToken,
  resendAdminInvite,
  setContactEmail,
  setGhlLocationId,
  setGhlToken,
  startWelcomeEmails,
  testGhlToken,
  type WelcomeEmailProgress
} from "../lib/api";
import { describePlatformError } from "../lib/apiErrors";
import { describeRegistrationFailure } from "../lib/registrationFailures";
import { describeStarted } from "../lib/welcomeEmail";

export const PLATFORM_CLUBS_KEY = ["platform", "clubs"];

export const usePlatformClubs = () => useQuery({ queryKey: PLATFORM_CLUBS_KEY, queryFn: listClubs });

// Starts with the clubs key, so refreshing the clubs refreshes an open admin list too.
export const useClubAdmins = (clubId: string) =>
  useQuery({ queryKey: [...PLATFORM_CLUBS_KEY, clubId, "admins"], queryFn: () => listClubAdmins(clubId) });

export const useRegistrationEvents = (clubId: string) =>
  useQuery({
    queryKey: [...PLATFORM_CLUBS_KEY, clubId, "registration-events"],
    queryFn: () => listRegistrationEvents(clubId)
  });

/**
 * Loads once per opening and never by itself again, because the server records every load as a view.
 * The key does not start with the clubs key, so refreshing the clubs leaves it alone.
 */
export const useRegistrationEvent = (clubId: string, eventId: string) =>
  useQuery({
    queryKey: ["platform", "registration-event", clubId, eventId],
    queryFn: () => getRegistrationEvent(clubId, eventId),
    staleTime: Infinity,
    gcTime: 0, // Forget the family's details as soon as the dialog closes.
    retry: false
  });

export const useProcessRegistrationEvent = (clubId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (eventId: string) => processRegistrationEvent(clubId, eventId),
    onSuccess: ({ status, errorMessage }) => {
      if (status === "PROCESSED") toast.success("Registration processed.");
      else toast.error(`The registration was not processed. ${describeRegistrationFailure(errorMessage)}`.trim());
    },
    onError: (error) => {
      toast.error(describePlatformError(error));
    },
    // The clubs too, because their membership count can change. Their key covers this list.
    onSettled: () => queryClient.invalidateQueries({ queryKey: PLATFORM_CLUBS_KEY })
  });
};

export const useSetGhlLocationId = (clubId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ghlLocationId: string | null) => setGhlLocationId(clubId, ghlLocationId),
    onSuccess: (saved) => {
      queryClient.setQueryData<PlatformClub[]>(PLATFORM_CLUBS_KEY, (clubs) =>
        clubs?.map((club) => (club.id === saved.id ? { ...club, ...saved } : club))
      );
      toast.success(saved.ghlLocationId ? "Location ID saved." : "Location ID removed.");
    }
  });
};

export const useCreateWebhookSecret = (clubId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => createWebhookSecret(clubId),
    gcTime: 0, // Forget the secret as soon as the panel closes.
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: PLATFORM_CLUBS_KEY })
  });
};

export const useSetGhlToken = (clubId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => setGhlToken(clubId, token),
    gcTime: 0, // Forget the token as soon as the dialog closes.
    onSuccess: () => {
      toast.success("API token saved.");
      return queryClient.invalidateQueries({ queryKey: PLATFORM_CLUBS_KEY });
    }
  });
};

export const useRemoveGhlToken = (clubId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => removeGhlToken(clubId),
    onSuccess: () => {
      toast.success("API token removed.");
      return queryClient.invalidateQueries({ queryKey: PLATFORM_CLUBS_KEY });
    }
  });
};

/** The results are saved with the club, so refreshing the clubs is what shows them. */
export const useTestGhlToken = (clubId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => testGhlToken(clubId),
    // After an error too, because someone may have changed or removed the token meanwhile.
    onSettled: () => queryClient.invalidateQueries({ queryKey: PLATFORM_CLUBS_KEY })
  });
};

export const useFetchTestPayments = (clubId: string) =>
  useMutation({
    mutationFn: (contactId: string) => fetchTestPayments(clubId, contactId),
    gcTime: 0 // Forget the payments as soon as the dialog closes.
  });

const welcomeEmailsKey = (clubId: string) => [...PLATFORM_CLUBS_KEY, clubId, "welcome-emails"];

export const useWelcomeEmails = (clubId: string) =>
  useQuery({ queryKey: welcomeEmailsKey(clubId), queryFn: () => fetchWelcomeProgress(clubId) });

export const useStartWelcomeEmails = (clubId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => startWelcomeEmails(clubId),
    onSuccess: (progress) => {
      queryClient.setQueryData<WelcomeEmailProgress>(welcomeEmailsKey(clubId), progress);
      toast.success(describeStarted(progress));
    }
  });
};

export const useSetContactEmail = (clubId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (contactEmail: string | null) => setContactEmail(clubId, contactEmail),
    onSuccess: (progress) => {
      queryClient.setQueryData<WelcomeEmailProgress>(welcomeEmailsKey(clubId), progress);
      toast.success(progress.contactEmail ? "Contact email saved." : "Contact email removed.");
    }
  });
};

export const useRemoveClubAdmin = (clubId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ admin, removeLastAdmin }: { admin: ClubAdmin; removeLastAdmin: boolean }) =>
      removeClubAdmin(clubId, admin.id, removeLastAdmin),
    onSuccess: (outcome, { admin }) => {
      if (outcome === "deleted") toast.success(`${admin.name} was removed. ${admin.email} can be used again.`);
      else toast.success(`${admin.name} was switched off. The account has history, so ${admin.email} stays in use.`);
    },
    // After an error too: the list may have been out of date. The key covers the clubs' staff counts.
    onSettled: () => queryClient.invalidateQueries({ queryKey: PLATFORM_CLUBS_KEY })
  });
};

type ResendInput = { clubId: string; admin: ClubAdmin };
type InviteOutcome = AdminInviteResult & { clubId: string; done: string };

/** Resending an invite, plus the toast that follows every invite: a quiet success, or a warning with a way to retry. */
export const useAdminInvites = () => {
  const resend = useMutation({
    mutationFn: ({ clubId, admin }: ResendInput) => resendAdminInvite(clubId, admin.id),
    onSuccess: (result, { clubId }) => announceInvite({ ...result, clubId, done: "" }),
    onError: (error) => {
      toast.error(describePlatformError(error));
    }
  });

  /** `done` is the sentence about what was saved, such as "Club created." */
  const announceInvite = ({ admin, inviteSent, clubId, done }: InviteOutcome) => {
    if (inviteSent) {
      toast.success(`${done} Invite sent to ${admin.email}.`.trim());
      return;
    }
    toast.warning(`${done} The invite to ${admin.email} was not sent.`.trim(), {
      duration: Infinity, // It holds the next step, so it stays until it is used or closed.
      closeButton: true,
      classNames: {
        // Sonner draws a 20px circle. The ::after area brings the touch target to 44px.
        closeButton: "min-h-0 after:absolute after:-inset-3 after:content-['']",
        actionButton: "!rounded-lg !bg-primary !text-primary-foreground"
      },
      action: { label: "Resend invite", onClick: () => resend.mutate({ clubId, admin }) }
    });
  };

  return { resend, announceInvite };
};
