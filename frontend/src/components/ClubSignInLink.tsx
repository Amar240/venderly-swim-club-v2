import { Copy } from "lucide-react";
import { toast } from "sonner";
import { getClubSignInPath } from "../lib/signInPath";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

/** The address poolside staff open to reach their own club's PIN keypad. */
export const ClubSignInLink = ({ clubSlug }: { clubSlug: string }) => {
  const link = `${window.location.origin}${getClubSignInPath(clubSlug)}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Sign-in link copied.");
    } catch {
      toast.error("We couldn't copy the link. Select it and copy it yourself.");
    }
  };

  return (
    <Card className="shadow-none">
      <CardContent className="space-y-2 p-5">
        <Label htmlFor="club-sign-in-link">Staff sign-in link</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="club-sign-in-link"
            readOnly
            value={link}
            aria-describedby="club-sign-in-link-hint"
            onFocus={(event) => event.target.select()}
          />
          <Button type="button" variant="outline" onClick={() => void copyLink()}>
            <Copy aria-hidden="true" /> Copy link
          </Button>
        </div>
        <p id="club-sign-in-link-hint" className="text-xs text-muted-foreground">
          Poolside staff open this link to sign in with their PIN. PINs do not work anywhere else.
        </p>
      </CardContent>
    </Card>
  );
};
