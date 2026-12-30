import { useEffect } from "react";

/** Names the browser tab while the caller is on screen, then puts the old name back. */
export const useDocumentTitle = (title: string): void => {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = title;
    return () => {
      document.title = previousTitle;
    };
  }, [title]);
};
