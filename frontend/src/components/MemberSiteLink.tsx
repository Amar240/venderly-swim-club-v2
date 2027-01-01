import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { useReplaceSiteLink, useSiteLink } from "../hooks/useSiteLink";
import { describeSiteLinkError } from "../lib/apiErrors";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

interface MemberSiteLinkProps {
  membershipId: string;
  householdName: string;
}

/** Safari copies only during the click itself, so it gets the promise of the link instead of waiting for it. */
const copyWhenReady = async (link: Promise<string>): Promise<void> => {
  if (typeof ClipboardItem === "undefined") return navigator.clipboard.writeText(await link);
  const text = link.then((url) => new Blob([url], { type: "text/plain" }));
  await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
};

/** A registered household's private link to the member site, to copy or replace. For club admins. */
export const MemberSiteLink = ({
  membershipId,
  householdName,
  children
}: MemberSiteLinkProps & { children?: ReactNode }) => {
  const siteLink = useSiteLink();
  const [isReplacing, setIsReplacing] = useState(false);
  /** Shown only when the browser refused to copy. */
  const [linkToCopy, setLinkToCopy] = useState<string | null>(null);

  const copyLink = async () => {
    setLinkToCopy(null);
    const link = siteLink.mutateAsync(membershipId);
    try {
      await copyWhenReady(link);
      toast.success("The link was copied.");
    } catch {
      // When the link itself did not load, the message below says why.
      setLinkToCopy(await link.catch(() => null));
    }
  };

  return (
    <section aria-label="Member site link" className="space-y-3 rounded-card border bg-card p-4">
      <div>
        <h3 className="text-sm font-semibold">Member site link</h3>
        <p className="text-sm text-muted-foreground">
          Opens this family's own page. Anyone who has the link can see and change their details, so send it only to them.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={siteLink.isPending} onClick={() => void copyLink()}>
          {siteLink.isPending ? "Copying…" : "Copy link"}
        </Button>
        <Button variant="outline" onClick={() => setIsReplacing(true)}>
          Replace link
        </Button>
      </div>
      {children}
      {siteLink.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {describeSiteLinkError(siteLink.error)}
        </p>
      ) : null}
      {linkToCopy ? (
        <div className="space-y-2" role="alert">
          <Label htmlFor="member-site-link">We couldn't copy the link. Select it and copy it yourself.</Label>
          <Input id="member-site-link" readOnly value={linkToCopy} onFocus={(event) => event.target.select()} />
        </div>
      ) : null}
      {isReplacing ? (
        <ReplaceLinkDialog
          membershipId={membershipId}
          householdName={householdName}
          onReplaced={() => {
            setLinkToCopy(null);
            siteLink.reset();
          }}
          onClose={() => setIsReplacing(false)}
        />
      ) : null}
    </section>
  );
};

const ReplaceLinkDialog = ({
  membershipId,
  householdName,
  onReplaced,
  onClose
}: MemberSiteLinkProps & { onReplaced: () => void; onClose: () => void }) => {
  const replace = useReplaceSiteLink();

  return (
    <Dialog open onOpenChange={(open) => !open && !replace.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Replace the {householdName}'s link?</DialogTitle>
          <DialogDescription>
            The old link stops working at once. Copy the new link afterwards and send it to the family.
          </DialogDescription>
        </DialogHeader>
        {replace.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {describeSiteLinkError(replace.error)}
          </p>
        ) : null}
        <DialogFooter className="gap-2 sm:gap-2 sm:space-x-0">
          <Button variant="outline" disabled={replace.isPending} onClick={onClose}>
            Keep the old link
          </Button>
          <Button
            variant="destructive"
            disabled={replace.isPending}
            onClick={() =>
              replace.mutate(membershipId, {
                onSuccess: () => {
                  toast.success("The link was replaced. Copy the new link and send it to the family.");
                  onReplaced();
                  onClose();
                }
              })
            }
          >
            {replace.isPending ? "Replacing…" : "Replace link"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
