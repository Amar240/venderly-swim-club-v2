import { getClubSignInPath } from "../lib/signInPath";
import { CopyField } from "./CopyField";
import { Card, CardContent } from "./ui/card";

/** The address poolside staff open to reach their own club's PIN keypad. */
export const ClubSignInLink = ({ clubSlug }: { clubSlug: string }) => (
  <Card className="shadow-none">
    <CardContent className="p-5">
      <CopyField
        id="club-sign-in-link"
        label="Staff sign-in link"
        value={`${window.location.origin}${getClubSignInPath(clubSlug)}`}
        hint="Poolside staff open this link to sign in with their PIN. PINs do not work anywhere else."
        copies="link"
      />
    </CardContent>
  </Card>
);
