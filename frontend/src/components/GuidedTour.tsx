import { ArrowLeft, ArrowRight, Check, Loader2, RefreshCw, X } from "lucide-react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

export type GuidedTourStep = {
  id: string;
  title: string;
  description: string;
  target: string;
};

type GuidedTourProps = {
  open: boolean;
  steps: GuidedTourStep[];
  currentStep: number;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
  interactive?: boolean;
  nextDisabled?: boolean;
  nextLabel?: string;
  actionMessage?: ReactNode;
  actionButtonLabel?: string;
  onAction?: () => void;
  onSkipAction?: () => void;
};

type TargetBox = {
  top: number;
  left: number;
  width: number;
  height: number;
};

const getTargetBox = (selector: string): TargetBox | null => {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return {
    top: Math.max(8, rect.top - 7),
    left: Math.max(8, rect.left - 7),
    width: Math.min(window.innerWidth - 16, rect.width + 14),
    height: Math.min(window.innerHeight - 16, rect.height + 14)
  };
};

export const GuidedTour = ({
  open,
  steps,
  currentStep,
  onBack,
  onNext,
  onSkip,
  interactive = false,
  nextDisabled = false,
  nextLabel,
  actionMessage,
  actionButtonLabel,
  onAction,
  onSkipAction
}: GuidedTourProps) => {
  const [targetBox, setTargetBox] = useState<TargetBox | null>(null);
  const [targetStatus, setTargetStatus] = useState<"loading" | "ready" | "missing">("loading");
  const [locateAttempt, setLocateAttempt] = useState(0);
  const step = steps[currentStep];

  useEffect(() => {
    if (!open || !step) return undefined;

    setTargetBox(null);
    setTargetStatus("loading");
    let settleTimer = 0;
    let missingTimer = 0;
    let observer: MutationObserver | null = null;

    const locate = (scroll = false): boolean => {
      const element = document.querySelector<HTMLElement>(step.target);
      if (!element) return false;

      setTargetStatus("ready");
      if (scroll) {
        element.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
        settleTimer = window.setTimeout(() => setTargetBox(getTargetBox(step.target)), 350);
      } else {
        setTargetBox(getTargetBox(step.target));
      }
      observer?.disconnect();
      window.clearTimeout(missingTimer);
      return true;
    };

    if (!locate(true)) {
      observer = new MutationObserver(() => {
        locate(true);
      });
      observer.observe(document.body, { childList: true, subtree: true });
      missingTimer = window.setTimeout(() => {
        observer?.disconnect();
        setTargetStatus("missing");
      }, 10_000);
    }

    const update = (): void => {
      if (targetStatus !== "missing") locate(false);
    };
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);

    return () => {
      window.clearTimeout(settleTimer);
      window.clearTimeout(missingTimer);
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [locateAttempt, open, step]);

  if (!open || !step) return null;

  const tooltipStyle = targetBox
    ? ({
        "--tour-target-top": `${targetBox.top}px`,
        "--tour-target-left": `${targetBox.left}px`,
        "--tour-target-width": `${targetBox.width}px`,
        "--tour-target-height": `${targetBox.height}px`,
        "--tour-tip-left": `${Math.min(
          Math.max(16, targetBox.left),
          Math.max(16, window.innerWidth - 386)
        )}px`,
        "--tour-tip-top": `${
          targetBox.top + targetBox.height + 250 < window.innerHeight
            ? targetBox.top + targetBox.height + 14
            : Math.max(16, targetBox.top - 224)
        }px`
      } as CSSProperties)
    : undefined;

  const isLast = currentStep === steps.length - 1;

  return (
    <div
      className={`guided-tour${targetBox ? " has-target" : ""}${interactive ? " is-interactive" : ""}`}
      style={tooltipStyle}
      aria-live="polite"
    >
      <div className="guided-tour-shade" aria-hidden="true" />
      {targetBox ? <div className="guided-tour-spotlight" aria-hidden="true" /> : null}
      <section className="guided-tour-tip" role="dialog" aria-modal="false" aria-label={step.title}>
        <div className="guided-tour-tip-header">
          <span>Step {currentStep + 1} of {steps.length}</span>
          <button type="button" onClick={onSkip} aria-label="Exit product tour">
            <X aria-hidden="true" />
          </button>
        </div>
        <h2>{step.title}</h2>
        <p>{step.description}</p>
        {targetStatus === "loading" ? (
          <p className="guided-tour-status">
            <Loader2 className="guided-tour-spin" aria-hidden="true" /> Loading this section...
          </p>
        ) : null}
        {targetStatus === "missing" ? (
          <div className="guided-tour-target-error" role="status">
            <p>This section could not load.</p>
            <div>
              <button type="button" onClick={() => setLocateAttempt((attempt) => attempt + 1)}>
                <RefreshCw aria-hidden="true" /> Retry
              </button>
              <button type="button" onClick={onNext}>Skip this step</button>
            </div>
          </div>
        ) : null}
        {actionMessage ? (
          <div className="guided-tour-action-panel">
            <p>{actionMessage}</p>
            {actionButtonLabel && onAction ? (
              <button type="button" onClick={onAction}>
                {actionButtonLabel} <ArrowRight aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="guided-tour-progress" aria-hidden="true">
          {steps.map((item, index) => (
            <i className={index <= currentStep ? "is-active" : ""} key={item.id} />
          ))}
        </div>
        <div className="guided-tour-actions">
          <div>
            <button type="button" className="guided-tour-skip" onClick={onSkip}>Skip tour</button>
            {onSkipAction ? (
              <button type="button" className="guided-tour-skip" onClick={onSkipAction}>Skip action</button>
            ) : null}
          </div>
          <div>
            <button type="button" className="guided-tour-secondary" onClick={onBack} disabled={currentStep === 0}>
              <ArrowLeft aria-hidden="true" /> Back
            </button>
            <button type="button" className="guided-tour-primary" onClick={onNext} disabled={nextDisabled}>
              {isLast ? (
                <>
                  Finish <Check aria-hidden="true" />
                </>
              ) : (
                <>
                  {nextLabel ?? "Next"} <ArrowRight aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};

type TourWelcomeProps = {
  open: boolean;
  eyebrow: string;
  title: string;
  description: string;
  actionLabel: string;
  onStart: () => void;
  onDismiss: () => void;
  children?: ReactNode;
};

export const TourWelcome = ({
  open,
  eyebrow,
  title,
  description,
  actionLabel,
  onStart,
  onDismiss,
  children
}: TourWelcomeProps) => {
  if (!open) return null;

  return (
    <div className="guided-tour-welcome-backdrop">
      <section className="guided-tour-welcome" role="dialog" aria-modal="true" aria-labelledby="tour-welcome-title">
        <span>{eyebrow}</span>
        <h2 id="tour-welcome-title">{title}</h2>
        <p>{description}</p>
        {children}
        <div>
          <button type="button" className="guided-tour-secondary" onClick={onDismiss}>
            Explore on my own
          </button>
          <button type="button" className="guided-tour-primary" onClick={onStart}>
            {actionLabel} <ArrowRight aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
};

type TourCompletionProps = {
  open: boolean;
  title: string;
  description: string;
  trialHref: string;
  bookingHref: string;
  onClose: () => void;
  onTrialClick: () => void;
  onBookingClick: () => void;
};

export const TourCompletion = ({
  open,
  title,
  description,
  trialHref,
  bookingHref,
  onClose,
  onTrialClick,
  onBookingClick
}: TourCompletionProps) => {
  if (!open) return null;

  return (
    <div className="guided-tour-welcome-backdrop">
      <section className="guided-tour-welcome guided-tour-completion" role="dialog" aria-modal="true">
        <span>Tour complete</span>
        <h2>{title}</h2>
        <p>{description}</p>
        <div>
          <button type="button" className="guided-tour-secondary" onClick={onClose}>Keep exploring</button>
          <a className="guided-tour-secondary" href={bookingHref} target="_blank" rel="noopener noreferrer" onClick={onBookingClick}>
            Schedule your demo
          </a>
          <a className="guided-tour-primary" href={trialHref} onClick={onTrialClick}>Start free trial</a>
        </div>
      </section>
    </div>
  );
};
