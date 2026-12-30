import { canRetryAdminError, describeAdminError } from "../lib/apiErrors";
import { Button } from "./ui/button";

interface LoadErrorProps {
  /** What could not be loaded, such as "We couldn't load your staff". */
  title: string;
  error: unknown;
  onRetry: () => void;
}

/** Fills the place of an admin page's content when its request fails. */
export const LoadError = ({ title, error, onRetry }: LoadErrorProps) => (
  <div role="alert" className="flex flex-col items-center gap-2 px-6 py-10 text-center">
    <p className="font-display text-base font-semibold text-foreground">{title}</p>
    <p className="max-w-md text-sm text-muted-foreground">{describeAdminError(error)}</p>
    {canRetryAdminError(error) ? (
      <Button variant="outline" className="mt-2" onClick={onRetry}>
        Retry
      </Button>
    ) : null}
  </div>
);
