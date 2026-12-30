import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { ClubDetailPanel } from "../components/ClubDetailPanel";
import { ClubStatusBadge } from "../components/ClubStatusBadge";
import { CreateClubDialog } from "../components/CreateClubDialog";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Skeleton } from "../components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../components/ui/table";
import { PLATFORM_CLUBS_KEY, useAdminInvites, usePlatformClubs } from "../hooks/usePlatformClubs";
import type { ClubAdmin, CreateClubResult, PlatformClub } from "../lib/api";
import { describePlatformError } from "../lib/apiErrors";
import { formatDay } from "../lib/formatDay";

const SKELETON_ROWS = 5;

const clubButtonId = (clubId: string) => `open-club-${clubId}`;

export const PlatformClubs = () => {
  const queryClient = useQueryClient();
  const clubsQuery = usePlatformClubs();
  const { announceInvite } = useAdminInvites();
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [openClubId, setOpenClubId] = useState<string | null>(null);
  const [adminsByClub, setAdminsByClub] = useState<Record<string, ClubAdmin[]>>({});

  const clubs = clubsQuery.data;
  const openClub = clubs?.find((club) => club.id === openClubId);

  const rememberAdmin = (clubId: string, admin: ClubAdmin) => {
    setAdminsByClub((current) => ({ ...current, [clubId]: [...(current[clubId] ?? []), admin] }));
    void queryClient.invalidateQueries({ queryKey: PLATFORM_CLUBS_KEY });
  };

  const handleCreated = ({ club, ...invite }: CreateClubResult) => {
    setIsCreating(false);
    rememberAdmin(club.id, invite.admin);
    announceInvite({ ...invite, clubId: club.id, done: "Club created." });
  };

  const retryButton = (
    <Button variant="outline" disabled={clubsQuery.isFetching} onClick={() => void clubsQuery.refetch()}>
      {clubsQuery.isFetching ? "Retrying…" : "Retry"}
    </Button>
  );

  const renderList = () => {
    if (!clubs) {
      return clubsQuery.isError ? (
        <ListMessage title="We couldn't load the clubs" action={retryButton} isAlert>
          {describePlatformError(clubsQuery.error)}
        </ListMessage>
      ) : (
        <ClubsTable isLoading>
          <SkeletonRows />
        </ClubsTable>
      );
    }

    if (clubs.length === 0) {
      return (
        <ListMessage
          title="No clubs yet"
          action={
            <Button variant="outline" onClick={() => setIsCreating(true)}>
              Create club
            </Button>
          }
        >
          Every club you create will appear here, with its staff and member counts.
        </ListMessage>
      );
    }

    return (
      <ClubsTable>
        {clubs.map((club) => (
          <ClubRow key={club.id} club={club} isOpen={club.id === openClubId} onOpen={() => setOpenClubId(club.id)} />
        ))}
      </ClubsTable>
    );
  };

  return (
    <main className="space-y-5 px-4 pb-12 pt-7 shell:px-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold tracking-title">
          Clubs
          {clubs ? (
            <span className="ml-2 font-sans text-sm font-normal tabular-nums tracking-normal text-muted-foreground">
              {clubs.length.toLocaleString()}
              <span className="sr-only"> in total</span>
            </span>
          ) : null}
        </h1>
        <Button ref={createButtonRef} onClick={() => setIsCreating(true)}>
          Create club
        </Button>
      </div>

      {clubs && clubsQuery.isError ? (
        <Card role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
          <p>This list may be out of date. {describePlatformError(clubsQuery.error)}</p>
          {retryButton}
        </Card>
      ) : null}

      <div className="flex items-start gap-5">
        <Card className="min-w-0 flex-1 overflow-hidden">{renderList()}</Card>
        {openClub ? (
          <ClubDetailPanel
            club={openClub}
            knownAdmins={adminsByClub[openClub.id] ?? []}
            onClose={() => setOpenClubId(null)}
            onInvited={(result) => {
              rememberAdmin(openClub.id, result.admin);
              announceInvite({ ...result, clubId: openClub.id, done: "Admin added." });
            }}
            returnFocus={() => document.getElementById(clubButtonId(openClub.id))?.focus()}
          />
        ) : null}
      </div>

      {isCreating ? (
        <CreateClubDialog
          onClose={() => setIsCreating(false)}
          onCreated={handleCreated}
          returnFocus={() => createButtonRef.current?.focus()}
        />
      ) : null}
    </main>
  );
};

const ClubsTable = ({ children, isLoading = false }: { children: ReactNode; isLoading?: boolean }) => (
  <>
    {isLoading ? (
      <p role="status" className="sr-only">
        Loading clubs
      </p>
    ) : null}
    <Table aria-label="Clubs" aria-busy={isLoading} className="min-w-[560px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Club</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Staff</TableHead>
          <TableHead className="text-right">Members</TableHead>
          <TableHead>Created</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  </>
);

const ClubRow = ({ club, isOpen, onOpen }: { club: PlatformClub; isOpen: boolean; onOpen: () => void }) => (
  // The row takes the click so the whole line works with a mouse. The button inside is what keyboards
  // and screen readers use, and its click reaches this same handler.
  <TableRow className="cursor-pointer" data-state={isOpen ? "selected" : undefined} onClick={onOpen}>
    <TableCell>
      <button
        type="button"
        id={clubButtonId(club.id)}
        aria-expanded={isOpen}
        className="rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <span className="block break-words font-medium">{club.name}</span>
        <span className="block break-words text-support text-muted-foreground">{club.slug}</span>
      </button>
    </TableCell>
    <TableCell>
      <ClubStatusBadge isActive={club.isActive} />
    </TableCell>
    <TableCell className="text-right tabular-nums">{club.staffCount.toLocaleString()}</TableCell>
    <TableCell className="text-right tabular-nums">{club.membershipCount.toLocaleString()}</TableCell>
    <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{formatDay(club.createdAt)}</TableCell>
  </TableRow>
);

/** Fades in after 100ms, so a fast answer never flashes grey bars. */
const SkeletonRows = () =>
  Array.from({ length: SKELETON_ROWS }, (_, row) => (
    <TableRow
      key={row}
      aria-hidden="true"
      className="delay-100 duration-150 animate-in fade-in fill-mode-backwards hover:bg-transparent"
    >
      <TableCell>
        <div className="flex h-11 flex-col justify-center gap-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-24" />
        </div>
      </TableCell>
      <TableCell>
        <Skeleton className="h-5 w-14" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-4 w-6" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-4 w-8" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-4 w-16" />
      </TableCell>
    </TableRow>
  ));

const ListMessage = ({
  title,
  children,
  action,
  isAlert = false
}: {
  title: string;
  children: ReactNode;
  action: ReactNode;
  isAlert?: boolean;
}) => (
  <div role={isAlert ? "alert" : undefined} className="flex flex-col items-center gap-2 px-6 py-12 text-center">
    <h2 className="font-display text-base font-semibold">{title}</h2>
    <p className="max-w-md text-sm text-muted-foreground">{children}</p>
    <div className="mt-2">{action}</div>
  </div>
);
