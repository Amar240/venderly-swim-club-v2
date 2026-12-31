import { useRemoveClubAdmin } from "../hooks/usePlatformClubs";
import type { ClubAdminListItem } from "../lib/api";
import { describeRemoveAdminError, getErrorCode } from "../lib/apiErrors";
import { ConfirmRemovalDialog } from "./ConfirmRemovalDialog";

interface RemoveClubAdminProps {
  clubId: string;
  clubName: string;
  admin: ClubAdminListItem;
  isOnlyActiveAdmin: boolean;
  onClose: () => void;
}

export const RemoveClubAdmin = ({ clubId, clubName, admin, isOnlyActiveAdmin, onClose }: RemoveClubAdminProps) => {
  const remove = useRemoveClubAdmin(clubId);
  // The server also says so when the list on the screen was out of date. Confirming again then goes through.
  const isLast = isOnlyActiveAdmin || getErrorCode(remove.error) === "LAST_CLUB_ADMIN";
  const problem = remove.isError && getErrorCode(remove.error) !== "LAST_CLUB_ADMIN" ? describeRemoveAdminError(remove.error) : null;

  return (
    <ConfirmRemovalDialog
      name={admin.name}
      description={
        admin.isActive
          ? `They can no longer sign in to ${clubName}. If the account was never used, it is deleted and ${admin.email} can be used again. If it was used, it is switched off and the email stays in use.`
          : `This account is already switched off. If it was never used, it is deleted and ${admin.email} can be used again.`
      }
      warning={
        isLast
          ? `${admin.name} is the only active admin of ${clubName}. Nobody will be able to manage this club until you invite another admin.`
          : undefined
      }
      problem={problem}
      isPending={remove.isPending}
      onClose={onClose}
      onConfirm={() => remove.mutate({ admin, removeLastAdmin: isLast }, { onSuccess: onClose })}
    />
  );
};
