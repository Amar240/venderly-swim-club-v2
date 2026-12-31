import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { ConfirmRemovalDialog } from "../components/ConfirmRemovalDialog";
import { InviteTeamMemberDialog } from "../components/InviteTeamMemberDialog";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Skeleton } from "../components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../components/ui/table";
import { useAuth } from "../hooks/useAuth";
import { usePlatformTeam, useRemoveTeamMember, useResendTeamInvite } from "../hooks/usePlatformTeam";
import type { TeamMember } from "../lib/api";
import { describeTeamError } from "../lib/apiErrors";
import { formatDay, formatDayTime } from "../lib/formatDay";

const describeLastSignIn = ({ lastSignInAt, status }: TeamMember): string => {
  if (lastSignInAt) return formatDayTime(lastSignInAt);
  // Sign-ins from before the date was saved are not known.
  return status === "invited" ? "Not yet" : "Not recorded";
};

export const PlatformTeam = () => {
  const { staff } = useAuth();
  const teamQuery = usePlatformTeam();
  const [isInviting, setIsInviting] = useState(false);
  const [toRemove, setToRemove] = useState<TeamMember | null>(null);
  const team = teamQuery.data;

  const retryButton = (
    <Button variant="outline" disabled={teamQuery.isFetching} onClick={() => void teamQuery.refetch()}>
      {teamQuery.isFetching ? "Retrying…" : "Retry"}
    </Button>
  );

  const renderTeam = () => {
    if (team) {
      return (
        <TeamTable>
          {team.map((member) => (
            <TeamRow key={member.id} member={member} isSelf={member.id === staff?.id} onRemove={() => setToRemove(member)} />
          ))}
        </TeamTable>
      );
    }
    if (teamQuery.isError) {
      return (
        <div role="alert" className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <h2 className="font-display text-base font-semibold">We couldn't load the team</h2>
          <p className="max-w-md text-sm text-muted-foreground">{describeTeamError(teamQuery.error)}</p>
          <div className="mt-2">{retryButton}</div>
        </div>
      );
    }
    return (
      <TeamTable isLoading>
        <SkeletonRows />
      </TeamTable>
    );
  };

  return (
    <main className="space-y-5 px-4 pb-12 pt-7 shell:px-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-title">Team</h1>
          <p className="mt-1 text-sm text-muted-foreground">People who can manage every club.</p>
        </div>
        <Button onClick={() => setIsInviting(true)}>Invite a Venderly admin</Button>
      </div>

      {team && teamQuery.isError ? (
        <Card role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
          <p>This list may be out of date. {describeTeamError(teamQuery.error)}</p>
          {retryButton}
        </Card>
      ) : null}

      <Card className="overflow-hidden">{renderTeam()}</Card>

      {isInviting ? <InviteTeamMemberDialog onClose={() => setIsInviting(false)} /> : null}
      {toRemove ? <RemoveTeamMember member={toRemove} onClose={() => setToRemove(null)} /> : null}
    </main>
  );
};

const TeamTable = ({ children, isLoading = false }: { children: ReactNode; isLoading?: boolean }) => (
  <>
    {isLoading ? (
      <p role="status" className="sr-only">
        Loading the team
      </p>
    ) : null}
    <Table aria-label="Venderly admins" aria-busy={isLoading} className="min-w-[760px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Name</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Added</TableHead>
          <TableHead>Last sign-in</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  </>
);

const TeamRow = ({ member, isSelf, onRemove }: { member: TeamMember; isSelf: boolean; onRemove: () => void }) => {
  const resend = useResendTeamInvite();

  return (
    <TableRow>
      <TableCell>
        <span className="block break-words font-medium">
          {member.name}
          {isSelf ? " (you)" : ""}
        </span>
        <span className="block break-words text-support text-muted-foreground">{member.email}</span>
      </TableCell>
      <TableCell>
        {member.status === "active" ? <Badge variant="success">Active</Badge> : <Badge variant="warning">Invited</Badge>}
      </TableCell>
      <TableCell className="tabular-nums text-muted-foreground">
        <span className="block whitespace-nowrap">{formatDay(member.addedAt)}</span>
        <span className="block text-support">{member.addedBy ? `by ${member.addedBy}` : "at server setup"}</span>
      </TableCell>
      <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{describeLastSignIn(member)}</TableCell>
      <TableCell>
        <div className="flex justify-end gap-2">
          {member.status === "invited" ? (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Resend invite to ${member.name}`}
              disabled={resend.isPending}
              onClick={() => resend.mutate(member.id)}
            >
              {resend.isPending ? "Sending…" : "Resend invite"}
            </Button>
          ) : null}
          {isSelf ? null : (
            <Button variant="outline" size="sm" aria-label={`Remove ${member.name}`} onClick={onRemove}>
              Remove
            </Button>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
};

const RemoveTeamMember = ({ member, onClose }: { member: TeamMember; onClose: () => void }) => {
  const remove = useRemoveTeamMember();

  return (
    <ConfirmRemovalDialog
      name={member.name}
      description={
        member.status === "invited"
          ? `This cancels the invite to ${member.email}. You can invite them again later.`
          : `${member.email} is signed out at once and can no longer open any club. You can invite them again later.`
      }
      problem={remove.isError ? describeTeamError(remove.error) : null}
      isPending={remove.isPending}
      onClose={onClose}
      onConfirm={() =>
        remove.mutate(member.id, {
          onSuccess: () => {
            toast.success(`${member.name} was removed from the team.`);
            onClose();
          }
        })
      }
    />
  );
};

/** Fades in after 100ms, so a fast answer never flashes grey bars. */
const SkeletonRows = () =>
  Array.from({ length: 3 }, (_, row) => (
    <TableRow
      key={row}
      aria-hidden="true"
      className="delay-100 duration-150 animate-in fade-in fill-mode-backwards hover:bg-transparent"
    >
      {["w-40", "w-14", "w-20", "w-24", "w-20"].map((width, cell) => (
        <TableCell key={cell}>
          <Skeleton className={`h-5 ${width}`} />
        </TableCell>
      ))}
    </TableRow>
  ));
