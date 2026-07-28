import { describe, expect, it } from "vitest";
import {
  SAMPLE_ACTIVE_EVENTS,
  SAMPLE_GUEST_ADMISSIONS,
  SAMPLE_HISTORICAL_EVENTS,
  buildSampleActivityPlan
} from "../../src/lib/sampleDemoActivity";
import { getNewYorkDateTimeParts } from "../../src/lib/timezone";

const memberships = Array.from({ length: 45 }, (_, membershipIndex) => ({
  id: `membership-${membershipIndex}`,
  guestPassesTotal: membershipIndex < 24 ? 10 : 0,
  persons: Array.from({ length: 3 }, (_, personIndex) => ({
    id: `person-${membershipIndex}-${personIndex}`,
    membershipId: `membership-${membershipIndex}`
  }))
}));

describe("sample demo activity", () => {
  it("builds stable, current activity with reconciled guest usage", () => {
    const now = new Date("2026-07-20T16:00:00.000Z");
    const plan = buildSampleActivityPlan("sample-club-id", memberships, now);

    expect(plan.activeEvents).toBe(SAMPLE_ACTIVE_EVENTS);
    expect(plan.historicalEvents).toBe(SAMPLE_HISTORICAL_EVENTS);
    expect(plan.events).toHaveLength(SAMPLE_ACTIVE_EVENTS + SAMPLE_HISTORICAL_EVENTS);
    expect(plan.guestAdmissions).toBe(SAMPLE_GUEST_ADMISSIONS);
    expect(new Set(plan.events.filter((event) => event.isActive).map((event) => event.personId)).size)
      .toBe(SAMPLE_ACTIVE_EVENTS);

    for (const event of plan.events) {
      expect(event.source).toBe("qr_form");
      if (event.isActive) {
        expect(event.signedOutAt).toBeNull();
        expect(getNewYorkDateTimeParts(event.checkedInAt).dateKey).toBe("2026-07-20");
      } else {
        expect(event.signedOutAt).not.toBeNull();
        const durationMinutes = (event.signedOutAt!.getTime() - event.checkedInAt.getTime()) / 60_000;
        expect(durationMinutes).toBeGreaterThanOrEqual(60);
        expect(durationMinutes).toBeLessThanOrEqual(180);
      }
    }

    const usedTotal = [...plan.guestPassesUsed.values()].reduce((total, used) => total + used, 0);
    expect(usedTotal).toBe(SAMPLE_GUEST_ADMISSIONS);
    for (const membership of memberships) {
      expect(plan.guestPassesUsed.get(membership.id) ?? 0).toBeLessThanOrEqual(membership.guestPassesTotal);
    }
  });

  it("weights weekend history more heavily than weekday history", () => {
    const plan = buildSampleActivityPlan(
      "weekend-weight-club",
      memberships,
      new Date("2026-07-20T16:00:00.000Z")
    );
    const counts = new Map<number, number>();

    for (const event of plan.events.filter((item) => !item.isActive)) {
      const weekday = getNewYorkDateTimeParts(event.checkedInAt).weekday;
      counts.set(weekday, (counts.get(weekday) ?? 0) + 1);
    }

    const weekendAverage = ((counts.get(0) ?? 0) + (counts.get(6) ?? 0)) / 6;
    const weekdayAverage = [1, 2, 3, 4, 5]
      .reduce((total, weekday) => total + (counts.get(weekday) ?? 0), 0) / 15;
    expect(weekendAverage).toBeGreaterThan(weekdayAverage * 1.7);
  });
});
