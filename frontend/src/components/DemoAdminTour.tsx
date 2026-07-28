import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { api, fetchMemberships, type ActiveCheckinsResponse } from "../lib/api";
import { BOOKING_URL } from "../lib/marketingLinks";
import { trackDemoTourEvent } from "../lib/tourAnalytics";
import {
  DEMO_CHECKIN_COMPLETED_EVENT,
  requestDemoMemberSearch,
  type DemoCheckinCompletedDetail
} from "../lib/tourEvents";
import { GuidedTour, TourCompletion, TourWelcome, type GuidedTourStep } from "./GuidedTour";

type AdminTourStep = GuidedTourStep & { path: string; requiresCheckin?: boolean };

const ADMIN_TOUR_STEPS: AdminTourStep[] = [
  {
    id: "occupancy",
    path: "/dashboard",
    target: "[data-tour='admin-occupancy']",
    title: "Know who is in the pool",
    description: "See live occupancy and capacity at a glance. This number changes as members and guests check in or sign out."
  },
  {
    id: "checkin",
    path: "/dashboard",
    target: "[data-tour='admin-member-search']",
    title: "Try a member check-in",
    description: "Search for a sample member, open their household, and use Check in. This step advances only after the check-in succeeds.",
    requiresCheckin: true
  },
  {
    id: "occupancy-updated",
    path: "/dashboard",
    target: "[data-tour='admin-occupancy']",
    title: "The pool count changed",
    description: "The successful check-in is already reflected in live occupancy and capacity. Every connected staff view receives the same current information."
  },
  {
    id: "activity",
    path: "/dashboard",
    target: "[data-tour='admin-live-activity']",
    title: "Follow activity as it happens",
    description: "Current swimmers and recent activity give gate staff a shared, up-to-date view of the pool."
  },
  {
    id: "members",
    path: "/members",
    target: "[data-tour='admin-members']",
    title: "Manage households",
    description: "Search memberships, review family members, update details, and manage guest passes from one roster."
  },
  {
    id: "reports",
    path: "/reports",
    target: "[data-tour='admin-reports']",
    title: "Understand club patterns",
    description: "Reports reveal attendance trends, peak hours, engagement, capacity, guest activity, and operational insights."
  },
  {
    id: "demo-tools",
    path: "/reports",
    target: "[data-tour='demo-banner']",
    title: "Your demo stays connected",
    description: "Return to the demo summary, find staff login details, restart this tour, or schedule time with the Splash Manager team."
  }
];

type DemoAdminTourContextValue = {
  active: boolean;
  completedSteps: number;
  totalSteps: number;
  start: () => void;
};

const DemoAdminTourContext = createContext<DemoAdminTourContextValue | null>(null);

const storageKey = (clubId: string): string => `splash-manager.admin-tour.${clubId}`;
const welcomeStorageKey = (clubId: string): string => `splash-manager.admin-tour-welcome.${clubId}`;

const readProgress = (clubId: string): number => {
  const value = Number.parseInt(window.sessionStorage.getItem(storageKey(clubId)) ?? "0", 10);
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), ADMIN_TOUR_STEPS.length) : 0;
};

export const DemoAdminTourProvider = ({ children }: PropsWithChildren) => {
  const { staff } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const clubId = staff?.demoAdmin ? staff.clubId : "";
  const [active, setActive] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [completedSteps, setCompletedSteps] = useState(0);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [checkedInName, setCheckedInName] = useState("");
  const isCheckinStep = active && ADMIN_TOUR_STEPS[currentStep]?.id === "checkin";
  const suggestionQuery = useQuery({
    queryKey: ["demo-tour", "checkin-suggestion", clubId],
    enabled: Boolean(clubId && isCheckinStep),
    staleTime: 0,
    queryFn: async () => {
      const [memberships, activeResponse] = await Promise.all([
        fetchMemberships({}),
        api.get<ActiveCheckinsResponse>("/dashboard/active")
      ]);
      const activePersonIds = new Set(activeResponse.data.persons.map((person) => person.personId));

      return memberships.memberships.find(
        (membership) =>
          Boolean(membership.accountHolderPersonId) &&
          !activePersonIds.has(membership.accountHolderPersonId!)
      ) ?? null;
    }
  });
  const suggestedMember = suggestionQuery.data ?? null;

  useEffect(() => {
    if (!clubId) {
      setActive(false);
      setWelcomeOpen(false);
      setCompletedSteps(0);
      return;
    }

    const progress = readProgress(clubId);
    setCompletedSteps(progress);
    setWelcomeOpen(progress === 0 && window.sessionStorage.getItem(welcomeStorageKey(clubId)) === null);
    if (progress === 0) {
      trackDemoTourEvent({ clubId, tour: "admin", event: "tour_offered", dedupe: true });
    }
  }, [clubId]);

  const start = (): void => {
    const progress = clubId ? readProgress(clubId) : 0;
    const nextStep = progress >= ADMIN_TOUR_STEPS.length ? 0 : progress;
    setCurrentStep(nextStep);
    setCompletedSteps(nextStep);
    setWelcomeOpen(false);
    setCompletionOpen(false);
    setActive(true);
    trackDemoTourEvent({ clubId, tour: "admin", event: "tour_started" });
  };

  useEffect(() => {
    if (!active) return;
    const step = ADMIN_TOUR_STEPS[currentStep];
    if (step && location.pathname !== step.path) {
      navigate(step.path);
    }
  }, [active, currentStep, location.pathname, navigate]);

  const saveProgress = (value: number): void => {
    if (clubId) window.sessionStorage.setItem(storageKey(clubId), String(value));
    setCompletedSteps(value);
  };

  const finish = (): void => {
    saveProgress(ADMIN_TOUR_STEPS.length);
    setActive(false);
    setCompletionOpen(true);
    trackDemoTourEvent({ clubId, tour: "admin", event: "tour_completed" });
  };

  const next = (): void => {
    const progress = currentStep + 1;
    saveProgress(progress);
    if (progress >= ADMIN_TOUR_STEPS.length) {
      finish();
      return;
    }
    setCurrentStep(progress);
  };

  useEffect(() => {
    if (!active) return;
    const step = ADMIN_TOUR_STEPS[currentStep];
    if (!step) return;
    trackDemoTourEvent({
      clubId,
      tour: "admin",
      event: "tour_step_viewed",
      stepId: step.id,
      stepNumber: currentStep + 1,
      dedupe: true
    });
  }, [active, clubId, currentStep]);

  useEffect(() => {
    const handleCheckin = (event: Event): void => {
      if (!active || ADMIN_TOUR_STEPS[currentStep]?.id !== "checkin") return;
      const detail = (event as CustomEvent<DemoCheckinCompletedDetail>).detail;
      setCheckedInName(detail.personName);
      const nextStep = currentStep + 1;
      saveProgress(nextStep);
      trackDemoTourEvent({
        clubId,
        tour: "admin",
        event: "tour_action_completed",
        stepId: "checkin",
        stepNumber: currentStep + 1
      });
      setCurrentStep(nextStep);
    };

    window.addEventListener(DEMO_CHECKIN_COMPLETED_EVENT, handleCheckin);
    return () => window.removeEventListener(DEMO_CHECKIN_COMPLETED_EVENT, handleCheckin);
  }, [active, clubId, currentStep]);

  const value = useMemo<DemoAdminTourContextValue>(
    () => ({ active, completedSteps, totalSteps: ADMIN_TOUR_STEPS.length, start }),
    [active, completedSteps]
  );

  return (
    <DemoAdminTourContext.Provider value={value}>
      {children}
      {clubId ? (
        <>
          <TourWelcome
            open={welcomeOpen}
            eyebrow="Full admin tour"
            title="Run the club for yourself."
            description="Take a short guided tour through the real workflows your staff and board would use every day."
            actionLabel="Start the tour"
            onStart={start}
            onDismiss={() => {
              window.sessionStorage.setItem(welcomeStorageKey(clubId), "dismissed");
              setWelcomeOpen(false);
            }}
          >
            <p className="guided-tour-welcome-note">About 3 minutes. You can exit or restart at any time.</p>
          </TourWelcome>
          <GuidedTour
            open={active}
            steps={ADMIN_TOUR_STEPS}
            currentStep={currentStep}
            onBack={() => setCurrentStep((step) => Math.max(0, step - 1))}
            onNext={next}
            interactive={Boolean(ADMIN_TOUR_STEPS[currentStep]?.requiresCheckin)}
            nextDisabled={Boolean(ADMIN_TOUR_STEPS[currentStep]?.requiresCheckin)}
            nextLabel={ADMIN_TOUR_STEPS[currentStep]?.requiresCheckin ? "Check in a member" : undefined}
            actionMessage={
              ADMIN_TOUR_STEPS[currentStep]?.requiresCheckin
                ? suggestedMember
                  ? (
                      <>
                        Try <strong>{suggestedMember.accountHolderName}</strong>. Use the name below, open their household,
                        then choose Check In.
                      </>
                    )
                  : suggestionQuery.isLoading
                    ? "Finding an available sample member..."
                    : "Search above, open a household, then choose an available member."
                : ADMIN_TOUR_STEPS[currentStep]?.id === "occupancy-updated" && checkedInName
                  ? `${checkedInName} is now included in the live pool count.`
                  : undefined
            }
            actionButtonLabel={suggestedMember ? `Use ${suggestedMember.accountHolderName}` : undefined}
            onAction={
              suggestedMember
                ? () => requestDemoMemberSearch(suggestedMember.accountHolderName)
                : undefined
            }
            onSkipAction={ADMIN_TOUR_STEPS[currentStep]?.requiresCheckin ? next : undefined}
            onSkip={() => {
              trackDemoTourEvent({
                clubId,
                tour: "admin",
                event: "tour_skipped",
                stepId: ADMIN_TOUR_STEPS[currentStep]?.id,
                stepNumber: currentStep + 1
              });
              setActive(false);
            }}
          />
          <TourCompletion
            open={completionOpen}
            title="You just explored a real club workflow."
            description="You saw live occupancy, member operations, activity, and reports working together. Splash Manager can bring the same clarity to your club."
            trialHref="/#pricing"
            bookingHref={BOOKING_URL}
            onClose={() => setCompletionOpen(false)}
            onTrialClick={() => trackDemoTourEvent({ clubId, tour: "admin", event: "trial_clicked" })}
            onBookingClick={() => trackDemoTourEvent({ clubId, tour: "admin", event: "demo_booking_clicked" })}
          />
        </>
      ) : null}
    </DemoAdminTourContext.Provider>
  );
};

export const useDemoAdminTour = (): DemoAdminTourContextValue | null => useContext(DemoAdminTourContext);
