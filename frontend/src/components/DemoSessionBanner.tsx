import { ArrowLeft, Compass, ExternalLink, KeyRound, Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "../hooks/useAuth";
import { postResetDemoActivity } from "../lib/api";
import { BOOKING_URL } from "../lib/marketingLinks";
import { queryClient } from "../lib/queryClient";
import { getClubSignInPath } from "../lib/signInPath";
import { trackDemoTourEvent } from "../lib/tourAnalytics";
import { useDemoAdminTour } from "./DemoAdminTour";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "./ui/dialog";

export const DemoSessionBanner = () => {
  const { staff, club, demoTempPin } = useAuth();
  const tour = useDemoAdminTour();
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  if (!staff?.demoAdmin) return null;

  const resetActivity = async (): Promise<void> => {
    setResetting(true);
    try {
      await postResetDemoActivity(staff.clubId);
      await queryClient.invalidateQueries();
      trackDemoTourEvent({ clubId: staff.clubId, tour: "admin", event: "demo_activity_reset" });
      toast.success("Sample pool activity has been reset");
      setResetOpen(false);
    } catch {
      toast.error("Could not reset sample activity");
    } finally {
      setResetting(false);
    }
  };

  return (
    <>
      <div className="border-b bg-accent-row px-4 py-2 text-sm text-brand-navy md:px-6" data-tour="demo-banner">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <b>You are exploring a Splash Manager demo</b>
          <div className="flex flex-wrap items-center gap-3">
            {tour ? (
              <button
                className="inline-flex min-h-11 items-center gap-1 border-0 bg-transparent p-0 font-semibold text-brand-primary hover:underline"
                type="button"
                onClick={tour.start}
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                {tour.completedSteps >= tour.totalSteps
                  ? "Restart product tour"
                  : `Product tour ${tour.completedSteps}/${tour.totalSteps}`}
              </button>
            ) : null}
            <button
              className="inline-flex min-h-11 items-center gap-1 border-0 bg-transparent p-0 font-semibold text-brand-primary hover:underline"
              type="button"
              onClick={() => setResetOpen(true)}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset pool activity
            </button>
            <details className="group relative">
              <summary className="cursor-pointer list-none font-semibold text-brand-primary hover:underline">
                Staff login details
              </summary>
              <div className="absolute left-0 top-8 z-50 w-80 rounded-lg border border-brand-border bg-white p-4 shadow-lg sm:left-auto sm:right-0">
                <div className="flex items-start gap-3">
                  <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" />
                  <div className="min-w-0 space-y-2">
                    <p>This is how staff would sign in to your club.</p>
                    {club ? (
                      <p className="break-all">
                        <b>Sign-in link:</b>{" "}
                        <a className="font-semibold text-brand-primary hover:underline" href={getClubSignInPath(club.slug)} target="_blank" rel="noopener noreferrer">
                          {`${window.location.host}${getClubSignInPath(club.slug)}`}
                        </a>
                      </p>
                    ) : null}
                    {demoTempPin ? (
                      <>
                        <p><b>One-time PIN:</b> <span className="font-mono text-lg">{demoTempPin}</span></p>
                        <p className="font-semibold text-brand-danger">Save this now. This PIN will not be shown again.</p>
                      </>
                    ) : (
                      <p className="text-slate-600">The PIN was shown when this demo session was first created. Your access has been restored automatically.</p>
                    )}
                  </div>
                </div>
              </div>
            </details>
            <Link className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-primary hover:underline" to={`/demo/${staff.clubId}/dashboard`}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to demo summary
            </Link>
            <a
              className="inline-flex items-center gap-1 font-semibold text-brand-primary hover:underline"
              href={BOOKING_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackDemoTourEvent({ clubId: staff.clubId, tour: "admin", event: "demo_booking_clicked" })}
            >
              Schedule your demo <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
      <Dialog open={resetOpen} onOpenChange={(open) => !resetting && setResetOpen(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset sample pool activity?</DialogTitle>
            <DialogDescription>
              This restores the original sample check-ins, guest activity, and reports. Memberships and profile edits stay as they are.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setResetOpen(false)} disabled={resetting}>Cancel</Button>
            <Button className="bg-brand-primary hover:bg-brand-primaryHover" onClick={() => void resetActivity()} disabled={resetting}>
              {resetting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RotateCcw className="h-4 w-4" aria-hidden="true" />}
              {resetting ? "Resetting..." : "Reset activity"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
