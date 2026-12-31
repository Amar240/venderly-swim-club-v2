import { Minus, Plus } from "lucide-react";
import type { GuestCounts } from "../lib/api";
import { countGuests, describeGuestCounts } from "../lib/guestPasses";
import { Button } from "./ui/button";

const KINDS = [
  { key: "adults", label: "Adult guests" },
  { key: "children", label: "Child guests" }
] as const;

interface GuestSteppersProps {
  available: GuestCounts;
  guests: GuestCounts;
  disabled: boolean;
  /** Said instead of what is available, where that is already on the screen. */
  title?: string;
  onChange: (guests: GuestCounts) => void;
}

/** How many guests are coming in now, of each kind the household still has passes for. */
export const GuestSteppers = ({ available, guests, disabled, title, onChange }: GuestSteppersProps) => {
  if (countGuests(available) === 0) {
    return <p className="rounded-card border p-4 text-base">No guest passes. The office can add some.</p>;
  }

  return (
    <div className="rounded-card border p-4">
      <p className="text-base font-semibold">{title ?? `Guest passes: ${describeGuestCounts(available)}`}</p>
      <div className="mt-3 space-y-3">
        {KINDS.filter(({ key }) => available[key] > 0).map(({ key, label }) => (
          <div key={key} role="group" aria-label={label} className="flex items-center justify-between gap-4">
            <span className="text-base">{label}</span>
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-12"
                aria-label={`Remove one: ${label}`}
                disabled={disabled || guests[key] === 0}
                onClick={() => onChange({ ...guests, [key]: guests[key] - 1 })}
              >
                <Minus />
              </Button>
              <output className="min-w-8 text-center font-display text-2xl font-semibold tabular-nums">{guests[key]}</output>
              <Button
                type="button"
                size="icon"
                className="size-12"
                aria-label={`Add one: ${label}`}
                disabled={disabled || guests[key] >= available[key]}
                onClick={() => onChange({ ...guests, [key]: guests[key] + 1 })}
              >
                <Plus />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
