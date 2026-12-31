import { useState } from "react";
import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { type Household, type PriceLine, priceMembership, type PricingProblem, type PricingRules } from "../lib/pricing";
import { describeHousehold, formatDollars } from "../lib/pricingForm";
import { Card } from "./ui/card";
import { Label } from "./ui/label";

const PROBLEM_MESSAGES: Record<PricingProblem, string> = {
  unknown_type: "Choose a membership type to see a price.",
  no_adult: "A membership needs at least one adult.",
  too_many_adults: "This family has more adults than you allow, so they would need to contact the club.",
  too_many_children: "This family has more children than you allow, so they would need to contact the club.",
  too_many_babysitters: "Your limit does not allow a babysitter.",
  owner_now_not_allowed: "Only trial year members can become a part owner now."
};

/** What one family would pay with the prices typed so far. `rules` is null until they can all be read. */
export const PricingExample = ({ rules }: { rules: PricingRules | null }) => (
  <Card className="p-6 xl:sticky xl:top-5" role="region" aria-labelledby="pricing-example-title">
    <h2 id="pricing-example-title" className="font-display text-base font-semibold">
      What a family will pay
    </h2>
    <p className="mb-4 mt-1.5 text-sm text-muted-foreground">A live example using the prices on this page.</p>
    {rules ? (
      <FamilyExample rules={rules} />
    ) : (
      <p className="text-sm text-muted-foreground">
        Fill in the membership price, household, extras and one membership type to see what a family would pay.
      </p>
    )}
  </Card>
);

const FamilyExample = ({ rules }: { rules: PricingRules }) => {
  // Kept by position, so renaming the chosen type does not switch the example to another one.
  const [chosenIndex, setChosenIndex] = useState(0);
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(2);
  const [hasBabysitter, setHasBabysitter] = useState(false);
  const [wantsOwnerNow, setWantsOwnerNow] = useState(false);

  const typeIndex = chosenIndex < rules.membershipTypes.length ? chosenIndex : 0;
  const type = rules.membershipTypes[typeIndex];

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Picker
          id="example-type"
          label="Membership type"
          className="col-span-2"
          value={typeIndex}
          onChange={setChosenIndex}
          options={rules.membershipTypes.map(({ name }) => name)}
        />
        <Picker
          id="example-adults"
          label="Adults"
          value={adults - 1}
          onChange={(index) => setAdults(index + 1)}
          options={countUpTo(1, Math.max(rules.maxAdults, adults))}
        />
        <Picker
          id="example-children"
          label="Children"
          value={children}
          onChange={setChildren}
          options={countUpTo(0, Math.max(rules.maxChildren, children))}
        />
      </div>
      <div role="group" aria-label="Extras" className="my-4 flex flex-wrap gap-2">
        <Chip isOn={hasBabysitter} onToggle={() => setHasBabysitter(!hasBabysitter)}>
          Babysitter
        </Chip>
        {type.trial ? (
          <Chip isOn={wantsOwnerNow} onToggle={() => setWantsOwnerNow(!wantsOwnerNow)}>
            Part owner now
          </Chip>
        ) : null}
      </div>
      <div aria-live="polite">
        <ExamplePrice
          rules={rules}
          household={{
            typeName: type.name,
            adults,
            children,
            babysitters: hasBabysitter ? 1 : 0,
            ownerNow: type.trial && wantsOwnerNow
          }}
        />
      </div>
    </>
  );
};

const ExamplePrice = ({ rules, household }: { rules: PricingRules; household: Household }) => {
  const price = priceMembership(rules, household);
  if ("problem" in price) return <p className="text-sm text-muted-foreground">{PROBLEM_MESSAGES[price.problem]}</p>;

  const { adults, children, babysitters } = household;
  const labels: Record<PriceLine["key"], string> = {
    first_member: "First member",
    additional_members: `${adults + children - 1} additional × ${formatDollars(rules.additionalMemberCents)}`,
    bond: "Bond",
    babysitter: "Babysitter",
    owner_now: "Part owner now"
  };

  return (
    <>
      <dl className="text-sm tabular-nums">
        {price.lines.map(({ key, cents }) => (
          <div key={key} className="flex justify-between gap-3 py-2">
            <dt>{labels[key]}</dt>
            <dd>{formatDollars(cents)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 border-t border-hairline pt-3 text-sm font-semibold tabular-nums">
        {describeHousehold(adults, children, babysitters)}: {formatDollars(price.totalCents)}
      </p>
    </>
  );
};

const countUpTo = (first: number, last: number): string[] =>
  Array.from({ length: last - first + 1 }, (_, index) => String(first + index));

interface PickerProps {
  id: string;
  label: string;
  /** The position of the chosen option. */
  value: number;
  onChange: (index: number) => void;
  options: string[];
  className?: string;
}

const Picker = ({ id, label, value, onChange, options, className }: PickerProps) => (
  <div className={cn("min-w-0 space-y-2", className)}>
    <Label htmlFor={id}>{label}</Label>
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
      className="h-11 w-full rounded-lg border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      {options.map((option, index) => (
        <option key={index} value={index}>
          {option}
        </option>
      ))}
    </select>
  </div>
);

const Chip = ({ isOn, onToggle, children }: { isOn: boolean; onToggle: () => void; children: ReactNode }) => (
  <button
    type="button"
    aria-pressed={isOn}
    onClick={onToggle}
    className={cn(
      // Drawn 36px tall like every chip. The ::after area brings the touch target to 44px.
      "relative h-9 rounded-lg border px-3 text-support transition-colors after:absolute after:-inset-1 after:content-['']",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      isOn
        ? "border-primary bg-accent-soft font-medium text-accent-hover"
        : "border-border-strong bg-card text-ink-2 hover:bg-hairline"
    )}
  >
    {children}
  </button>
);
