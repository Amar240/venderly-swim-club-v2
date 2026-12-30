export type StaffRole = "STAFF" | "ADMIN";

export interface StaffSession {
  id: string;
  clubId: string;
  email: string;
  name: string;
  role: StaffRole;
  demoAdmin?: boolean;
  platformAdmin?: boolean;
}

export interface SessionClub {
  id: string;
  name: string;
  slug: string;
  /** True for the Venderly team's own club, which has no dashboard. */
  isInternal: boolean;
  /** The season the club last saved prices for. Null until it has any. */
  seasonYear: number | null;
}

/** What every sign-in response returns. */
export interface SignedInSession {
  token: string;
  staff: StaffSession;
  club: SessionClub;
}

export interface AuthSession {
  token: string | null;
  staff: StaffSession | null;
  club: SessionClub | null;
  demoTempPin: string | null;
}

type AuthListener = (session: AuthSession) => void;

let token: string | null = null;
let staff: StaffSession | null = null;
let club: SessionClub | null = null;
let demoTempPin: string | null = null;
const listeners = new Set<AuthListener>();

const snapshot = (): AuthSession => ({ token, staff, club, demoTempPin });

const notify = (): void => {
  const session = snapshot();
  listeners.forEach((listener) => listener(session));
};

export const authStore = {
  getSession: snapshot,
  getToken: () => token,
  setSession: (session: SignedInSession, options?: { demoTempPin?: string | null }): void => {
    token = session.token;
    staff = session.staff;
    club = session.club;
    demoTempPin = options?.demoTempPin ?? null;
    notify();
  },
  /** After an admin saves pricing, so nobody has to sign in again to see the new season. */
  setSeasonYear: (seasonYear: number): void => {
    if (!club) return;
    club = { ...club, seasonYear };
    notify();
  },
  clear: (): void => {
    token = null;
    staff = null;
    club = null;
    demoTempPin = null;
    notify();
  },
  subscribe: (listener: AuthListener): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
};
