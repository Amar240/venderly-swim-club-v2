import { type ReactNode, useState } from "react";
import { PricingForm } from "../components/PricingForm";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Skeleton } from "../components/ui/skeleton";
import { usePricing } from "../hooks/usePricing";
import { canRetryAdminError, describePricingError } from "../lib/apiErrors";

export const PricingSettings = () => {
  const { data: pricing, isError, error, isFetching, refetch } = usePricing();
  const [isSettingUp, setIsSettingUp] = useState(false);

  const renderContent = () => {
    if (pricing === undefined) {
      return isError ? (
        <Message
          title="We couldn't load your pricing"
          isAlert
          action={
            canRetryAdminError(error) ? (
              <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>
                {isFetching ? "Retrying…" : "Retry"}
              </Button>
            ) : null
          }
        >
          {describePricingError(error)}
        </Message>
      ) : (
        <PricingSkeleton />
      );
    }

    if (pricing === null && !isSettingUp) {
      return (
        <Message title="No pricing yet" action={<Button onClick={() => setIsSettingUp(true)}>Set prices</Button>}>
          Your membership, babysitter and guest pass prices will appear here, with an example of what a family pays.
        </Message>
      );
    }

    return <PricingForm pricing={pricing} onDiscard={() => setIsSettingUp(false)} />;
  };

  return (
    <main className="flex min-h-screen flex-col gap-5 px-4 pt-7 shell:px-10">
      <div>
        <p className="text-support text-muted-foreground">Settings</p>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-title">Pricing</h1>
      </div>
      {renderContent()}
    </main>
  );
};

const Message = ({
  title,
  children,
  action,
  isAlert = false
}: {
  title: string;
  children: ReactNode;
  action: ReactNode;
  isAlert?: boolean;
}) => (
  <Card role={isAlert ? "alert" : undefined} className="flex flex-col items-center gap-2 px-6 py-12 text-center">
    <h2 className="font-display text-base font-semibold">{title}</h2>
    <p className="max-w-md text-sm text-muted-foreground">{children}</p>
    <div className="mt-2">{action}</div>
  </Card>
);

/** Fades in after 100ms, so a fast answer never flashes grey bars. */
const PricingSkeleton = () => (
  <div role="status" className="delay-100 duration-150 animate-in fade-in fill-mode-backwards">
    <span className="sr-only">Loading pricing</span>
    <div className="grid items-start gap-5 xl:grid-cols-3" aria-hidden="true">
      <div className="space-y-5 xl:col-span-2">
        {[1, 2, 3, 2, 4, 2].map((fieldCount, card) => (
          <Card key={card} className="p-6">
            <Skeleton className="h-5 w-32" />
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              {Array.from({ length: fieldCount }, (_, field) => (
                <Skeleton key={field} className="h-16 w-full" />
              ))}
            </div>
          </Card>
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-card" />
    </div>
  </div>
);
