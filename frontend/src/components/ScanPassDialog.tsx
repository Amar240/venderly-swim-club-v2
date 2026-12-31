import { Loader2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useHouseholdCheckin, useLookUpPass } from "../hooks/usePasses";
import { type CameraState, useQrCamera } from "../hooks/useQrCamera";
import type { ScannedHousehold, ScannedPerson } from "../lib/api";
import { describeCheckinError, describePassError } from "../lib/apiErrors";
import { countGuests, describeWhoCameIn, limitGuests, NO_GUESTS } from "../lib/guestPasses";
import { describeKind } from "../lib/household";
import { cn } from "../lib/utils";
import { GuestSteppers } from "./GuestSteppers";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field } from "./ui/field";

const PASS_PREFIX = "SM1.";

const CAMERA_MESSAGES: Record<Exclude<CameraState, "ready">, string> = {
  starting: "Starting the camera…",
  blocked: "The camera is blocked. Allow it for this site in your browser's settings, or enter the code below.",
  missing: "No camera could be used here. Enter the code below."
};

const fullName = ({ firstName, lastName }: ScannedPerson): string => `${firstName} ${lastName}`.trim();

export const ScanPassDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      className="max-h-dvh overflow-y-auto focus-visible:outline-none sm:max-w-xl"
      onOpenAutoFocus={(event) => {
        // The code field would take the focus, and the tablet's keyboard would cover the camera.
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
      }}
    >
      <PassScanner />
    </DialogContent>
  </Dialog>
);

/** One scan after another: a pass, its household, the check-in, then the next pass. */
const PassScanner = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [typedCode, setTypedCode] = useState("");
  const [household, setHousehold] = useState<{ code: string; found: ScannedHousehold } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const lookup = useLookUpPass();
  const { mutate: findPass } = lookup;

  const lookUp = useCallback(
    (code: string) => {
      setDone(null);
      setProblem(null);
      findPass(code, {
        onSuccess: (found) => {
          setTypedCode("");
          setHousehold({ code, found });
        },
        onError: (error) => setProblem(describePassError(error))
      });
    },
    [findPass]
  );

  const readScan = useCallback(
    (text: string) => {
      if (text.startsWith(PASS_PREFIX)) {
        lookUp(text);
        return;
      }
      setDone(null);
      setProblem("This QR code is not a club pass. Ask for the pass from the club.");
    },
    [lookUp]
  );

  const camera = useQrCamera({ videoRef, isPaused: household !== null || lookup.isPending, onCode: readScan });

  const submitTypedCode = (event: FormEvent) => {
    event.preventDefault();
    if (typedCode.trim()) lookUp(typedCode.trim());
    else setProblem("Enter the code printed on the pass.");
  };

  const scanNext = (message: string | null) => {
    setHousehold(null);
    setDone(message);
  };

  return (
    <>
      {household ? (
        <HouseholdCheckin key={household.found.membershipId} {...household} onDone={scanNext} />
      ) : (
        <DialogHeader className="text-left">
          <DialogTitle className="font-display">Scan a pass</DialogTitle>
          <DialogDescription>Hold the QR code in front of the camera.</DialogDescription>
        </DialogHeader>
      )}

      {/* Stays in the page while a household is shown, so the camera is ready for the next person. */}
      <div className={cn("space-y-4", household && "hidden")}>
        <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-card bg-foreground">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label="Camera picture"
            className={cn("h-full w-full object-cover", camera !== "ready" && "hidden")}
          />
          {camera === "ready" ? null : (
            <p role="status" className="p-6 text-center text-base text-primary-foreground">
              {CAMERA_MESSAGES[camera]}
            </p>
          )}
        </div>

        <div aria-live="polite">
          {lookup.isPending ? (
            <p className="flex items-center gap-2 text-base">
              <Loader2 className="size-5 motion-safe:animate-spin" aria-hidden />
              Looking up the pass…
            </p>
          ) : null}
          {done ? <p className="rounded-lg bg-success-bg p-4 text-base font-semibold text-success-fg">{done}</p> : null}
          {problem ? <p className="rounded-lg bg-danger-bg p-4 text-base font-semibold text-danger-fg">{problem}</p> : null}
        </div>

        <form onSubmit={submitTypedCode} noValidate className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <div className="flex-1">
            <Field
              id="pass-code"
              label="Pass code"
              hint="Printed under the QR code. It starts with SM1."
              value={typedCode}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => {
                setTypedCode(event.target.value);
                setProblem(null);
              }}
            />
          </div>
          <Button type="submit" variant="outline" disabled={lookup.isPending} className="sm:mt-7">
            Find pass
          </Button>
        </form>
      </div>
    </>
  );
};

type HouseholdCheckinProps = { code: string; found: ScannedHousehold; onDone: (message: string | null) => void };

const HouseholdCheckin = ({ code, found, onDone }: HouseholdCheckinProps) => {
  const [people, setPeople] = useState(found.people);
  const [refusal, setRefusal] = useState(found.refusal);
  const [ticked, setTicked] = useState<string[]>(() =>
    found.people.filter(({ id, isInPool }) => id === found.personId && !isInPool).map(({ id }) => id)
  );
  const [guestPasses, setGuestPasses] = useState(found.guestPasses);
  const [guests, setGuests] = useState(NO_GUESTS);
  const checkin = useHouseholdCheckin();
  const refresh = useLookUpPass();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // What had the focus is hidden now. This also makes a screen reader say whose household it is.
  useEffect(() => headingRef.current?.focus(), []);
  const canBringGuests = guestPasses !== null && countGuests(guestPasses) > 0;
  const outside = people.filter(({ isInPool }) => !isInPool);

  const toggle = (id: string) => {
    checkin.reset();
    setTicked((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]));
  };

  const checkIn = () =>
    checkin.mutate(
      { membershipId: found.membershipId, personIds: ticked, guests },
      {
        onSuccess: ({ checkedIn, guests: cameIn }) =>
          onDone(`Checked in ${describeWhoCameIn(checkedIn.map(({ name }) => name), cameIn)}. Ready for the next pass.`),
        // Someone else may have checked them in meanwhile, so show how things stand now.
        onError: () =>
          refresh.mutate(code, {
            onSuccess: (latest) => {
              setPeople(latest.people);
              setRefusal(latest.refusal);
              setGuestPasses(latest.guestPasses);
              setGuests((current) => limitGuests(current, latest.guestPasses ?? NO_GUESTS));
              setTicked((current) => latest.people.filter(({ id, isInPool }) => current.includes(id) && !isInPool).map(({ id }) => id));
            }
          })
      }
    );

  return (
    <div className="space-y-4">
      <DialogHeader className="text-left">
        <DialogTitle ref={headingRef} tabIndex={-1} className="font-display text-2xl focus:outline-none">{found.name}</DialogTitle>
        <DialogDescription>{refusal ? "This household may not enter." : "Tick everyone who is coming in."}</DialogDescription>
      </DialogHeader>

      {!refusal && outside.length > 0 ? (
        <Button
          variant="outline"
          className="h-14 w-full text-base"
          disabled={checkin.isPending}
          onClick={() => {
            checkin.reset();
            setTicked(outside.map(({ id }) => id));
          }}
        >
          Whole family
        </Button>
      ) : null}

      <ul className="divide-y divide-hairline rounded-card border">
        {people.map((person) => {
          const canTick = !refusal && !person.isInPool;
          return (
            <li key={person.id}>
              <label className={cn("flex min-h-16 items-center gap-4 px-4 py-3", canTick && "cursor-pointer")}>
                {canTick ? (
                  <input
                    type="checkbox"
                    checked={ticked.includes(person.id)}
                    disabled={checkin.isPending}
                    onChange={() => toggle(person.id)}
                    className="size-7 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                ) : null}
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-lg font-semibold">{fullName(person)}</span>
                  <span className="block text-sm text-ink-2">
                    {describeKind(person.kind)}
                    {person.id === found.personId ? " · This pass" : ""}
                  </span>
                </span>
                {person.isInPool ? <Badge variant="success">In the pool</Badge> : null}
              </label>
            </li>
          );
        })}
      </ul>

      {!refusal && guestPasses ? (
        <GuestSteppers
          available={guestPasses}
          guests={guests}
          disabled={checkin.isPending}
          onChange={(next) => {
            checkin.reset();
            setGuests(next);
          }}
        />
      ) : null}

      {!refusal && outside.length === 0 ? (
        <p className="text-center text-base font-semibold">Everyone is already in the pool.</p>
      ) : null}

      {checkin.isError ? (
        <p role="alert" className="rounded-lg bg-danger-bg p-4 text-base font-semibold text-danger-fg">
          {describeCheckinError(checkin.error)}
        </p>
      ) : null}

      {refusal ? (
        <p role="alert" className="rounded-lg bg-danger-bg p-4 text-center text-xl font-semibold text-danger-fg">
          {refusal}
        </p>
      ) : outside.length > 0 || canBringGuests ? (
        <Button
          className="h-14 w-full text-lg"
          disabled={ticked.length + countGuests(guests) === 0 || checkin.isPending}
          onClick={checkIn}
        >
          {checkin.isPending ? "Checking in…" : "Check in"}
        </Button>
      ) : null}
      <Button variant="outline" className="h-14 w-full text-base" disabled={checkin.isPending} onClick={() => onDone(null)}>
        Scan another pass
      </Button>
    </div>
  );
};
