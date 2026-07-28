import { describe, expect, it } from "vitest";
import { demoTourEventSchema } from "../../src/routes/demo";

const validEvent = {
  prospectId: "00000000-0000-4000-8000-000000000001",
  sessionId: "00000000-0000-4000-8000-000000000002",
  tour: "admin",
  tourVersion: "1",
  event: "tour_step_viewed",
  stepId: "reports",
  stepNumber: 6
};

describe("demoTourEventSchema", () => {
  it("accepts the privacy-safe tour event contract", () => {
    expect(demoTourEventSchema.parse(validEvent)).toEqual(validEvent);
  });

  it("rejects unknown events and invalid identifiers", () => {
    expect(() => demoTourEventSchema.parse({ ...validEvent, event: "member_opened" })).toThrow();
    expect(() => demoTourEventSchema.parse({ ...validEvent, sessionId: "not-a-uuid" })).toThrow();
  });

  it("limits step metadata", () => {
    expect(() => demoTourEventSchema.parse({ ...validEvent, stepNumber: 0 })).toThrow();
    expect(() => demoTourEventSchema.parse({ ...validEvent, stepId: "x".repeat(81) })).toThrow();
  });
});
