import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import type { SignInClub } from "../lib/api";
import { PIN_LENGTH } from "../lib/pins";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "delete"];

const describeError = (error: unknown): string => {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  if (status === 401) return "That PIN didn't work. Try again, or ask your club admin for a new PIN.";
  if (status === 429) return "Too many wrong PINs. Wait 15 minutes, then try again.";
  if (status === undefined) return "We couldn't reach Splash Manager. Check your connection and try again.";
  return "Something went wrong on our side. Wait a moment, then try again.";
};

/** Listens for digits on the whole window, so render it only while its tab is open. */
export const PinSignIn = ({ club }: { club: SignInClub }) => {
  // The ref is the PIN itself. The state only draws it, so each full PIN is sent exactly once.
  const pinRef = useRef("");
  const [enteredCount, setEnteredCount] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { login } = useAuth();
  const navigate = useNavigate();

  const changePin = useCallback((nextPin: string) => {
    pinRef.current = nextPin;
    setEnteredCount(nextPin.length);
  }, []);

  const submitPin = useCallback(async () => {
    setIsSubmitting(true);
    try {
      await login(club.slug, pinRef.current);
      navigate("/dashboard", { replace: true });
    } catch (caught) {
      setError(describeError(caught));
      changePin("");
    } finally {
      setIsSubmitting(false);
    }
  }, [changePin, club.slug, login, navigate]);

  // A full PIN is already on its way to the server, so more keys are ignored until the answer is back.
  const addDigit = useCallback(
    (digit: string) => {
      if (pinRef.current.length >= PIN_LENGTH) return;
      setError(null);
      changePin(`${pinRef.current}${digit}`);
      if (pinRef.current.length === PIN_LENGTH) void submitPin();
    },
    [changePin, submitPin]
  );

  const deleteDigit = useCallback(() => {
    if (pinRef.current.length < PIN_LENGTH) changePin(pinRef.current.slice(0, -1));
  }, [changePin]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^\d$/.test(event.key)) addDigit(event.key);
      else if (event.key === "Backspace") deleteDigit();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [addDigit, deleteDigit]);

  return (
    <div className="text-center">
      <h1 className="break-words text-2xl font-semibold tracking-tight">{club.name}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Enter your 6-digit staff PIN.</p>

      <div className={cn("mt-6 flex justify-center gap-2", error && "animate-pin-shake motion-reduce:animate-none")} aria-hidden="true">
        {Array.from({ length: PIN_LENGTH }, (_, index) => (
          <div
            key={index}
            className={cn(
              "flex h-12 w-10 items-center justify-center rounded-lg border bg-card",
              index < enteredCount ? "border-primary" : "border-input"
            )}
          >
            {index < enteredCount ? <span className="h-3 w-3 rounded-full bg-primary" /> : null}
          </div>
        ))}
      </div>
      <p className="sr-only" role="status">
        {isSubmitting ? "Signing in" : `${enteredCount} of ${PIN_LENGTH} digits entered`}
      </p>
      {/* Keeps its height when empty, so the keys do not move under a finger. */}
      <p role="alert" className="mt-3 min-h-10 text-sm text-destructive">
        {error}
      </p>

      <div className="mt-3 grid grid-cols-3 gap-3">
        {KEYS.map((key) =>
          key === "" ? (
            <div key="blank" />
          ) : (
            <Button
              key={key}
              type="button"
              variant={key === "delete" ? "outline" : "secondary"}
              aria-disabled={isSubmitting}
              aria-label={key === "delete" ? "Delete the last digit" : undefined}
              onClick={() => (key === "delete" ? deleteDigit() : addDigit(key))}
              className="h-16 text-2xl font-semibold aria-disabled:opacity-50"
            >
              {key === "delete" ? "⌫" : key}
            </Button>
          )
        )}
      </div>
    </div>
  );
};
