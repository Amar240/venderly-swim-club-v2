import { Loader2, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useAdminInvites } from "../hooks/usePlatformClubs";
import type { AdminInviteResult, ClubAdmin, PlatformClub } from "../lib/api";
import { formatDay } from "../lib/formatDay";
import { ClubStatusBadge } from "./ClubStatusBadge";
import { InviteAdminForm } from "./InviteAdminForm";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Sheet, SheetContent, SheetTitle } from "./ui/sheet";

// Tailwind's `xl`: the narrowest width where the sidebar, the table and this panel all fit.
const BESIDE_LIST_QUERY = "(min-width: 1280px)";
const HEADING_STYLE = "break-words font-display text-lg font-semibold";

interface ClubDetailPanelProps {
  club: PlatformClub;
  /** Only admins added while the page has been open: the API cannot list the others yet. */
  knownAdmins: ClubAdmin[];
  onClose: () => void;
  onInvited: (result: AdminInviteResult) => void;
  returnFocus: () => void;
}

export const ClubDetailPanel = (props: ClubDetailPanelProps) => {
  const { club, onClose, returnFocus } = props;
  const isBesideList = useMediaQuery(BESIDE_LIST_QUERY);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The sheet moves focus by itself. Beside the list, take keyboard users to the club they just opened.
  useEffect(() => {
    if (isBesideList) headingRef.current?.focus();
  }, [club.id, isBesideList]);

  if (!isBesideList) {
    return (
      <Sheet open onOpenChange={onClose}>
        <SheetContent
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus();
          }}
          className="w-full overflow-y-auto bg-card ease-out data-[state=open]:duration-200"
        >
          <ClubDetails {...props} heading={<SheetTitle className={HEADING_STYLE}>{club.name}</SheetTitle>} />
        </SheetContent>
      </Sheet>
    );
  }

  const closeBesideList = () => {
    onClose();
    returnFocus();
  };

  return (
    <Card
      role="complementary"
      aria-labelledby="club-detail-title"
      className="w-96 shrink-0 p-6"
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === "Escape") closeBesideList();
      }}
    >
      <ClubDetails
        {...props}
        onClose={closeBesideList}
        heading={
          <h2 ref={headingRef} id="club-detail-title" tabIndex={-1} className={`${HEADING_STYLE} focus:outline-none`}>
            {club.name}
          </h2>
        }
      />
    </Card>
  );
};

const ClubDetails = ({
  club,
  knownAdmins,
  onClose,
  onInvited,
  heading
}: ClubDetailPanelProps & { heading: ReactNode }) => (
  <>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        {heading}
        <p className="break-words text-support text-muted-foreground">{club.slug}</p>
        <ClubStatusBadge isActive={club.isActive} />
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="-mr-2 -mt-2 shrink-0"
        aria-label="Close club details"
        title="Close club details"
        onClick={onClose}
      >
        <X aria-hidden="true" />
      </Button>
    </div>

    <dl className="mt-4 text-sm">
      <Fact label="Staff" value={club.staffCount.toLocaleString()} />
      <Fact label="Members" value={club.membershipCount.toLocaleString()} />
      <Fact label="Created" value={formatDay(club.createdAt)} />
    </dl>

    <section aria-labelledby="club-admins-title" className="mt-4 border-t border-hairline pt-4">
      <h3 id="club-admins-title" className="text-support font-medium text-muted-foreground">
        Admins
      </h3>
      {knownAdmins.length > 0 ? (
        <ul className="mt-1">
          {knownAdmins.map((admin) => (
            <AdminRow key={admin.id} clubId={club.id} admin={admin} />
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-xs text-muted-foreground">
        Only admins you invite while this page is open are listed. Earlier admins are not shown yet.
      </p>
    </section>

    <section className="mt-5 border-t border-hairline pt-4">
      <h3 id="invite-admin-title" className="mb-3 text-support font-medium text-muted-foreground">
        Invite another admin
      </h3>
      <InviteAdminForm key={club.id} clubId={club.id} onInvited={onInvited} />
    </section>
  </>
);

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="flex justify-between gap-3 py-2">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="tabular-nums">{value}</dd>
  </div>
);

const AdminRow = ({ clubId, admin }: { clubId: string; admin: ClubAdmin }) => {
  const { resend } = useAdminInvites();

  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="break-words text-sm">{admin.name}</p>
        <p className="break-words text-support text-muted-foreground">{admin.email}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="shrink-0"
        aria-label={`Resend invite to ${admin.name}`}
        disabled={resend.isPending}
        onClick={() => resend.mutate({ clubId, admin })}
      >
        {resend.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        Resend invite
      </Button>
    </li>
  );
};
