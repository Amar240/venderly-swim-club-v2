import { useEffect } from "react";
import { useBlocker } from "react-router-dom";
import { authStore } from "../lib/auth";

/**
 * Stops a move to another page while there are unsaved changes, so the page can ask first.
 * Closing or reloading the tab gets the browser's own question.
 */
export const useUnsavedChangesGuard = (hasUnsavedChanges: boolean) => {
  // Signing out has its own question, and by then the session is gone, so it must not be stopped.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      hasUnsavedChanges && authStore.getToken() !== null && currentLocation.pathname !== nextLocation.pathname
  );

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const askBeforeClosing = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", askBeforeClosing);
    return () => window.removeEventListener("beforeunload", askBeforeClosing);
  }, [hasUnsavedChanges]);

  return blocker;
};
