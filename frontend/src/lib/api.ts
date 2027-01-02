import axios from "axios";
import { authStore, type SessionClub, type SignedInSession, type StaffSession } from "./auth";
import type { MembershipType } from "./pricing";

export const api = axios.create({
  baseURL: "/api/v1",
  headers: {
    "Content-Type": "application/json"
  }
});

api.interceptors.request.use((config) => {
  const token = authStore.getToken();

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      authStore.clear();
    }

    return Promise.reject(error);
  }
);

export interface LoginResponse {
  status: "ok";
  data: SignedInSession;
}

export interface DemoAdminSessionResponse {
  token: string;
  staffEmail: string;
  tempPin: string | null;
  expiresAt: string;
  alreadyCreated: boolean;
  staff: StaffSession & { role: "ADMIN"; demoAdmin: true };
  club: SessionClub;
}

export const fetchDemoCapabilities = async (): Promise<{ fullAdmin: boolean }> => {
  const response = await api.get<{ fullAdmin: boolean }>("/demo/capabilities");
  return response.data;
};

export const postDemoAdminSession = async (
  clubId: string,
  prospectId: string
): Promise<DemoAdminSessionResponse> => {
  const response = await api.post<DemoAdminSessionResponse>(`/demo/${clubId}/admin-session`, { prospectId });
  return response.data;
};

export interface ResetDemoActivityResponse {
  clubId: string;
  activeEvents: number;
  historicalEvents: number;
  guestAdmissions: number;
}

export const postResetDemoActivity = async (clubId: string): Promise<ResetDemoActivityResponse> => {
  const response = await api.post<ResetDemoActivityResponse>(`/demo/${clubId}/reset-activity`);
  return response.data;
};

export interface DashboardSummary {
  visitedToday: number;
  visitedTodayMembers: number;
  visitedTodayGuests: number;
  currentlyInPool: number;
  currentlyInPoolMembers: number;
  currentlyInPoolGuests: number;
  guestsToday: number;
  newMembersToday: number;
  poolCapacity: number;
  capacityPercent: number;
}

export interface ActiveCheckinPerson {
  personId: string;
  firstName: string;
  lastName: string;
  membershipTier: string;
  checkedInAt: string;
  numGuests: number;
  checkinEventId: string;
}

export interface ActiveGuestGroup {
  checkinEventId: string;
  name: string;
  numGuests: number;
  checkedInAt: string;
}

export interface GuestCounts {
  adults: number;
  children: number;
}

/** A guest pass that can be used or was used. */
export interface GuestPass {
  id: string;
  ticketType: "adult" | "child";
  status: "available" | "used";
  /** Also null for a pass that was used before single passes existed. */
  usedAt: string | null;
}

export interface ActiveCheckinsResponse {
  count: number;
  persons: ActiveCheckinPerson[];
  /** Guests who came in on their own. */
  guestGroups: ActiveGuestGroup[];
}

export interface RecentActivityEvent {
  eventId: string;
  /** Null for guests who came in on their own. */
  personId: string | null;
  eventType: "check_in" | "sign_out" | string;
  personName: string;
  membershipTier: string;
  checkedInAt: string;
  signedOutAt: string | null;
  timestamp: string;
  numGuests: number;
}

export interface RecentActivityResponse {
  events: RecentActivityEvent[];
}

export interface SearchMatch {
  personId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  membershipTier: string;
  maxMembers: number;
  membershipStatus: string;
  isCurrentlyIn: boolean;
  familyMembers: string[];
}

export interface SearchResponse {
  matches: SearchMatch[];
}

export interface MemberListItem {
  personId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  personStatus: string;
  membershipId: string;
  membershipTier: string;
  maxMembers: number;
  membershipStatus: string;
  guestPassesTotal: number;
  guestPassesUsed: number;
  familyCount: number;
  isCurrentlyIn: boolean;
}

export interface MembersResponse {
  members: MemberListItem[];
}

export interface MembershipListItem {
  membershipId: string;
  accountHolderPersonId: string | null;
  accountHolderName: string;
  accountHolderFirstName: string;
  accountHolderLastName: string;
  tier: string;
  maxMembers: number;
  status: string;
  source: string;
  paymentStatus: string;
  needsPaymentHelp: boolean;
  guestPassesTotal: number;
  guestPassesUsed: number;
  familyCount: number;
  isAnyMemberCurrentlyIn: boolean;
  membersInPool: number;
}

export interface MembershipsResponse {
  memberships: MembershipListItem[];
}

export interface MemberDetailFamilyMember {
  personId: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone: string;
  age: number | null;
  relationship: string;
  allergies: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactEmail: string;
  notes: string;
  isPrimary: boolean;
  status: string;
  isCurrentlyIn: boolean;
  checkedInAt: string | null;
}

export interface MemberHistoryEvent {
  eventId: string;
  eventType: string;
  checkedInAt: string;
  signedOutAt: string | null;
  isActive: boolean;
  numGuests: number;
  source: string;
}

export interface WelcomeEmail {
  state: "not_sent" | "sending" | "sent" | "failed";
  sentAt: string | null;
  /** Why the newest try failed: see lib/welcomeEmail.ts. */
  error: string | null;
  willTryAgain: boolean;
}

export interface MemberDetail {
  personId: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone: string;
  age: number | null;
  relationship: string;
  allergies: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactEmail: string;
  notes: string;
  isPrimary: boolean;
  personStatus: string;
  membership: {
    membershipId: string;
    tier: string;
    maxMembers: number;
    status: string;
    source: string;
    paymentStatus: string;
    /** True when only Venderly can sort out the payment, such as after a refund. */
    needsPaymentHelp: boolean;
    confirmedPayment: { amountCents: number; paidAt: string } | null;
    startsAt: string | null;
    endsAt: string | null;
    addressStreet: string;
    addressCity: string;
    addressState: string;
    addressPostalCode: string;
    addressCountry: string;
    submittedAt: string | null;
    externalOrderId: string;
    emailVerified: boolean;
    phoneVerified: boolean;
    paymentAmountCents: number;
    guestPassesTotal: number;
    guestPassesUsed: number;
    currentGuestsInPool: number;
    guestPassesUsedToday: number;
    /** Null for a household whose passes are not adult or child passes. */
    guestPasses: GuestPass[] | null;
    /** Null for a household that did not come from the registration form. */
    welcomeEmail: WelcomeEmail | null;
  };
  family: MemberDetailFamilyMember[];
  history: MemberHistoryEvent[];
}

export interface MemberDetailResponse {
  member: MemberDetail;
}

export type GuestPassAdjustmentReason = "purchase" | "comp" | "error_fix" | "other";

export interface GuestPassAdjustmentResponse {
  membershipId: string;
  guestPassesTotal: number;
  guestPassesUsed: number;
  adjustment: number;
}

export interface ManualCheckinResponse {
  success: true;
  message: string;
  personName: string;
  checkinEventId: string;
  checkedInAt: string;
  membershipTier: string;
  maxMembers: number;
  currentlyCheckedIn: number;
  guestsCheckedIn: number;
  guestPassesRemaining: number;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "STAFF";
  isActive: boolean;
  createdAt: string;
}

export interface ActivityEvent {
  eventId: string;
  timestamp: string;
  actionType: "manual_checkin" | "manual_signout";
  staffId: string;
  staffName: string;
  memberName: string;
}

export interface EditActivityEvent {
  id: string;
  createdAt: string;
  changedBy: "staff" | "family";
  /** Null for a change the family made itself. */
  staff: {
    id: string;
    name: string;
  } | null;
  targetType: string;
  targetLabel: string;
  changes: Record<string, unknown>;
}

export type ReportRange = "today" | "week" | "month" | "season";

export interface ReportsSummary {
  range: ReportRange;
  startDate: string;
  endDate: string;
  generatedAt: string;
  kpis: {
    totalVisits: { value: number; delta: number | null };
    uniqueMembers: { value: number; delta: number | null };
    avgPerOpenDay: { value: number; delta: number | null };
    openDays: number;
    busiestDay: { date: string; count: number } | null;
  };
  dailyVisits: Array<{
    date: string;
    members: number;
    guests: number;
    weekday: number;
    peakMembers: number;
    peakPct: number;
  }>;
  peakHeatmap: Array<{ weekday: number; hour: number; count: number }>;
  engagement: {
    buckets: { never: number; casual: number; regular: number };
    neverVisited: Array<{
      membershipId: string;
      primaryPersonId: string | null;
      householdName: string;
      email: string | null;
      phone: string | null;
      tier: string;
      memberSince: string | null;
    }>;
  };
  guestPasses: {
    revenueCents: number;
    packsSold: number;
    passesSold: number;
    guestsAdmitted: number;
    topBuyers: Array<{ householdName: string; packs: number; passes: number }>;
    buyers: Array<{
      householdName: string;
      email: string | null;
      packs: number;
      passes: number;
      guestsAdmitted: number;
    }>;
  };
  capacity: {
    maxCapacity: number;
    avgDailyPeakPct: number;
    daysOver80Pct: number;
    note: "peak concurrency";
  };
  staffActivity: Array<{
    staffId: string;
    name: string;
    manualCheckins: number;
    manualSignouts: number;
    edits: number;
  }>;
  insights: Array<{
    type: "peak" | "engagement" | "revenue" | "unused" | "capacity";
    text: string;
  }>;
}

export type WebhookEventStatus = "RECEIVED" | "PROCESSED" | "FAILED";
export type WebhookEndpoint = "signup" | "checkin" | "signout" | "guestpass" | "registration";

export interface WebhookEventListItem {
  id: string;
  endpoint: WebhookEndpoint;
  status: WebhookEventStatus;
  replayOfId: string | null;
  receivedAt: string;
  processedAt: string | null;
  memberName: string;
}

export interface WebhookEventList {
  events: WebhookEventListItem[];
  /** False on servers that cannot run an event again. */
  canReplay: boolean;
}

export type SignInClub = Pick<SessionClub, "name" | "slug">;

export const getSignInClub = async (clubSlug: string): Promise<SignInClub> => {
  const response = await api.get<{ data: { club: SignInClub } }>(`/auth/clubs/${encodeURIComponent(clubSlug)}`);
  return response.data.data.club;
};

export const postLogin = async (clubSlug: string, pin: string): Promise<LoginResponse> => {
  const response = await api.post<LoginResponse>("/auth/login", { clubSlug, pin });
  return response.data;
};

export type VerifyLoginCodeResult =
  | LoginResponse["data"]
  | { passwordRequired: true; challengeToken: string }
  | { passwordSetupRequired: true; setupToken: string };

export const postRequestLoginCode = async (email: string): Promise<void> => {
  await api.post("/auth/email/request", { email });
};

export const postVerifyLoginCode = async (email: string, code: string): Promise<VerifyLoginCodeResult> => {
  const response = await api.post<{ data: VerifyLoginCodeResult }>("/auth/email/verify", { email, code });
  return response.data.data;
};

export const postVerifyPassword = async (challengeToken: string, password: string): Promise<LoginResponse["data"]> => {
  const response = await api.post<LoginResponse>("/auth/password/verify", { challengeToken, password });
  return response.data.data;
};

export const postSetupPassword = async (setupToken: string, newPassword: string): Promise<LoginResponse["data"]> => {
  const response = await api.post<LoginResponse>("/auth/password/setup", { setupToken, newPassword });
  return response.data.data;
};

export type GhlCheckResult = "ok" | "missing_scope" | "unauthorized" | "unavailable";

export interface GhlTokenTest {
  payments: GhlCheckResult;
  forms: GhlCheckResult;
}

export interface GhlTokenInfo {
  isSet: boolean;
  tokenLast4: string | null;
  setAt: string | null;
  lastCheckedAt: string | null;
  lastCheckResult: GhlTokenTest | null;
}

export interface PlatformClub {
  id: string;
  name: string;
  slug: string;
  ghlLocationId: string | null;
  webhookSecretSetAt: string | null;
  ghlToken: GhlTokenInfo;
  isActive: boolean;
  createdAt: string;
  staffCount: number;
  membershipCount: number;
}

export interface ClubAdmin {
  id: string;
  name: string;
  email: string;
}

export interface ClubAdminListItem extends ClubAdmin {
  isActive: boolean;
  createdAt: string;
}

export interface InviteAdminInput {
  adminName: string;
  adminEmail: string;
}

export interface CreateClubInput extends InviteAdminInput {
  name: string;
  slug: string;
  ghlLocationId?: string;
}

export interface AdminInviteResult {
  admin: ClubAdmin;
  /** False when the admin was saved but the email could not be sent. */
  inviteSent: boolean;
}

export interface CreateClubResult extends AdminInviteResult {
  club: Omit<PlatformClub, "staffCount" | "membershipCount" | "webhookSecretSetAt" | "ghlToken">;
}

export const listClubs = async (): Promise<PlatformClub[]> => {
  const response = await api.get<{ data: { clubs: PlatformClub[] } }>("/platform/clubs");
  return response.data.data.clubs;
};

export const createClub = async (input: CreateClubInput): Promise<CreateClubResult> => {
  const response = await api.post<{ data: CreateClubResult }>("/platform/clubs", input);
  return response.data.data;
};

/** Null removes the ID. */
export const setGhlLocationId = async (
  clubId: string,
  ghlLocationId: string | null
): Promise<Pick<PlatformClub, "id" | "ghlLocationId">> => {
  const response = await api.patch<{ data: { club: Pick<PlatformClub, "id" | "ghlLocationId"> } }>(
    `/platform/clubs/${clubId}`,
    { ghlLocationId }
  );
  return response.data.data.club;
};

export interface NewWebhookSecret {
  secret: string;
  webhookSecretSetAt: string;
}

/** Replaces any earlier secret. The server never shows this one again. */
export const createWebhookSecret = async (clubId: string): Promise<NewWebhookSecret> => {
  const response = await api.post<{ data: NewWebhookSecret }>(`/platform/clubs/${clubId}/webhook-secret`);
  return response.data.data;
};

/** Replaces any earlier token. The server never sends the token back. */
export const setGhlToken = async (clubId: string, token: string): Promise<void> => {
  await api.put(`/platform/clubs/${clubId}/ghl-token`, { token });
};

export const removeGhlToken = async (clubId: string): Promise<void> => {
  await api.delete(`/platform/clubs/${clubId}/ghl-token`);
};

/** One contact's payments as GoHighLevel sent them. The server refuses unless all are in test mode. */
export const fetchTestPayments = async (clubId: string, contactId: string): Promise<unknown> => {
  const response = await api.post<{ data: unknown }>(`/platform/clubs/${clubId}/ghl-token/sample-transactions`, {
    contactId
  });
  return response.data.data;
};

export const testGhlToken = async (clubId: string): Promise<GhlTokenTest> => {
  const response = await api.post<{ data: GhlTokenTest }>(`/platform/clubs/${clubId}/ghl-token/test`);
  return response.data.data;
};

export interface WelcomeEmailProgress {
  contactEmail: string | null;
  /** True once someone pressed the button for this club. */
  isStarted: boolean;
  /** Households that get nothing until someone presses "Send welcome emails". */
  waiting: number;
  /** Households whose tries all failed. */
  stopped: number;
  /** Households the timed job takes care of by itself. */
  due: number;
  /** Why the club's newest email failed, or null when it was sent. */
  lastError: string | null;
  isTestMode: boolean;
}

export const fetchWelcomeProgress = async (clubId: string): Promise<WelcomeEmailProgress> => {
  const response = await api.get<{ data: WelcomeEmailProgress }>(`/platform/clubs/${clubId}/welcome-emails`);
  return response.data.data;
};

export const startWelcomeEmails = async (clubId: string): Promise<WelcomeEmailProgress> => {
  const response = await api.post<{ data: WelcomeEmailProgress }>(`/platform/clubs/${clubId}/welcome-emails/start`);
  return response.data.data;
};

/** Null removes it. */
export const setContactEmail = async (clubId: string, contactEmail: string | null): Promise<WelcomeEmailProgress> => {
  const response = await api.put<{ data: WelcomeEmailProgress }>(`/platform/clubs/${clubId}/contact-email`, {
    contactEmail
  });
  return response.data.data;
};

export interface RegistrationEventListItem {
  id: string;
  receivedAt: string;
  status: WebhookEventStatus;
  errorMessage: string | null;
}

export interface RegistrationEvent extends RegistrationEventListItem {
  rawPayload: unknown;
}

export const listRegistrationEvents = async (clubId: string): Promise<RegistrationEventListItem[]> => {
  const response = await api.get<{ data: { events: RegistrationEventListItem[] } }>(
    `/platform/clubs/${clubId}/registration-events`
  );
  return response.data.data.events;
};

/** The server records each call as a view of the family's details. */
export const getRegistrationEvent = async (clubId: string, eventId: string): Promise<RegistrationEvent> => {
  const response = await api.get<{ data: { event: RegistrationEvent } }>(
    `/platform/clubs/${clubId}/registration-events/${eventId}`
  );
  return response.data.data.event;
};

/** Tries again to turn a waiting or failed registration into a membership. */
export const processRegistrationEvent = async (clubId: string, eventId: string): Promise<RegistrationEventListItem> => {
  const response = await api.post<{ data: { event: RegistrationEventListItem } }>(
    `/platform/clubs/${clubId}/registration-events/${eventId}/process`
  );
  return response.data.data.event;
};

export const listClubAdmins = async (clubId: string): Promise<ClubAdminListItem[]> => {
  const response = await api.get<{ data: { admins: ClubAdminListItem[] } }>(`/platform/clubs/${clubId}/admins`);
  return response.data.data.admins;
};

export const inviteClubAdmin = async (clubId: string, input: InviteAdminInput): Promise<AdminInviteResult> => {
  const response = await api.post<{ data: AdminInviteResult }>(`/platform/clubs/${clubId}/admins`, input);
  return response.data.data;
};

export const resendAdminInvite = async (clubId: string, staffId: string): Promise<AdminInviteResult> => {
  const response = await api.post<{ data: AdminInviteResult }>(
    `/platform/clubs/${clubId}/admins/${staffId}/resend-invite`
  );
  return response.data.data;
};

export type AdminRemovalOutcome = "deleted" | "switched_off";

export const removeClubAdmin = async (
  clubId: string,
  staffId: string,
  removeLastAdmin: boolean
): Promise<AdminRemovalOutcome> => {
  const response = await api.post<{ data: { outcome: AdminRemovalOutcome } }>(
    `/platform/clubs/${clubId}/admins/${staffId}/remove`,
    { removeLastAdmin }
  );
  return response.data.data.outcome;
};

/** A Venderly admin. */
export interface TeamMember {
  id: string;
  name: string;
  email: string;
  /** "invited" until they create their password. */
  status: "active" | "invited";
  addedAt: string;
  /** Null for the first admin, who was made when the server was set up. */
  addedBy: string | null;
  lastSignInAt: string | null;
}

export interface TeamInviteResult {
  member: Pick<TeamMember, "id" | "name" | "email">;
  /** False when the person was saved but the email could not be sent. */
  inviteSent: boolean;
}

export const listTeam = async (): Promise<TeamMember[]> => {
  const response = await api.get<{ data: { team: TeamMember[] } }>("/platform/team");
  return response.data.data.team;
};

export const inviteTeamMember = async (input: { name: string; email: string }): Promise<TeamInviteResult> => {
  const response = await api.post<{ data: TeamInviteResult }>("/platform/team/invites", input);
  return response.data.data;
};

export const resendTeamInvite = async (staffId: string): Promise<TeamInviteResult> => {
  const response = await api.post<{ data: TeamInviteResult }>(`/platform/team/${staffId}/resend-invite`);
  return response.data.data;
};

export const removeTeamMember = async (staffId: string): Promise<void> => {
  await api.post(`/platform/team/${staffId}/remove`);
};

export const postManualCheckin = async (personId: string, numGuests = 0): Promise<ManualCheckinResponse> => {
  const response = await api.post<ManualCheckinResponse>("/dashboard/checkin/manual", { personId, numGuests });
  return response.data;
};

/** One person's pass. The code is what the QR code holds. */
export interface PersonPass {
  id: string;
  name: string;
  kind: string;
  code: string;
}

export interface ScannedPerson {
  id: string;
  firstName: string;
  lastName: string;
  kind: string;
  isInPool: boolean;
}

export interface ScannedHousehold {
  membershipId: string;
  name: string;
  canEnter: boolean;
  /** Why the household may not enter. Null when it may. */
  refusal: string | null;
  /** The person whose pass was scanned. */
  personId: string;
  /** Null for a household whose passes are not adult or child passes. */
  guestPasses: GuestCounts | null;
  people: ScannedPerson[];
}

export interface HouseholdCheckin {
  checkedIn: { personId: string; name: string }[];
  guests: GuestCounts;
  checkedInAt: string;
}

export const fetchHouseholdPasses = async (membershipId: string): Promise<PersonPass[]> => {
  const response = await api.get<{ data: PersonPass[] }>(`/admin/memberships/${membershipId}/passes`);
  return response.data.data;
};

export const replacePass = async (personId: string): Promise<PersonPass> => {
  const response = await api.post<{ data: PersonPass }>(`/admin/persons/${personId}/pass/replace`);
  return response.data.data;
};

export const fetchSiteLink = async (membershipId: string): Promise<string> => {
  const response = await api.get<{ data: { url: string } }>(`/admin/memberships/${membershipId}/site-link`);
  return response.data.data.url;
};

export const postReplaceSiteLink = (membershipId: string) =>
  api.post(`/admin/memberships/${membershipId}/site-link/replace`);

export const sendWelcomeEmail = async (membershipId: string): Promise<WelcomeEmail> => {
  const response = await api.post<{ data: WelcomeEmail }>(`/admin/memberships/${membershipId}/welcome-email`);
  return response.data.data;
};

export const lookUpPass = async (code: string): Promise<ScannedHousehold> => {
  const response = await api.post<{ data: ScannedHousehold }>("/dashboard/pass/lookup", { code });
  return response.data.data;
};

export interface HouseholdCheckinRequest {
  membershipId: string;
  personIds: string[];
  guests: GuestCounts;
}

export const postGuestPasses = (membershipId: string, body: GuestCounts & { note: string }) =>
  api.post(`/admin/memberships/${membershipId}/guest-passes`, body);

export const postVoidGuestPass = (id: string, note: string) => api.post(`/admin/guest-passes/${id}/void`, { note });

export const checkInHousehold = async (request: HouseholdCheckinRequest): Promise<HouseholdCheckin> => {
  const response = await api.post<{ data: HouseholdCheckin }>("/dashboard/checkin/household", request);
  return response.data.data;
};

export const postUpdateCapacity = async (capacity: number): Promise<{ success: boolean; capacity: number }> => {
  const response = await api.post<{ success: boolean; capacity: number }>("/dashboard/capacity", { capacity });
  return response.data;
};

export const fetchStaff = async (): Promise<{ staff: StaffMember[] }> => {
  const response = await api.get<{ staff: StaffMember[] }>("/admin/staff");
  return response.data;
};

export const createStaff = async (data: {
  name: string;
  email: string;
  pin: string;
  role: "ADMIN" | "STAFF";
}): Promise<{ staff: StaffMember }> => {
  const response = await api.post<{ staff: StaffMember }>("/admin/staff", data);
  return response.data;
};

export const updateStaff = async (
  id: string,
  data: Partial<{ name: string; pin: string; role: "ADMIN" | "STAFF" }>
): Promise<{ staff: StaffMember }> => {
  const response = await api.patch<{ staff: StaffMember }>(`/admin/staff/${id}`, data);
  return response.data;
};

export const deactivateStaff = async (id: string): Promise<void> => {
  await api.delete(`/admin/staff/${id}`);
};

export const fetchActivity = async (params: {
  staffId?: string;
  date?: string;
  limit?: number;
}): Promise<{ events: ActivityEvent[] }> => {
  const response = await api.get<{ events: ActivityEvent[] }>("/admin/activity", { params });
  return response.data;
};

export const fetchEditActivity = async (params: {
  staffId?: string;
  date?: string;
  limit?: number;
}): Promise<{ events: EditActivityEvent[] }> => {
  const response = await api.get<{ events: EditActivityEvent[] }>("/admin/edits", { params });
  return response.data;
};

export const getReportsSummary = async (range: ReportRange): Promise<ReportsSummary> => {
  const response = await api.get<ReportsSummary>("/reports/summary", { params: { range } });
  return response.data;
};

export const fetchWebhookEvents = async (params: {
  status?: WebhookEventStatus;
  endpoint?: WebhookEndpoint;
  limit?: number;
}): Promise<WebhookEventList> => {
  const response = await api.get<WebhookEventList>("/admin/webhooks", { params });
  return response.data;
};

export const replayWebhookEvent = async (
  id: string
): Promise<{ replayedEventId: string; status: WebhookEventStatus; statusCode: number }> => {
  const response = await api.post<{ replayedEventId: string; status: WebhookEventStatus; statusCode: number }>(
    `/admin/webhooks/${id}/replay`
  );
  return response.data;
};

export const patchPerson = async (
  personId: string,
  body: Record<string, unknown>
): Promise<{ person: Record<string, unknown> }> => {
  const response = await api.patch<{ person: Record<string, unknown> }>(`/members/persons/${personId}`, body);
  return response.data;
};

export interface AddPersonResponse {
  person: { id: string; firstName: string; lastName: string };
  maxMembersIncreasedTo?: number;
}

export const postAddPerson = async (
  membershipId: string,
  body: Record<string, unknown>
): Promise<AddPersonResponse> => {
  const response = await api.post<AddPersonResponse>(`/members/memberships/${membershipId}/persons`, body);
  return response.data;
};

export const postAdjustGuestPasses = async (
  membershipId: string,
  body: { quantity: number; reason: GuestPassAdjustmentReason; notes?: string }
): Promise<GuestPassAdjustmentResponse> => {
  const response = await api.post<GuestPassAdjustmentResponse>(
    `/members/memberships/${membershipId}/passes/adjust`,
    body
  );
  return response.data;
};

export const deletePerson = async (personId: string): Promise<{ personId: string }> => {
  const response = await api.delete<{ personId: string }>(`/members/persons/${personId}`);
  return response.data;
};

export const patchAddress = async (
  membershipId: string,
  body: Record<string, unknown>
): Promise<{ membership: Record<string, unknown> }> => {
  const response = await api.patch<{ membership: Record<string, unknown> }>(
    `/members/memberships/${membershipId}/address`,
    body
  );
  return response.data;
};

export const patchEmergency = async (
  membershipId: string,
  body: Record<string, unknown>
): Promise<{ membershipId: string; updatedCount: number }> => {
  const response = await api.patch<{ membershipId: string; updatedCount: number }>(
    `/members/memberships/${membershipId}/emergency`,
    body
  );
  return response.data;
};

export const fetchMemberships = async (params: { q?: string; tier?: string }): Promise<MembershipsResponse> => {
  const response = await api.get<MembershipsResponse>("/memberships", { params });
  return response.data;
};

/** A registration that did not add up. A number the form did not give is null. */
export interface RegistrationToReview {
  membershipId: string;
  payerPersonId: string | null;
  payerName: string;
  membershipType: string;
  adults: number | null;
  children: number | null;
  /** Null when the club's pricing gives no price for this household, or was not set when it arrived. */
  expectedCents: number | null;
  formTotalCents: number | null;
  overAgeChildAge: number | null;
  reasons: string[];
  dueCents: number | null;
  /** The payment that was found when its amount was not the amount due. */
  paidCents: number | null;
  canAcceptPayment: boolean;
  needsPaymentHelp: boolean;
  submittedAt: string | null;
}

export const fetchRegistrationsToReview = async (): Promise<RegistrationToReview[]> => {
  const response = await api.get<{ data: RegistrationToReview[] }>("/admin/registrations/review");
  return response.data.data;
};

export interface SettleRegistrationInput {
  membershipId: string;
  note: string;
  acceptPayment: boolean;
}

export const settleRegistration = async ({ membershipId, ...body }: SettleRegistrationInput): Promise<void> => {
  await api.post(`/admin/registrations/${membershipId}/resolve`, body);
};

export interface PaymentCheck {
  outcome: string;
  paymentStatus: string;
}

export const checkRegistrationPayment = async (membershipId: string): Promise<PaymentCheck> => {
  const response = await api.post<{ data: PaymentCheck }>(`/admin/registrations/${membershipId}/check-payment`);
  return response.data.data;
};

export interface PricingInput {
  seasonYear: number;
  firstMemberCents: number;
  additionalMemberCents: number;
  maxAdults: number;
  maxChildren: number;
  childMaxAge: number;
  membershipTypes: MembershipType[];
  ownerNowCents: number;
  adultAsChildFeeCents: number;
  babysitterPriceCents: number;
  babysitterLimit: number;
  guestPassAdultCents: number;
  guestPassChildCents: number;
}

export interface ClubPricing extends PricingInput {
  updatedAt: string;
  updatedByName: string | null;
}

/** Null when the club has not set its prices yet. */
export const fetchPricing = async (): Promise<ClubPricing | null> => {
  const response = await api.get<{ data: ClubPricing | null }>("/admin/settings/pricing");
  return response.data.data;
};

export const savePricing = async (input: PricingInput): Promise<ClubPricing> => {
  const response = await api.put<{ data: ClubPricing }>("/admin/settings/pricing", input);
  return response.data.data;
};
