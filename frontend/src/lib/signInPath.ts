const PIN_CLUB_KEY = "splash-manager.pin-club";

export const getClubSignInPath = (clubSlug: string): string => `/login/${encodeURIComponent(clubSlug)}`;

/** Remembers, in this browser tab, which club's keypad was used. Holds the club's slug only, never the PIN. */
export const rememberPinClub = (clubSlug: string): void => window.sessionStorage.setItem(PIN_CLUB_KEY, clubSlug);

export const forgetPinClub = (): void => window.sessionStorage.removeItem(PIN_CLUB_KEY);

/** Plain /login has no keypad, so staff who signed in with a PIN go back to their club's page. */
export const getSignInPath = (): string => {
  const clubSlug = window.sessionStorage.getItem(PIN_CLUB_KEY);
  return clubSlug ? getClubSignInPath(clubSlug) : "/login";
};
