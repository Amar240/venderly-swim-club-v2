import { Compass } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { trackDemoTourEvent } from "../lib/tourAnalytics";
import { GuidedTour, TourWelcome, type GuidedTourStep } from "./GuidedTour";

const storageKey = (clubId: string): string => `splash-manager.public-tour.${clubId}`;

export const PublicDemoTour = ({
  clubId,
  canExploreAdmin
}: {
  clubId: string;
  canExploreAdmin: boolean;
}) => {
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);

  useEffect(() => {
    const firstOffer = window.sessionStorage.getItem(storageKey(clubId)) === null;
    setWelcomeOpen(firstOffer);
    if (firstOffer) {
      trackDemoTourEvent({ clubId, tour: "public", event: "tour_offered", dedupe: true });
    }
  }, [clubId]);

  const steps = useMemo<GuidedTourStep[]>(
    () => [
      {
        id: "summary",
        target: "[data-tour='public-summary']",
        title: "Your club at a glance",
        description: "These cards summarize memberships, members, families, and available guest passes."
      },
      {
        id: "membership-mix",
        target: "[data-tour='public-membership-mix']",
        title: "See your membership mix",
        description: "Understand how households are distributed across your club's membership plans."
      },
      {
        id: "roster",
        target: "[data-tour='public-roster']",
        title: "Explore households",
        description: "Search by name and review each household with its primary member, family members, plan, and guest passes."
      },
      {
        id: "next",
        target: canExploreAdmin ? "[data-tour='public-admin']" : "[data-tour='public-next-step']",
        title: canExploreAdmin ? "Try the working admin" : "Make the next move",
        description: canExploreAdmin
          ? "Open the full admin to try check-ins, live occupancy, member management, reports, and activity."
          : "Start a trial or schedule a guided demo when you are ready to bring Splash Manager to your club."
      }
    ],
    [canExploreAdmin]
  );

  const start = (): void => {
    setCurrentStep(0);
    setWelcomeOpen(false);
    setOpen(true);
    trackDemoTourEvent({ clubId, tour: "public", event: "tour_started" });
  };

  const dismiss = (): void => {
    window.sessionStorage.setItem(storageKey(clubId), "dismissed");
    setWelcomeOpen(false);
    setOpen(false);
    trackDemoTourEvent({
      clubId,
      tour: "public",
      event: "tour_skipped",
      stepId: steps[currentStep]?.id,
      stepNumber: currentStep + 1
    });
  };

  useEffect(() => {
    const step = steps[currentStep];
    if (!open || !step) return;
    trackDemoTourEvent({
      clubId,
      tour: "public",
      event: "tour_step_viewed",
      stepId: step.id,
      stepNumber: currentStep + 1,
      dedupe: true
    });
  }, [clubId, currentStep, open, steps]);

  const next = (): void => {
    if (currentStep === steps.length - 1) {
      window.sessionStorage.setItem(storageKey(clubId), "completed");
      setOpen(false);
      trackDemoTourEvent({ clubId, tour: "public", event: "tour_completed" });
      return;
    }
    setCurrentStep((step) => step + 1);
  };

  return (
    <>
      <button className="vld-button vld-button-ghost vld-tour-launcher" type="button" onClick={start}>
        <Compass aria-hidden="true" /> Take a quick tour
      </button>
      <TourWelcome
        open={welcomeOpen}
        eyebrow="Club dashboard tour"
        title="Want a quick look around?"
        description="We will show you what this sample club reveals and where to go next."
        actionLabel="Take the 2-minute tour"
        onStart={start}
        onDismiss={dismiss}
      />
      <GuidedTour
        open={open}
        steps={steps}
        currentStep={currentStep}
        onBack={() => setCurrentStep((step) => Math.max(0, step - 1))}
        onNext={next}
        onSkip={dismiss}
      />
    </>
  );
};
