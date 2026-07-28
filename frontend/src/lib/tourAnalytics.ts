import { api } from "./api";
import { getDemoCapability } from "./demoSession";

export type DemoTourName = "public" | "admin";
export type DemoTourEvent =
  | "tour_offered"
  | "tour_started"
  | "tour_step_viewed"
  | "tour_action_completed"
  | "tour_skipped"
  | "tour_completed"
  | "full_admin_opened"
  | "trial_clicked"
  | "demo_booking_clicked"
  | "demo_activity_reset";

type TrackDemoTourEventInput = {
  clubId: string;
  tour: DemoTourName;
  event: DemoTourEvent;
  stepId?: string;
  stepNumber?: number;
  dedupe?: boolean;
};

const SESSION_ID_KEY = "splash-manager.analytics-session";
const TOUR_VERSION = "1";

const getAnalyticsSessionId = (): string => {
  const existing = window.sessionStorage.getItem(SESSION_ID_KEY);
  if (existing) return existing;
  const generated = window.crypto.randomUUID();
  window.sessionStorage.setItem(SESSION_ID_KEY, generated);
  return generated;
};

export const trackDemoTourEvent = (input: TrackDemoTourEventInput): void => {
  const capability = getDemoCapability(input.clubId);
  if (!capability || capability.demoClubId !== input.clubId) return;

  const sessionId = getAnalyticsSessionId();
  const dedupeKey = [
    "splash-manager.analytics",
    TOUR_VERSION,
    sessionId,
    input.clubId,
    input.tour,
    input.event,
    input.stepId ?? ""
  ].join(".");

  if (input.dedupe && window.sessionStorage.getItem(dedupeKey)) return;
  if (input.dedupe) window.sessionStorage.setItem(dedupeKey, "sent");

  void api.post(`/demo/${input.clubId}/tour-events`, {
    prospectId: capability.prospectId,
    sessionId,
    tour: input.tour,
    tourVersion: TOUR_VERSION,
    event: input.event,
    stepId: input.stepId,
    stepNumber: input.stepNumber
  }).catch(() => {
    if (input.dedupe) window.sessionStorage.removeItem(dedupeKey);
  });
};
