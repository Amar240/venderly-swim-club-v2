import { type FormEvent, type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import axios from "axios";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../hooks/useAuth";
import { postRequestLoginCode, postSetupPassword, postVerifyLoginCode, postVerifyPassword } from "../lib/api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

const RESEND_WAIT_SECONDS = 30;
const MIN_PASSWORD_LENGTH = 15;
const MAX_PASSWORD_LENGTH = 128;

type Step =
  | { name: "email" }
  | { name: "code" }
  | { name: "password"; challengeToken: string }
  | { name: "setup"; setupToken: string };

const errorStatus = (error: unknown): number | undefined =>
  axios.isAxiosError(error) ? error.response?.status : undefined;

const describeError = (error: unknown, signInFailedMessage: string): string => {
  const status = errorStatus(error);
  if (status === 401) return signInFailedMessage;
  if (status === 429) return "Too many codes were requested. Wait 15 minutes, then try again.";
  if (status === undefined) return "We couldn't reach Splash Manager. Check your connection and try again.";
  return "Something went wrong on our side. Wait a moment, then try again.";
};

const checkEmail = (email: string): string | null =>
  /^\S+@\S+\.\S+$/.test(email.trim()) ? null : "Enter your full email address.";

const checkNewPassword = (password: string): string | null => {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Add ${MIN_PASSWORD_LENGTH - password.length} more to reach ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return password.length > MAX_PASSWORD_LENGTH ? `Use at most ${MAX_PASSWORD_LENGTH} characters.` : null;
};

type FieldProps = Omit<React.ComponentProps<"input">, "ref"> & {
  id: string;
  label: string;
  hint?: string;
  error: string | null;
  inputRef: Ref<HTMLInputElement>;
};

const Field = ({ id, label, hint, error, inputRef, ...inputProps }: FieldProps) => (
  <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    <Input
      {...inputProps}
      id={id}
      ref={inputRef}
      className="h-11 focus-visible:ring-2 focus-visible:ring-offset-2"
      aria-invalid={error ? true : undefined}
      aria-describedby={[hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined}
    />
    {hint ? (
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
    ) : null}
    {/* Keeps its height when empty, so an error on blur cannot move a button mid-click. */}
    <p id={`${id}-error`} role="alert" className="min-h-5 text-sm text-destructive">
      {error}
    </p>
  </div>
);

const StepHeading = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="space-y-2">
    <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    <p className="break-words text-sm text-muted-foreground">{children}</p>
  </div>
);

export const AdminSignIn = () => {
  const { startSession } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ name: "email" });
  const [hasChangedStep, setHasChangedStep] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"submit" | "resend" | null>(null);
  const [resendWait, setResendWait] = useState(0);

  useEffect(() => {
    if (resendWait === 0) return;
    const timer = window.setTimeout(() => setResendWait((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendWait]);

  const goTo = (nextStep: Step) => {
    setStep(nextStep);
    setHasChangedStep(true);
    setCode("");
    setPassword("");
    setIsPasswordVisible(false);
    setError(null);
  };

  const showError = (message: string) => {
    setError(message);
    inputRef.current?.focus();
  };

  const run = async (kind: "submit" | "resend", action: () => Promise<void>, signInFailedMessage: string) => {
    setPending(kind);
    setError(null);
    try {
      await action();
    } catch (caught) {
      showError(describeError(caught, signInFailedMessage));
      // Selected, so typing or pasting replaces a rejected code or password.
      if (step.name !== "email") inputRef.current?.select();
    } finally {
      setPending(null);
    }
  };

  const sendCode = async () => {
    await postRequestLoginCode(email.trim());
    setResendWait(RESEND_WAIT_SECONDS);
  };

  const submitEmail = () => {
    const problem = checkEmail(email);
    if (problem) return showError(problem);

    void run(
      "submit",
      async () => {
        await sendCode();
        goTo({ name: "code" });
      },
      "We couldn't send a code. Try again."
    );
  };

  const resendCode = () =>
    void run(
      "resend",
      async () => {
        await sendCode();
        setCode("");
        inputRef.current?.focus();
        toast.success("New code requested. Older codes no longer work.");
      },
      "We couldn't send a code. Try again."
    );

  const submitCode = () => {
    if (code.length !== 6) return showError("Enter all 6 digits of the code.");

    void run(
      "submit",
      async () => {
        const result = await postVerifyLoginCode(email.trim(), code);
        if ("passwordRequired" in result) {
          goTo({ name: "password", challengeToken: result.challengeToken });
        } else if ("passwordSetupRequired" in result) {
          goTo({ name: "setup", setupToken: result.setupToken });
        } else {
          startSession(result);
        }
      },
      "That code didn't work. Check your latest email, or send a new code."
    );
  };

  const submitPassword = (challengeToken: string) => {
    if (!password) return showError("Enter your password.");

    void run(
      "submit",
      async () => startSession(await postVerifyPassword(challengeToken, password)),
      "That password didn't work. Try again, or start over with a new code."
    );
  };

  const submitNewPassword = (setupToken: string) => {
    const problem = checkNewPassword(password);
    if (problem) return showError(problem);

    void run(
      "submit",
      async () => {
        try {
          startSession(await postSetupPassword(setupToken, password));
        } catch (caught) {
          if (errorStatus(caught) !== 400) throw caught;
          showError("Your password can't be your email address. Choose a different one.");
        }
      },
      "This step has expired. Start over to get a new code."
    );
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (step.name === "email") submitEmail();
    else if (step.name === "code") submitCode();
    else if (step.name === "password") submitPassword(step.challengeToken);
    else submitNewPassword(step.setupToken);
  };

  const submitButton = (label: string, pendingLabel: string) => (
    <Button type="submit" className="w-full font-semibold" disabled={pending !== null}>
      {pending === "submit" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {pending === "submit" ? pendingLabel : label}
    </Button>
  );

  const startOverButton = (
    <Button type="button" variant="ghost" className="w-full" disabled={pending !== null} onClick={() => goTo({ name: "email" })}>
      Start over
    </Button>
  );

  const passwordFieldProps = {
    type: isPasswordVisible ? "text" : "password",
    value: password,
    inputRef,
    error,
    autoFocus: true,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      setPassword(event.target.value);
      setError(null);
    }
  };

  const passwordExtras = (
    <>
      {/* Lets password managers save the password under the right email. */}
      <input type="email" autoComplete="username" value={email.trim()} readOnly hidden />
      <Button
        type="button"
        variant="outline"
        aria-pressed={isPasswordVisible}
        onClick={() => setIsPasswordVisible((visible) => !visible)}
      >
        Show password
      </Button>
    </>
  );

  return (
    <form key={step.name} noValidate onSubmit={handleSubmit} className="space-y-6">
      {step.name === "email" ? (
        <>
          <StepHeading title="Sign in to Splash Manager">We&apos;ll email you a code to sign in with.</StepHeading>
          <Field
            id="admin-email"
            label="Email address"
            type="email"
            autoComplete="username"
            // Not on first load: it would open the keyboard on a poolside tablet.
            autoFocus={hasChangedStep}
            value={email}
            inputRef={inputRef}
            error={error}
            onBlur={() => email && setError(checkEmail(email))}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
            }}
          />
          {submitButton("Send code", "Sending code…")}
        </>
      ) : null}

      {step.name === "code" ? (
        <>
          <StepHeading title="Enter your code">
            If <span className="font-medium text-foreground">{email.trim()}</span> belongs to an admin, a 6-digit code is
            on its way. It expires in 10 minutes.
          </StepHeading>
          <Field
            id="admin-code"
            label="6-digit code"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            value={code}
            inputRef={inputRef}
            error={error}
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, "").slice(0, 6));
              setError(null);
            }}
          />
          {submitButton("Sign in", "Signing in…")}
          <div className="grid gap-2">
            <Button
              type="button"
              variant="outline"
              className="w-full tabular-nums"
              disabled={pending !== null || resendWait > 0}
              onClick={resendCode}
            >
              {pending === "resend" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {resendWait > 0 ? `Send a new code in ${resendWait}s` : "Send a new code"}
            </Button>
            <Button type="button" variant="ghost" className="w-full" disabled={pending !== null} onClick={() => goTo({ name: "email" })}>
              Use a different email
            </Button>
          </div>
        </>
      ) : null}

      {step.name === "password" ? (
        <>
          <StepHeading title="Enter your password">Your code worked. Your account also needs a password.</StepHeading>
          <Field {...passwordFieldProps} id="admin-password" label="Password" autoComplete="current-password" />
          {passwordExtras}
          {submitButton("Sign in", "Signing in…")}
          {startOverButton}
        </>
      ) : null}

      {step.name === "setup" ? (
        <>
          <StepHeading title="Create your password">
            Your account can reach every club, so it needs a password as well as a code.
          </StepHeading>
          <Field
            {...passwordFieldProps}
            id="admin-new-password"
            label="New password"
            hint="Use at least 15 characters. A few unrelated words work well."
            autoComplete="new-password"
            onBlur={() => password && setError(checkNewPassword(password))}
          />
          {passwordExtras}
          {submitButton("Create password", "Creating password…")}
          {startOverButton}
        </>
      ) : null}
    </form>
  );
};
