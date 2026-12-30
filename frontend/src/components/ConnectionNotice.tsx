import { WifiOff } from "lucide-react";
import { useConnection } from "../hooks/useConnection";
import { useDashboardSummary } from "../hooks/useDashboard";
import { cn } from "../lib/utils";

/** Says nothing while the connection is fine, so staff notice it when it is not. */
export const ConnectionNotice = () => {
  // The summary refreshes every few seconds, which is how a lost connection is noticed on any page.
  useDashboardSummary();
  const { status } = useConnection();

  return (
    <div role="status">
      {status === "healthy" ? null : (
        <p
          className={cn(
            "flex items-center gap-2 px-4 py-3 text-sm font-medium md:px-6",
            status === "offline" ? "bg-danger-bg text-danger-fg" : "bg-warning-bg text-warning-fg"
          )}
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          {status === "offline"
            ? "You are offline. Check the internet connection. This page updates again once you are back online."
            : "Reconnecting. The numbers on this page may be a few seconds old."}
        </p>
      )}
    </div>
  );
};
