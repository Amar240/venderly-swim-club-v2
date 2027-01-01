import { ArrowRight, ArrowUpRight, CalendarDays, Camera, ChevronDown, CircleHelp, Mail, MapPin, Phone, ShoppingBag, UsersRound, Waves } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, type To } from "react-router-dom";
import { board, clubPageKeys, clubPages, graylynContact, graylynLinks, lessons, poolRules, REGISTRATION_URL, type ClubPage } from "./graylynClubContent";
import "./graylynClubPages.css";

function ClubLink({ href, children }: { href: string; children: ReactNode }) {
  const external = href.startsWith("https://");
  return <a className="graylyn-directory-link" href={href} target={external ? "_blank" : undefined}
    rel={external ? "noopener noreferrer" : undefined}>{children}<ArrowUpRight size={17} aria-hidden="true" /></a>;
}

function ClubSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="graylyn-directory-section"><h2>{title}</h2>{children}</section>;
}

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return <details className="graylyn-directory-details">
    <summary>{title}<ChevronDown size={19} aria-hidden="true" /></summary>
    <div>{children}</div>
  </details>;
}

const directoryIcons = {
  membership: UsersRound, visit: CalendarDays, lessons: Waves, team: Waves, club: CircleHelp, contact: Mail, community: Camera,
} as const;

export function GraylynClubDirectory({ destination }: { destination: (page: ClubPage) => To }) {
  return <section className="graylyn-directory-home" aria-labelledby="graylyn-directory-title">
    <div className="graylyn-directory-intro">
      <p className="my-graylyn-meta">North Wilmington, Delaware</p>
      <h2 id="graylyn-directory-title">More days at the pool.</h2>
      <p>From Memorial Day to Labor Day, Graylyn welcomes families from Brandywine and Garnet Valley for recreational swimming, the high dive, the Snack Shack, and time with the Gators.</p>
    </div>
    <nav className="graylyn-directory-grid" aria-label="Explore the swim club">
      {clubPageKeys.map((page) => {
        const Icon = directoryIcons[page];
        return <Link key={page} to={destination(page)} className="graylyn-directory-card">
          <Icon size={23} aria-hidden="true" />
          <span><strong>{clubPages[page].label}</strong><small>{clubPages[page].description}</small></span>
          <ArrowRight size={19} aria-hidden="true" />
        </Link>;
      })}
    </nav>
  </section>;
}

type Destination = (page: ClubPage | "help") => To;

function ClubRoute({ to, children }: { to: To; children: ReactNode }) {
  return <Link className="graylyn-directory-link" to={to}>{children}<ArrowRight size={17} aria-hidden="true" /></Link>;
}

function Membership({ destination }: { destination: Destination }) {
  return <>
    <ClubSection title="2027 membership">
      <p>2027 registration is open. Check this page for updates or join the club’s waitlist.</p>
      <ClubLink href={REGISTRATION_URL}>Register for 2027</ClubLink>
      <ClubLink href={graylynLinks.waitlist}>Join the waitlist on Google Forms</ClubLink>
    </ClubSection>
    <ClubSection title="Membership FAQs">
      <Disclosure title="Do returning families register again?">
        <p>Yes. New and returning families will use the same registration form. Have each swimmer’s name, age and contact details ready, along with an emergency contact.</p>
      </Disclosure>
      <Disclosure title="Does joining the waitlist reserve a membership?">
        <p>The waitlist gives the club your contact information. You’ll still need to complete registration when it opens.</p>
      </Disclosure>
      <Disclosure title="Where are my passes and receipts?">
        <p>Open your personal My Graylyn link. Choose Gate passes for each member’s QR code. Use the wave menu for My household and Payments &amp; receipts.</p>
        <ClubRoute to={destination("help")}>Get help accessing My Graylyn</ClubRoute>
      </Disclosure>
      <Disclosure title="What are the 2027 rates and payment options?">
        <p>2027 rates are shown on the registration form, before you pay.</p>
      </Disclosure>
      <ClubRoute to={destination("club")}>Guest fees and pool rules</ClubRoute>
      <ClubLink href={`mailto:${graylynContact.general}`}>Email the membership team</ClubLink>
    </ClubSection>
    <Disclosure title="2026 membership reference">
      <p>The 2026 enrollment closed June 30. The previous checkout offered full payment and equal installments through May, with credit card, debit card, or ACH. The club listed separate paths for returning members with a paid bond, returning members still paying their bond, and new trial members.</p>
      <p>The 2026 guidelines listed one address per household and free registration for children who were under two on May 1. Check with the club for this season’s terms.</p>
    </Disclosure>
  </>;
}

function Hours({ destination }: { destination: Destination }) {
  return <>
    <ClubSection title="Plan your visit">
      <p>The published hours shown below are from 2026. Use the club calendar for event announcements and contact the club for confirmed 2027 hours.</p>
      <ClubLink href={graylynLinks.calendar}>Open the club calendar on Google Calendar</ClubLink>
      <ClubRoute to={destination("contact")}>Ask about hours or a private party</ClubRoute>
    </ClubSection>
    <ClubSection title="Float Night and member events">
      <p>The club advertises Float Night on Fridays during the season. Check the calendar for dates and other member events.</p>
    </ClubSection>
    <Disclosure title="2026 hours and meet closures">
      <div className="graylyn-directory-hours">
        <table>
          <thead><tr><th scope="col">Dates</th><th scope="col">Friday–Saturday</th><th scope="col">Sunday–Thursday</th></tr></thead>
          <tbody>
            <tr><th scope="row">July 1–20</th><td>Noon–9 p.m.</td><td>Noon–8 p.m.</td></tr>
            <tr><th scope="row">July 21–season end</th><td>11 a.m.–9 p.m.</td><td>11 a.m.–8 p.m.</td></tr>
          </tbody>
        </table>
      </div>
      <p>Graylyn closed at 4 p.m. on home meet days. For the 2026 meets, the visiting pools were Fair Blue on June 25 and Crestview on July 2. The July 9 Tatnall meet had no reciprocal pool access.</p>
      <ul><li>Fair Blue · 2005 Fairblue Lane, Wilmington, DE 19810</li><li>Crestview · 1000 Faun Road, Wilmington, DE 19803</li></ul>
    </Disclosure>
  </>;
}

function Lessons() {
  return <>
    <ClubSection title="Find a lesson">
      <p>Call the swim instructor coordinator to choose a level and find an instructor.</p>
      <a className="graylyn-directory-link" href={`tel:+1${graylynContact.lessonsPhone.replace(/-/g, "")}`}><Phone size={17} aria-hidden="true" /> {graylynContact.lessonsPhone}</a>
      <ul className="graylyn-directory-lessons">
        {lessons.map(([name, level, description]) => <li key={name}><small>{level}</small><h3>{name}</h3><p>{description}</p></li>)}
      </ul>
    </ClubSection>
    <ClubSection title="Adult Masters swimming">
      <p>Early-morning coached workouts for competitive adults 18 and older who have aged out of the North Brandywine Swim League. Practices focus on technique and fitness. Contact the coordinator for the next session’s schedule.</p>
    </ClubSection>
  </>;
}

function SwimTeam() {
  return <>
    <ClubSection title="Swim with the Gators">
      <p>The Gators compete in the North Brandywine Swim League and welcome swimmers with at least beginner-level skills. Ask the team about the 2027 season.</p>
      <ClubLink href={`mailto:${graylynContact.swimTeam}`}>Email the swim team</ClubLink>
      <p>Swimmingly club code <strong>{graylynLinks.teamSignup.split("/").pop()}</strong></p>
      <ClubLink href={graylynLinks.teamSignup}>Swimmingly team registration</ClubLink>
      <ClubLink href={graylynLinks.teamNewParents}>Swimmingly help for new parents</ClubLink>
      <ClubLink href={graylynLinks.teamReturningParents}>Swimmingly help for returning parents</ClubLink>
    </ClubSection>
    <Disclosure title="2026 team handbook, practice, and contacts">
      <ClubLink href={graylynLinks.handbook}>2026 Gator family handbook</ClubLink>
      <p>Weekday practice ran June 8–July 17. Swimmers 10 and under practiced 8:30–9:30 a.m. Ages 11 and up practiced 9:30–11 a.m. Afternoon stroke clinics began June 9, from 4–5 p.m.</p>
      <p>2026 coaches were Julian Iacono, Shirley Lawrenson, and Kyle Reasons. Parent representatives were Liza Nelson and Lisa Rohrbach.</p>
      <p>Latex team caps were $5 while supplies lasted. The Swim Shop carried team suits. Families helped at meets and contributed food to the Gator Bites Café. Check with the team for current volunteer sign-ups and gear.</p>
    </Disclosure>
  </>;
}

function About({ destination }: { destination: Destination }) {
  return <>
    <ClubSection title="A neighborhood summer club">
      <p>Graylyn Crest is a private swim club in North Wilmington serving families in the Brandywine and Garnet Valley school districts. Members come for recreational swimming, lessons, swim team, the diving boards, and the Snack Shack.</p>
    </ClubSection>
    <ClubSection title="Guests and pool rules">
      <p>The club lists daily guest rates of $10 per adult and $5 for children age 18 and under. Guests check in and pay at the entrance with their host member.</p>
      {poolRules.map(([title, rules]) => <Disclosure key={title} title={title}><ul>{rules.map((rule) => <li key={rule}>{rule}</li>)}</ul></Disclosure>)}
      <p>The club says swimmers assume the risks of swimming and that it accepts no responsibility for accidents, injuries, or lost belongings. Review the rules above before your visit.</p>
      <ClubLink href={graylynLinks.bylaws}>Read the club bylaws</ClubLink>
      <ClubRoute to={destination("membership")}>Membership FAQs</ClubRoute>
    </ClubSection>
    <Disclosure title="Board and committees listed by the club">
      <dl className="graylyn-directory-board">
        {board.map(([role, name]) => <div key={role}><dt>{role}</dt><dd>{name}</dd></div>)}
      </dl>
    </Disclosure>
  </>;
}

const clubDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

function PartyRequest() {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const prepare = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? "").trim();
    const minutes = (name: string) => {
      const [h, m] = value(name).split(":").map(Number);
      return h * 60 + m;
    };
    const duration = minutes("end") - minutes("start");
    if (!value("host") || !value("phone")) return setError("Enter your name and phone number.");
    if (duration <= 0 || duration > 240) return setError("Choose an end time after the start, up to four hours later.");
    setDraft([
      "Hello Graylyn Crest,",
      "", "Could you confirm availability, fees and the current party policies for this request?",
      "", `Host: ${value("host")}`, `Phone: ${value("phone")}`,
      `Date: ${value("date")}`, `Time: ${value("start")} to ${value("end")} ET`,
      `Party: ${value("kind")}`, `Non-member guests: ${value("guests")}`, `Tables: ${value("tables")}`,
      value("notes"),
    ].join("\r\n").trim());
  };

  return <Disclosure title="Prepare a party request">
    <p>Use Wilmington time. You’ll review the request here, then send it from your email app. The club must confirm your reservation.</p>
    <form className="graylyn-party-form" onSubmit={prepare} onInput={() => { setError(""); setDraft(""); }}>
      <label>Your name<input name="host" autoComplete="name" required maxLength={80} /></label>
      <label>Phone<input name="phone" type="tel" autoComplete="tel" required maxLength={24} /></label>
      <label>Party date<input name="date" type="date" min={clubDate.format(new Date())} required /></label>
      <label>Party type<select name="kind">
        <option>Child birthday</option><option>Adult birthday</option><option>Team or group</option>
        <option>Graduation</option><option>Other</option>
      </select></label>
      <label>Start time<input type="time" name="start" required /></label>
      <label>End time<input type="time" name="end" required /></label>
      <label>Non-member guests<input name="guests" type="number" min="0" max="30" required /></label>
      <label>Tables<select name="tables"><option>0</option><option>1</option><option>2</option></select></label>
      <label className="graylyn-party-wide">Notes (optional)<textarea name="notes" rows={2} maxLength={300} /></label>
      {error && <p className="graylyn-party-wide" role="alert">{error}</p>}
      <button className="graylyn-primary graylyn-party-wide" type="submit">Review request <ArrowRight size={17} aria-hidden="true" /></button>
    </form>
    {draft && <div className="graylyn-party-draft" role="status">
      <strong>Draft ready to send</strong>
      <p>Open your email app or copy the message below and send it to {graylynContact.social}.</p>
      <p className="graylyn-party-message">{draft}</p>
      <ClubLink href={`mailto:${graylynContact.social}?subject=Pool%20party%20request&body=${encodeURIComponent(draft)}`}>Open email app</ClubLink>
    </div>}
  </Disclosure>;
}

function Contact() {
  return <>
    <ClubSection title="Reach the club">
      <ClubLink href={`mailto:${graylynContact.general}`}>Membership and general questions</ClubLink>
      <ClubLink href={`mailto:${graylynContact.social}`}>Social events and parties</ClubLink>
      <ClubLink href={`mailto:${graylynContact.fundraising}`}>Fundraising</ClubLink>
      <ClubLink href={`mailto:${graylynContact.swimTeam}`}>Swim team</ClubLink>
      <div className="graylyn-directory-address">
        <MapPin aria-hidden="true" size={22} />
        <div><p><strong>Pool</strong><br />{graylynContact.street}</p><p><strong>Mail</strong><br />{graylynContact.mailing}</p></div>
      </div>
    </ClubSection>
    <ClubSection title="Plan a pool party">
      <p>Include setup and cleanup in your requested time. The club lists a four-hour limit and a maximum of 30 non-member guests. Party guests have a separate rate of $10 each. Confirm the rules and payment schedule with the club before booking.</p>
      <ClubLink href={`mailto:${graylynContact.social}?subject=Current%20pool%20party%20policies`}>Request current party policies</ClubLink>
      <PartyRequest />
    </ClubSection>
  </>;
}

function Community() {
  return <>
    <ClubSection title="Gator gear">
      <p>Shop the team store for apparel and swim gear. For team caps and suits, check with the Gators.</p>
      <ClubLink href={graylynLinks.gear}><ShoppingBag size={17} aria-hidden="true" /> Open the SquadLocker store</ClubLink>
    </ClubSection>
    <ClubSection title="Around the pool">
      <p>Find club photos on Facebook and follow Graylyn Crest on Instagram for seasonal updates.</p>
      <ClubLink href={graylynLinks.photos}>Browse club photos on Facebook</ClubLink>
      <ClubLink href={graylynLinks.instagram}>Visit Graylyn Crest on Instagram</ClubLink>
    </ClubSection>
  </>;
}

export function GraylynClubPage({ page, destination }: { page: ClubPage; destination: Destination }) {
  const content = {
    membership: <Membership destination={destination} />, visit: <Hours destination={destination} />, lessons: <Lessons />, team: <SwimTeam />,
    club: <About destination={destination} />, contact: <Contact />, community: <Community />,
  };
  return <div className="graylyn-directory-page">{content[page]}</div>;
}
