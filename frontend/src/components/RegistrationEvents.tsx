import { Download } from "lucide-react";
import { useRef, useState } from "react";
import { useProcessRegistrationEvent, useRegistrationEvent, useRegistrationEvents } from "../hooks/usePlatformClubs";
import type { RegistrationEventListItem, WebhookEventStatus } from "../lib/api";
import { describePlatformError } from "../lib/apiErrors";
import { downloadJson } from "../lib/downloadJson";
import { formatDayTime } from "../lib/formatDay";
import { describeRegistrationFailure } from "../lib/registrationFailures";
import { Badge, type BadgeProps } from "./ui/badge";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Skeleton } from "./ui/skeleton";

const STATUS_BADGES: Record<WebhookEventStatus, { label: string; variant: BadgeProps["variant"] }> = {
  RECEIVED: { label: "Received", variant: "neutral" },
  PROCESSED: { label: "Processed", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" }
};

/** What GoHighLevel has sent for this club, so Venderly staff can check that a form arrived. */
export const RegistrationEvents = ({ clubId }: { clubId: string }) => (
  <section aria-labelledby="registrations-title" className="mt-5 border-t border-hairline pt-4">
    <h3 id="registrations-title" className="text-support font-medium text-muted-foreground">
      Registrations received
    </h3>
    <EventList clubId={clubId} />
  </section>
);

const EventList = ({ clubId }: { clubId: string }) => {
  const eventsQuery = useRegistrationEvents(clubId);
  const events = eventsQuery.data;

  if (!events && eventsQuery.isError) {
    return (
      <LoadError
        what="the registrations"
        error={eventsQuery.error}
        isRetrying={eventsQuery.isFetching}
        onRetry={() => void eventsQuery.refetch()}
      />
    );
  }

  if (!events) {
    return (
      <div role="status" className="mt-1 flex items-center justify-between py-2">
        <span className="sr-only">Loading registrations</span>
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-11 w-16" />
      </div>
    );
  }

  if (events.length === 0) return <p className="mt-2 text-sm">Nothing received yet.</p>;

  return (
    <ul className="mt-1">
      {events.map((event) => (
        <EventRow key={event.id} clubId={clubId} event={event} />
      ))}
    </ul>
  );
};

const EventRow = ({ clubId, event }: { clubId: string; event: RegistrationEventListItem }) => {
  const [isOpen, setIsOpen] = useState(false);
  const receivedAt = formatDayTime(event.receivedAt);
  const status = STATUS_BADGES[event.status];
  const viewButton = useRef<HTMLButtonElement>(null);
  const processAgain = useProcessRegistrationEvent(clubId);

  const handleProcessAgain = () =>
    processAgain.mutate(event.id, {
      // "Process again" goes away once it worked, so the keyboard focus needs a new place.
      onSuccess: (saved) => {
        if (saved.status === "PROCESSED") viewButton.current?.focus();
      }
    });

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2">
      <div className="min-w-0 flex-1 basis-48 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <time dateTime={event.receivedAt} className="text-sm tabular-nums">
            {receivedAt}
          </time>
          <Badge variant={status.variant}>{status.label}</Badge>
        </div>
        {event.errorMessage ? (
          <p className="break-words text-support text-muted-foreground">{describeRegistrationFailure(event.errorMessage)}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {event.status !== "PROCESSED" ? (
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={processAgain.isPending}
            aria-label={`Process the registration from ${receivedAt} again`}
            onClick={handleProcessAgain}
          >
            {processAgain.isPending ? "Processing…" : "Process again"}
          </Button>
        ) : null}
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
          <DialogTrigger asChild>
            <Button ref={viewButton} variant="outline" size="sm" className="shrink-0" aria-label={`View the registration from ${receivedAt}`}>
              View
            </Button>
          </DialogTrigger>
          <DialogContent
            className="max-h-dvh grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl"
            // Without this, Escape would also reach the club panel behind the dialog and close it.
            onKeyDown={(keyEvent) => keyEvent.stopPropagation()}
          >
            <DialogHeader className="pr-8 text-left">
              <DialogTitle>Registration from {receivedAt}</DialogTitle>
              <DialogDescription>Contains a family&apos;s personal details. Do not share.</DialogDescription>
            </DialogHeader>
            <EventPayload clubId={clubId} eventId={event.id} />
          </DialogContent>
        </Dialog>
      </div>
    </li>
  );
};

/** Mounted only while the dialog is open, because each load is recorded as someone viewing the details. */
const EventPayload = ({ clubId, eventId }: { clubId: string; eventId: string }) => {
  const eventQuery = useRegistrationEvent(clubId, eventId);
  const event = eventQuery.data;

  if (!event && eventQuery.isError) {
    return (
      <LoadError
        what="this registration"
        error={eventQuery.error}
        isRetrying={eventQuery.isFetching}
        onRetry={() => void eventQuery.refetch()}
      />
    );
  }

  if (!event) {
    return (
      <div role="status">
        <span className="sr-only">Loading the registration</span>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <>
      <pre
        tabIndex={0}
        role="region"
        aria-label="Registration details as JSON"
        className="max-h-[50vh] overflow-auto rounded-lg border border-border bg-background p-4 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {JSON.stringify(event.rawPayload, null, 2)}
      </pre>
      <DialogFooter>
        <Button onClick={() => downloadJson(event.rawPayload, `registration-${event.id}.json`)}>
          <Download aria-hidden="true" />
          Download
        </Button>
      </DialogFooter>
    </>
  );
};

interface LoadErrorProps {
  what: string;
  error: unknown;
  isRetrying: boolean;
  onRetry: () => void;
}

const LoadError = ({ what, error, isRetrying, onRetry }: LoadErrorProps) => (
  <div role="alert" className="mt-2 space-y-3 text-sm">
    <p>
      We couldn&apos;t load {what}. {describePlatformError(error)}
    </p>
    <Button variant="outline" disabled={isRetrying} onClick={onRetry}>
      {isRetrying ? "Retrying…" : "Retry"}
    </Button>
  </div>
);
