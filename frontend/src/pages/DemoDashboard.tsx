import axios from "axios";
import { m } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ExternalLink,
  House,
  Loader2,
  LayoutDashboard,
  Search,
  Ticket,
  UserRound,
  UsersRound,
  X
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, fetchDemoCapabilities, postDemoAdminSession } from "../lib/api";
import { SplashBrand } from "../components/SplashBrand";
import { PublicDemoTour } from "../components/PublicDemoTour";
import { getDemoCapability, setDemoCapability } from "../lib/demoSession";
import { authStore } from "../lib/auth";
import { queryClient } from "../lib/queryClient";
import { BOOKING_URL } from "../lib/marketingLinks";
import { trackDemoTourEvent } from "../lib/tourAnalytics";

type DemoPerson = {
  firstName: string;
  lastName: string;
  age: number | null;
  isPrimary: boolean;
  relationship: string;
};

type DemoMembership = {
  id: string;
  accountHolderName: string;
  tier: string;
  guestPassesTotal: number;
  maxMembers: number;
  persons: DemoPerson[];
};

type DemoOverview = {
  club: { name: string };
  summary: {
    memberships: number;
    members: number;
    families: number;
    guestPasses: number;
    tiers: Array<{ tier: string; count: number }>;
  };
  memberships: DemoMembership[];
};

type OverviewState =
  | { status: "loading" }
  | { status: "success"; overview: DemoOverview }
  | { status: "error"; notFound: boolean };

const fullName = (person: DemoPerson): string => `${person.firstName} ${person.lastName}`.trim();

export const DemoDashboard = () => {
  const { clubId = "" } = useParams<{ clubId: string }>();
  const [state, setState] = useState<OverviewState>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [fullAdminAvailable, setFullAdminAvailable] = useState(false);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState("");
  const [rosterVisible, setRosterVisible] = useState(false);
  const [closingCtaVisible, setClosingCtaVisible] = useState(false);
  const [conversionDockDismissed, setConversionDockDismissed] = useState(false);
  const rosterRef = useRef<HTMLElement>(null);
  const closingCtaRef = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  const hasDemoCapability = Boolean(getDemoCapability(clubId));

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Your Club Dashboard | Splash Manager";
    const controller = new AbortController();

    const load = async (): Promise<void> => {
      try {
        const response = await api.get<DemoOverview>(`/demo/${clubId}/overview`, {
          signal: controller.signal
        });
        setState({ status: "success", overview: response.data });
        document.title = `${response.data.club.name} | Splash Manager Demo`;
      } catch (error) {
        if (axios.isCancel(error)) {
          return;
        }
        setState({
          status: "error",
          notFound: axios.isAxiosError(error) && error.response?.status === 404
        });
      }
    };

    void load();
    return () => {
      controller.abort();
      document.title = previousTitle;
    };
  }, [clubId]);

  useEffect(() => {
    void fetchDemoCapabilities()
      .then((result) => setFullAdminAvailable(result.fullAdmin))
      .catch(() => setFullAdminAvailable(false));
  }, []);

  useEffect(() => {
    const roster = rosterRef.current;
    const closingCta = closingCtaRef.current;
    if (!roster || !closingCta) {
      return;
    }

    const rosterObserver = new IntersectionObserver(
      ([entry]) => setRosterVisible(entry.isIntersecting),
      { threshold: 0.01 }
    );
    const closingCtaObserver = new IntersectionObserver(
      ([entry]) => setClosingCtaVisible(entry.isIntersecting),
      { threshold: 0.15 }
    );

    rosterObserver.observe(roster);
    closingCtaObserver.observe(closingCta);

    return () => {
      rosterObserver.disconnect();
      closingCtaObserver.disconnect();
    };
  }, [state.status]);

  const enterFullAdmin = async (): Promise<void> => {
    const capability = getDemoCapability(clubId);
    if (!capability || capability.demoClubId !== clubId) {
      setAdminError("Open this dashboard from the demo you created to explore the full admin.");
      return;
    }

    setAdminLoading(true);
    setAdminError("");
    try {
      setDemoCapability(capability);
      const session = await postDemoAdminSession(clubId, capability.prospectId);
      queryClient.clear();
      authStore.setSession(session.token, session.staff, { demoTempPin: session.tempPin });
      trackDemoTourEvent({ clubId, tour: "public", event: "full_admin_opened" });
      navigate("/dashboard");
    } catch (error) {
      setAdminError(
        axios.isAxiosError(error) && error.response?.status === 429
          ? "Too many attempts. Wait a few minutes and try again."
          : "The full admin is temporarily unavailable. Please try again."
      );
    } finally {
      setAdminLoading(false);
    }
  };

  const filteredMemberships = useMemo(() => {
    if (state.status !== "success") {
      return [];
    }

    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return state.overview.memberships;
    }

    return state.overview.memberships.filter(
      (membership) =>
        membership.accountHolderName.toLowerCase().includes(normalized) ||
        membership.persons.some((person) => fullName(person).toLowerCase().includes(normalized))
    );
  }, [query, state]);

  return (
    <div className="vld vld-dashboard-page">
      <div className="vld-grid-bg" aria-hidden="true" />
      <main className="vld-dashboard-main">
        <SplashBrand />
        <Link className="vld-back-link vld-dashboard-back" to="/demo">
          <ArrowLeft aria-hidden="true" /> Back to demo setup
        </Link>

        {state.status === "loading" ? (
          <section className="vld-overview-state" aria-live="polite">
            <Loader2 className="vld-spin-icon" aria-hidden="true" />
            <h1>Building your dashboard...</h1>
            <p>Bringing your memberships and families into view.</p>
          </section>
        ) : null}

        {state.status === "error" ? (
          <section className="vld-overview-state" aria-live="assertive">
            <AlertCircle aria-hidden="true" />
            <h1>{state.notFound ? "Demo not found." : "We couldn't load this demo."}</h1>
            <p>
              {state.notFound
                ? "This demo link may have expired or does not exist."
                : "Please check your connection and try again."}
            </p>
            <Link className="vld-button vld-button-primary" to="/demo">
              <ArrowLeft aria-hidden="true" /> Create a new demo
            </Link>
          </section>
        ) : null}

        {state.status === "success" ? (
          <m.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
          >
            <header className="vld-dashboard-header">
              <div>
                <span className="vld-eyebrow">Live demo</span>
                <h1>{state.overview.club.name}</h1>
                <p>This is your club, ready for you to explore.</p>
              </div>
              <div className="vld-dashboard-header-actions">
                <PublicDemoTour clubId={clubId} canExploreAdmin={fullAdminAvailable && hasDemoCapability} />
                {fullAdminAvailable && hasDemoCapability ? (
                  <button
                    className="vld-button vld-button-primary"
                    type="button"
                    data-tour="public-admin"
                    onClick={() => void enterFullAdmin()}
                    disabled={adminLoading}
                  >
                    {adminLoading ? <Loader2 className="vld-spin-icon" aria-hidden="true" /> : <LayoutDashboard aria-hidden="true" />}
                    {adminLoading ? "Opening admin..." : "Explore the full admin"}
                  </button>
                ) : null}
              </div>
            </header>

            {adminError ? <p className="vld-dashboard-admin-error" role="alert">{adminError}</p> : null}

            <section className="vld-overview-stats" data-tour="public-summary" aria-label="Club summary">
              <article>
                <House aria-hidden="true" />
                <span>Memberships</span>
                <b>{state.overview.summary.memberships}</b>
              </article>
              <article>
                <UserRound aria-hidden="true" />
                <span>Members</span>
                <b>{state.overview.summary.members}</b>
              </article>
              <article>
                <UsersRound aria-hidden="true" />
                <span>Families</span>
                <b>{state.overview.summary.families}</b>
              </article>
              <article>
                <Ticket aria-hidden="true" />
                <span>Guest passes</span>
                <b>{state.overview.summary.guestPasses}</b>
              </article>
            </section>

            {state.overview.summary.tiers.length > 0 ? (
              <div className="vld-tier-breakdown" data-tour="public-membership-mix" aria-label="Membership tier breakdown">
                <span>Membership mix</span>
                <div>
                  {state.overview.summary.tiers.map((tier) => (
                    <span className="vld-tier-pill" key={tier.tier}>
                      {tier.tier} <b>{tier.count}</b>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <section className="vld-roster-section" ref={rosterRef}>
              <div className="vld-roster-heading" data-tour="public-roster">
                <div>
                  <span className="vld-section-kicker">Member roster</span>
                  <h2>Households at a glance</h2>
                </div>
                <label className="vld-roster-search">
                  <Search aria-hidden="true" />
                  <span className="vld-visually-hidden">Search members</span>
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search by name"
                  />
                </label>
              </div>

              <p className="vld-roster-count">
                Showing {filteredMemberships.length} of {state.overview.memberships.length} memberships
              </p>

              {filteredMemberships.length > 0 ? (
                <div className="vld-roster-grid">
                  {filteredMemberships.map((membership) => (
                    <article className="vld-family-card" key={membership.id}>
                      <header>
                        <div>
                          <h3>{membership.accountHolderName}</h3>
                          <span>{membership.persons.length === 1 ? "1 member" : `${membership.persons.length} members`}</span>
                        </div>
                        <span className="vld-tier-pill">{membership.tier}</span>
                      </header>
                      <div className="vld-family-people">
                        {membership.persons.map((person, index) => (
                          <div className="vld-family-person" key={`${fullName(person)}-${index}`}>
                            <span className="vld-person-avatar" aria-hidden="true">
                              {person.firstName.charAt(0)}{person.lastName.charAt(0)}
                            </span>
                            <div>
                              <b>{fullName(person)}</b>
                              <span>
                                {person.age === null ? "Age not provided" : `Age ${person.age}`}
                                {!person.isPrimary && person.relationship ? ` · ${person.relationship}` : ""}
                              </span>
                            </div>
                            {person.isPrimary ? <span className="vld-primary-badge">Primary</span> : null}
                          </div>
                        ))}
                      </div>
                      <footer>
                        <span>{membership.maxMembers} plan capacity</span>
                        <span>{membership.guestPassesTotal} guest passes</span>
                      </footer>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="vld-roster-empty">
                  <Search aria-hidden="true" />
                  <h3>No members match “{query}”</h3>
                  <button type="button" onClick={() => setQuery("")}>Clear search</button>
                </div>
              )}
            </section>

            <section className="vld-dashboard-cta" data-tour="public-next-step" ref={closingCtaRef}>
              <div>
                <span className="vld-section-kicker">Your next chapter</span>
                <h2>Love what you see? Ready to make it real.</h2>
              </div>
              <div className="vld-dashboard-cta-actions">
                <a
                  className="vld-button vld-button-primary"
                  href="/#pricing"
                  onClick={() => trackDemoTourEvent({ clubId, tour: "public", event: "trial_clicked" })}
                >
                  Start your free trial
                </a>
                <a
                  className="vld-button vld-button-ghost"
                  href={BOOKING_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackDemoTourEvent({ clubId, tour: "public", event: "demo_booking_clicked" })}
                >
                  Schedule your demo <ExternalLink aria-hidden="true" />
                </a>
              </div>
            </section>

            {rosterVisible && !closingCtaVisible && !conversionDockDismissed ? (
              <m.aside
                className="vld-conversion-dock"
                aria-label="Start Splash Manager"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
              >
                <div className="vld-conversion-dock-copy">
                  <span>Ready to use Splash Manager?</span>
                  <small>Bring this experience to your club.</small>
                </div>
                <div className="vld-conversion-dock-actions">
                  <a
                    className="vld-button vld-button-primary"
                    href="/#pricing"
                    onClick={() => trackDemoTourEvent({ clubId, tour: "public", event: "trial_clicked" })}
                  >
                    Start free trial
                  </a>
                  <a
                    className="vld-button vld-button-ghost"
                    href={BOOKING_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackDemoTourEvent({ clubId, tour: "public", event: "demo_booking_clicked" })}
                  >
                    Schedule demo
                  </a>
                </div>
                <button
                  className="vld-conversion-dock-dismiss"
                  type="button"
                  aria-label="Dismiss trial options"
                  onClick={() => setConversionDockDismissed(true)}
                >
                  <X aria-hidden="true" />
                </button>
              </m.aside>
            ) : null}
          </m.div>
        ) : null}
      </main>
    </div>
  );
};
