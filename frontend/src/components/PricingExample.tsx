import { useState } from "react";
import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { priceMembership, type PricingProblem, type PricingRules } from "../lib/pricing";
import { describeHousehold, formatDollars } from "../lib/pricingForm";
import { Card } from "./ui/card";

const PROBLEM_MESSAGES: Record<PricingProblem, string> = {
  too_many_members: "This family is larger than your household limit, so they would need to contact the club.",
  too_many_babysitters: "Your limit does not allow a babysitter pass.",
  missing_age: "Choose at least one person to see a price."
};

/** What one family would pay with the prices typed so far. `rules` is null until they can all be read. */
export const PricingExample = ({ rules }: { rules: PricingRules | null }) => {
  const [hasAdults, setHasAdults] = useState(true);
  const [hasChildren, setHasChildren] = useState(true);
  const [hasBabysitter, setHasBabysitter] = useState(false);

  return (
    <Card className="p-6" role="region" aria-labelledby="pricing-example-title">
      <h2 id="pricing-example-title" className="font-display text-base font-semibold">
        What a family will pay
      </h2>
      <p className="mt-1.5 text-sm text-muted-foreground">A live example using the prices on this page.</p>
      <div role="group" aria-label="Who is in the family" className="my-4 flex flex-wrap gap-2">
        <Chip isOn={hasAdults} onToggle={() => setHasAdults(!hasAdults)}>
          2 adults
        </Chip>
        <Chip isOn={hasChildren} onToggle={() => setHasChildren(!hasChildren)}>
          2 children
        </Chip>
        <Chip isOn={hasBabysitter} onToggle={() => setHasBabysitter(!hasBabysitter)}>
          Babysitter pass
        </Chip>
      </div>
      <div aria-live="polite">
        {rules ? (
          <ExamplePrice
            rules={rules}
            adults={hasAdults ? 2 : 0}
            children={hasChildren ? 2 : 0}
            babysitters={hasBabysitter ? 1 : 0}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Fill in the membership and add-on fields to see what a family would pay.
          </p>
        )}
      </div>
    </Card>
  );
};

interface ExamplePriceProps {
  rules: PricingRules;
  adults: number;
  children: number;
  babysitters: number;
}

const ExamplePrice = ({ rules, adults, children, babysitters }: ExamplePriceProps) => {
  // The youngest adult and the oldest child, so the example follows the age line as it is typed.
  const ages = [
    ...Array<number>(adults).fill(rules.childMaxAge + 1),
    ...Array<number>(children).fill(rules.childMaxAge)
  ];
  const price = priceMembership(rules, ages, babysitters);
  if ("problem" in price) return <p className="text-sm text-muted-foreground">{PROBLEM_MESSAGES[price.problem]}</p>;

  const lines = [
    { label: "adults", count: price.adults, eachCents: rules.adultPriceCents },
    { label: "children", count: price.children, eachCents: rules.childPriceCents },
    { label: "babysitter pass", count: price.babysitters, eachCents: rules.babysitterPriceCents }
  ].filter(({ count }) => count > 0);

  return (
    <>
      <dl className="text-sm tabular-nums">
        {lines.map(({ label, count, eachCents }) => (
          <div key={label} className="flex justify-between gap-3 py-2">
            <dt>
              {count} {label} × {formatDollars(eachCents)}
            </dt>
            <dd>{formatDollars(count * eachCents)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 border-t border-hairline pt-3 text-sm font-semibold tabular-nums">
        {describeHousehold(price.adults, price.children, price.babysitters)}: {formatDollars(price.totalCents)}
      </p>
    </>
  );
};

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
