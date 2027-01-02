import axios from "axios";
import { ArrowRight, ArrowUpRight, CalendarDays, Camera, CircleHelp, CreditCard, LifeBuoy, Mail, QrCode, Ticket, UsersRound, Waves } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../components/ui/dialog";
import { GraylynArrival } from "./GraylynArrival";
import { GraylynClubGuide } from "./GraylynClubGuide";
import { GraylynClubDirectory, GraylynClubPage } from "./GraylynClubPages";
import { clubPageKeys, clubPages, graylynContact, type ClubPage } from "./graylynClubContent";
import "./graylyn.css";
import { GraylynHouseholdEditor, type Address, type RosterMember } from "./GraylynHousehold";
import "./myGraylyn.css";
import "./myGraylynInterior.css";
import { isLinkRefused, MEMBER_API, memberErrorMessage, withToken } from "../lib/memberApi";
import { describeKind } from "../lib/memberKinds";
import { isScheduledPaymentPaid } from "../lib/scheduledPayments";

type Household = {
  householdEmail: string;
  address?: Address;
  roster?: RosterMember[];
  members: { firstName: string; lastName: string; kind: string; age: number | null; phone?: string; email?: string; address?: Address }[];
  payment: { checkoutId: string; amountCents: number; totalCents: number };
  paymentMode: "live" | "highlevel_test";
  schedule: { date: string; amountCents: number }[];
  registrationReceipt: { subject: string; body: string };
  memberPasses: MemberPass[];
  guestPasses: GuestPass[];
  guestPrices: Record<GuestType, number>;
  guestPurchaseEnabled: boolean;
};
type Pass = { id: string; name: string; code: string };
type MemberPass = Pass & { kind: string };
type GuestType = "child" | "adult";
type GuestPass = Omit<Pass, "code"> & { code?: string; amountCents: number; ticketType: GuestType; paid: boolean; used: boolean };

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => currency.format(cents / 100);
const dates = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

const portalPath = "/my-graylyn";
const pages = {
  home: { label: "Club home", description: "Local forecast and club information" },
  passes: { label: "Membership passes", description: "QR codes for everyone in your household" },
  guests: { label: "Guest passes", description: "Buy, share, or check a guest pass" },
  household: { label: "My household", description: "Members and registration details" },
  payments: { label: "Payments & receipts", description: "Balance, due dates, and your receipt" },
  help: { label: "Help & recovery", description: "Membership access and club support" },
  ...clubPages,
} as const;
type Page = keyof typeof pages;
const pageIcons = { home: Waves, passes: QrCode, guests: Ticket, household: UsersRound, payments: CreditCard, help: LifeBuoy,
  membership: UsersRound, visit: CalendarDays, lessons: Waves, team: Waves, club: CircleHelp, contact: Mail, community: Camera };
const pageKeys = Object.keys(pages) as Page[];
const pathFor = (page: Page) => page === "home" ? portalPath : `${portalPath}/${page}`;
const isClubPage = (page: Page): page is ClubPage => clubPageKeys.some((item) => item === page);

export function MyGraylyn() {
  const { hash, pathname } = useLocation();
  const token = hash.slice(1);
  const requestedPage = pageKeys.find((page) => pathFor(page) === pathname.replace(/\/$/, "")) ?? "home";

  return <GraylynHousehold key={token} token={token} requestedPage={requestedPage} />;
}

function GraylynHousehold({ token, requestedPage }: { token: string; requestedPage: Page }) {
  const [household, setHousehold] = useState<Household>();
  const [linkRefused, setLinkRefused] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [revision, setRevision] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousPage = useRef<Page>();
  const { hash } = useLocation();
  const recovery = !token || linkRefused;
  const publicPage = requestedPage === "home" || isClubPage(requestedPage);
  const page = recovery && !publicPage ? "help" : requestedPage;
  const PageIcon = pageIcons[page];
  const refresh = () => setRevision((value) => value + 1);
  const destination = (next: Page) => ({
    pathname: pathFor(next),
    hash: recovery ? "" : hash,
  });

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void axios.get<Household>(MEMBER_API, { headers: withToken(token), signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setLoadError("");
      setHousehold(data);
    }, (error: unknown) => {
      if (controller.signal.aborted) return;
      if (isLinkRefused(error)) {
        setHousehold(undefined);
        setLinkRefused(true);
        return;
      }
      setLoadError(memberErrorMessage(error, "Your membership details couldn’t load. Check your connection, then try again."));
    });
    return () => controller.abort();
  }, [token, revision]);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = page === "home" ? "My Graylyn | Graylyn Crest Swim Club" : `${pages[page].label} | My Graylyn`;
    return () => { document.title = previousTitle; };
  }, [page]);

  useEffect(() => {
    if (previousPage.current && previousPage.current !== page) {
      window.scrollTo({ top: 0, behavior: "instant" });
      const frame = requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
      previousPage.current = page;
      return () => cancelAnimationFrame(frame);
    }
    previousPage.current = page;
  }, [page]);

  return (
    <div className="graylyn my-graylyn" data-home={page === "home"}>
      <header className="my-graylyn-top">
        <div className="my-graylyn-brand">
          <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogTrigger asChild>
              <button type="button" className="my-graylyn-menu-button" aria-label="Open member menu">
                <Waves size={29} strokeWidth={1.7} aria-hidden="true" />
              </button>
            </DialogTrigger>
            <DialogContent className="my-graylyn-menu">
              <DialogTitle>Explore My Graylyn</DialogTitle>
              <DialogDescription className="sr-only">Browse Graylyn Crest club information or open your membership.</DialogDescription>
              <nav aria-label="Graylyn site menu" className="graylyn-menu-groups">
                {[
                  { label: "Club information", items: ["home", ...clubPageKeys] as Page[] },
                  { label: "Membership account", items: (recovery ? ["help"] : ["passes", "guests", "household", "payments", "help"]) as Page[] },
                ].map(({ label, items }) => <div key={label}>
                  <p className="my-graylyn-meta">{label}</p>
                  {items.map((next) => <Link key={next} to={destination(next)}
                    aria-current={page === next ? "page" : undefined} onClick={() => setMenuOpen(false)}>
                    <span><strong>{pages[next].label}</strong><small>{pages[next].description}</small></span>
                    <ArrowUpRight size={20} aria-hidden="true" />
                  </Link>)}
                </div>)}
              </nav>
            </DialogContent>
          </Dialog>
          <Link className="my-graylyn-menu-label" to={destination("home")} aria-label="Graylyn Crest Swim Club home">
            Graylyn Crest <span>Swim Club</span>
          </Link>
        </div>
        {!recovery && <Link className="my-graylyn-gate-link" to={destination("passes")}>
          <QrCode size={16} aria-hidden="true" /> <span>Gate passes</span>
        </Link>}
        {recovery && <Link className="my-graylyn-gate-link" to={destination("help")}>Member access</Link>}
      </header>

      <main key={page} className="my-graylyn-main">
        {page === "home" ? <>
          <GraylynArrival heading={heading} passes={recovery ? undefined : destination("passes")} />
          <GraylynClubGuide guestPasses={recovery ? undefined : destination("guests")} clubRules={destination("club")}>
            <GraylynClubDirectory destination={destination} />
          </GraylynClubGuide>
        </> : <div className="my-graylyn-interior" data-page={page}>
          <header className="my-graylyn-page-banner">
            <div className="my-graylyn-page-art" aria-hidden="true"><PageIcon strokeWidth={1.2} /></div>
            <p className="my-graylyn-meta">My Graylyn</p>
            <h1 ref={heading} tabIndex={-1}>{pages[page].label}</h1>
            {page !== "help" && <p>{pages[page].description}</p>}
          </header>
          {loadError && page !== "help" && !isClubPage(page) && <p className="graylyn-error" role="alert">
            {loadError} <button type="button" className="underline" onClick={refresh}>Try again</button>
          </p>}
          {isClubPage(page) ? <GraylynClubPage page={page} destination={destination} />
            : page === "help" ? <Help email={household?.householdEmail} reference={household?.payment.checkoutId} />
            : !household ? !loadError && <p role="status">Opening your membership…</p>
            : <>
              {page === "passes" && <MembershipPasses passes={household.memberPasses} />}
              {page === "guests" && <GuestPasses household={household} token={token} refresh={refresh} />}
              {page === "household" && <GraylynHouseholdEditor roster={household.roster} address={household.address} email={household.householdEmail} registeredMembers={household.members} token={token} refresh={refresh} />}
              {page === "payments" && <Payments household={household} />}
            </>}
        </div>}
      </main>
      <footer className="my-graylyn-footer">
        <span>Graylyn Crest Swim Club</span>
        {!recovery && <Link to={destination("help")}>Help &amp; account recovery <ArrowUpRight size={15} aria-hidden="true" /></Link>}
      </footer>
    </div>
  );
}

function PassButton({ pass, guest = false }: { pass: Pass; guest?: boolean }) {
  const [image, setImage] = useState("");
  const [failed, setFailed] = useState(false);
  return (
    <Dialog onOpenChange={(open) => {
      if (!open || image) return;
      setFailed(false);
      void import("qrcode").then(({ toDataURL }) =>
        toDataURL(pass.code, { width: 340, margin: 4, errorCorrectionLevel: "M" })
      ).then(setImage, () => setFailed(true));
    }}>
      <DialogTrigger asChild>
        <button type="button" className="graylyn-qr-button" aria-label={`Show QR code for ${pass.name}`}><QrCode size={17} /> QR code</button>
      </DialogTrigger>
      <DialogContent className="graylyn-pass-dialog">
        <DialogTitle>{pass.name}</DialogTitle>
        <DialogDescription>{guest ? "One guest entry. Show this code to gate staff." : "Show this code to gate staff when you arrive."}</DialogDescription>
        {image ? <img src={image} width={340} height={340} alt={`Gate QR code for ${pass.name}`} />
          : <p role="status">{failed ? "The code could not load. Close and try again." : "Preparing your code…"}</p>}
        {guest && image && <a className="graylyn-link" download="graylyn-guest-pass.png" href={image}>Save the guest QR code to share</a>}
      </DialogContent>
    </Dialog>
  );
}

function MembershipPasses({ passes }: { passes: MemberPass[] }) {
  return <section className="my-graylyn-passes" aria-label="Household QR codes">
    {passes.length === 0 ? <p>Passes appear when your membership is active.</p> :
      <ul>{passes.map((pass) => <li key={pass.id}><Waves className="my-graylyn-pass-mark" aria-hidden="true" size={27} /><div><span>{describeKind(pass.kind)}</span><strong>{pass.name}</strong></div><PassButton pass={pass} /></li>)}</ul>}
  </section>;
}

function GuestPasses({ household, token, refresh }: { household: Household; token: string; refresh: () => void }) {
  const [ticketType, setTicketType] = useState<GuestType>("adult");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const attempt = useRef<{ id: string; name: string; ticketType: GuestType }>();
  const purchase = async (input: { id: string; name: string; ticketType: GuestType }) => {
    setBusy(true);
    setMessage("");
    try {
      const { data } = await axios.post<{ checkoutUrl?: string; paid?: boolean; expired?: boolean }>(
        `${MEMBER_API}/guest-pass`, { id: input.id, name: input.name, ticketType: input.ticketType },
        { headers: withToken(token) }
      );
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
        return;
      }
      if (data.expired) {
        attempt.current = undefined;
        setMessage("That checkout expired. Start a new guest pass purchase.");
      } else {
        attempt.current = undefined;
        setName("");
        setMessage("Guest pass updated.");
      }
      refresh();
    } catch (error) {
      if (isLinkRefused(error)) refresh();
      setMessage(memberErrorMessage(error, "The guest checkout could not be updated. Try again."));
    } finally { setBusy(false); }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const guestName = name.trim();
    if (busy) return;
    if (!guestName) { setMessage("Enter your guest’s name."); return; }
    if (attempt.current?.name !== guestName || attempt.current.ticketType !== ticketType) {
      attempt.current = { id: crypto.randomUUID(), name: guestName, ticketType };
    }
    void purchase(attempt.current);
  };
  return <section className="graylyn-section graylyn-guest-store" aria-label="Guest pass checkout">
    <p>Check in with your guest and stay with them during their visit.</p>
    {household.guestPurchaseEnabled ? <form onSubmit={submit}>
      <label>Guest name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} disabled={busy} /></label>
      <label>Ticket<select value={ticketType} onChange={(event) => setTicketType(event.target.value === "child" ? "child" : "adult")} disabled={busy}>
        <option value="adult">Adult (19+) · {money(household.guestPrices.adult)}</option>
        <option value="child">Child (18 and under) · {money(household.guestPrices.child)}</option>
      </select></label>
      <button type="submit" className="graylyn-primary" disabled={busy}>Buy guest pass <ArrowRight size={17} /></button>
    </form> : <p>Guest passes will be available before the pool opens.</p>}
    {message && <p role="status">{message}</p>}
    {household.guestPasses.length > 0 && <ul className="graylyn-portal-roster">
      {household.guestPasses.map((pass) => <li key={pass.id}>
        <strong>{pass.name}</strong>
        <p>{money(pass.amountCents)} · {pass.used ? "Used at the gate" : pass.paid ? "Ready for one visit" : "Payment pending"}</p>
        {pass.paid && !pass.used && pass.code && <PassButton pass={{ ...pass, code: pass.code }} guest />}
        {!pass.paid && household.guestPurchaseEnabled && <button className="graylyn-link" type="button" disabled={busy}
          onClick={() => void purchase(pass)}>Resume payment</button>}
      </li>)}
    </ul>}
  </section>;
}

function Help({ email, reference }: { email?: string; reference?: string }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return <section className="graylyn-section graylyn-portal-help" aria-label="Request a membership link">
    <p>Enter the email you used to register to request a fresh My Graylyn link.</p>
    <form onSubmit={async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setBusy(true);
      setMessage("");
      try {
        await axios.post(`${MEMBER_API}/recover`, { email: form.get("email") });
        setMessage("If email delivery is enabled for that registration, check your inbox for a new link.");
      } catch (error) { setMessage(memberErrorMessage(error, "The request could not be sent. Try again.")); }
      finally { setBusy(false); }
    }}>
      <label>Registration email<input name="email" type="email" autoComplete="email" defaultValue={email} required maxLength={254} /></label>
      <button className="graylyn-primary" type="submit" disabled={busy}>Request a new link <ArrowRight size={17} /></button>
    </form>
    {message && <p role="status">{message}</p>}
    <a className="graylyn-link" href={`mailto:${graylynContact.general}`}>Email the club office</a>
    {reference && <p>For payment or roster help, share your registration reference with the club office. <strong>{reference}</strong></p>}
  </section>;
}

function Payments({ household }: { household: Household }) {
  const { payment, schedule, registrationReceipt } = household;
  const balance = payment.totalCents - payment.amountCents;
  return (
      <section className="graylyn-section" aria-label="Season balance and receipts">
        {household.paymentMode === "highlevel_test" && <p>Test mode. No real money was charged.</p>}
        <div className="graylyn-ticket">
          <dl>
            <dt>Season total</dt><dd>{money(payment.totalCents)}</dd>
            <dt>Paid</dt><dd>{money(payment.amountCents)}</dd>
            <dt>Remaining</dt><dd><strong>{balance ? money(balance) : "Paid in full"}</strong></dd>
          </dl>
          {schedule.length > 1 && <ul aria-label="Installment schedule">{schedule.map(({ date, amountCents }, index) => {
            const paid = isScheduledPaymentPaid(index, payment.amountCents);
            return <li key={date}><span>{dates.format(new Date(date))}</span><strong>{money(amountCents)} · {paid ? "Paid" : "Scheduled"}</strong></li>;
          })}</ul>}
        </div>
        <details className="graylyn-preview">
          <summary>View registration receipt</summary>
          <strong>{registrationReceipt.subject}</strong><p>{registrationReceipt.body}</p>
        </details>
      </section>
  );
}
