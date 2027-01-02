import axios from "axios";
import { Anchor, Fish, MapPin, Pencil, Sailboat, Shell, Waves } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog";
import { isLinkRefused, MEMBER_API, memberErrorMessage, withToken } from "../lib/memberApi";
import { describeKind, isChild } from "../lib/memberKinds";

export type Address = { street: string; city: string; state: string; postalCode: string; country: string };
export type RosterMember = {
  id: string; firstName: string; lastName: string; isPrimary: boolean;
  kind: string; age: number | null; phone: string | null; email: string | null;
};

const addressLine = ({ street, city, state, postalCode, country }: Address) =>
  `${street}, ${city}, ${state} ${postalCode}, ${country}`;
const addressFields = [
  { field: "street", label: "Street address", complete: "street-address", max: 160 },
  { field: "city", label: "City", complete: "address-level2", max: 80 },
  { field: "state", label: "State", complete: "address-level1", max: 80 },
  { field: "postalCode", label: "ZIP code", complete: "postal-code", max: 20 },
  { field: "country", label: "Country", complete: "country-name", max: 80 },
] as const;

export function GraylynHouseholdEditor({ address, roster, email, registeredMembers, token, refresh }: {
  address?: Address;
  roster?: RosterMember[];
  email: string;
  registeredMembers: { firstName: string; lastName: string; kind: string; age: number | null; phone?: string; email?: string; address?: Address }[];
  token: string;
  refresh: () => void;
}) {
  const [editing, setEditing] = useState<RosterMember | "address">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [lastTrigger, setLastTrigger] = useState<HTMLButtonElement>();
  const open = (value: RosterMember | "address", trigger: HTMLButtonElement) => {
    setError("");
    setStatus("");
    setLastTrigger(trigger);
    setEditing(value);
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || busy) return;
    const fields = new FormData(event.currentTarget);
    const field = (key: string) => String(fields.get(key) ?? "").trim();
    const addressEdit = editing === "address";
    const endpoint = addressEdit ? "address" : `members/${editing.id}`;
    const changes = addressEdit ? Object.fromEntries(addressFields.map(({ field: key }) => [key, field(key)]))
      : { firstName: field("firstName"), lastName: field("lastName"), phone: field("phone") || undefined };
    if (!addressEdit && field("phone") && !/^(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}$/.test(field("phone"))) {
      setError("Enter a 10-digit phone number or leave it blank.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await axios.patch(`${MEMBER_API}/household/${endpoint}`, changes, { headers: withToken(token) });
      refresh();
      setEditing(undefined);
      setStatus(addressEdit ? "Mailing address updated." : "Member details updated.");
    } catch (error) {
      // Reading the household again shows the recovery screen.
      if (isLinkRefused(error)) refresh();
      setError(memberErrorMessage(error, "Couldn’t save those changes. Check the details and try again."));
    } finally {
      setBusy(false);
    }
  };
  const people = roster ?? registeredMembers.map((member, index) => ({
    ...member, id: `registered-${index}`, isPrimary: index === 0,
  }));
  const separateAddresses = registeredMembers.filter(({ address: individual }) => individual);

  return <section className="my-graylyn-household" aria-label="Household roster">
    <div className="my-graylyn-mailing">
      <MapPin size={22} aria-hidden="true" />
      <div><h2>Household contact</h2><p>{email}</p><p>{address ? addressLine(address) : "No mailing address on file"}</p></div>
      {roster && <button type="button" className="my-graylyn-edit" onClick={(event) => open("address", event.currentTarget)}><Pencil size={16} aria-hidden="true" /> Edit address</button>}
    </div>
    <p role="status">{status || (!roster ? "Contact the club office to update this roster." : "")}</p>
    <ul className="my-graylyn-family-cards">
      {people.map((member, index) => {
        const child = isChild(member);
        const Illustration = child ? [Fish, Shell, Sailboat][index % 3] : member.isPrimary ? Anchor : Waves;
        return <li key={member.id} data-child={child}>
          <div className="my-graylyn-family-art" aria-hidden="true"><Illustration size={46} strokeWidth={1.35} /></div>
          <div>
            <h3>{member.firstName} {member.lastName}</h3>
            <p>{member.isPrimary ? "Primary member" : describeKind(member.kind)}</p>
            {member.age !== null && <p>Age {member.age}</p>}
            {member.phone && <p>{member.phone}</p>}
            {!member.isPrimary && member.email && <p>{member.email}</p>}
          </div>
          {roster && <button type="button" className="my-graylyn-edit" aria-label={`Edit ${member.firstName} ${member.lastName}`}
            onClick={(event) => open({ ...member, phone: member.phone ?? null, email: member.email ?? null }, event.currentTarget)}>
            <Pencil size={16} aria-hidden="true" /> Edit
          </button>}
        </li>;
      })}
    </ul>
    {separateAddresses.length > 0 && <details className="graylyn-preview">
      <summary>Additional addresses from registration</summary>
      {separateAddresses.map((member, index) => <p key={index}>{member.firstName} {member.lastName} · {addressLine(member.address!)}</p>)}
    </details>}
    <Dialog open={Boolean(editing)} onOpenChange={(next) => { if (!next && !busy) setEditing(undefined); }}>
      {editing && <DialogContent className="my-graylyn-editor" onCloseAutoFocus={(event) => {
        event.preventDefault();
        lastTrigger?.focus();
      }}>
        <DialogTitle>{editing === "address" ? "Edit mailing address" : `Edit ${editing.firstName} ${editing.lastName}`}</DialogTitle>
        <DialogDescription>{editing === "address" ? "Update the main address on your household membership." : "Update the name shown on the gate pass and the member’s phone number."}</DialogDescription>
        <form className="my-graylyn-editor-form" onSubmit={save}>
          {editing === "address" ? addressFields.map(({ field, label, complete, max }) =>
            <label key={field}>{label}<input name={field} autoComplete={complete} required maxLength={max} defaultValue={address?.[field]} /></label>)
            : <>
              <label>First name<input name="firstName" required maxLength={80} defaultValue={editing.firstName} /></label>
              <label>Last name<input name="lastName" required maxLength={80} defaultValue={editing.lastName} /></label>
              <label>Phone (optional)<input name="phone" type="tel" maxLength={24} defaultValue={editing.phone ?? ""} /></label>
            </>}
          {error && <p role="alert">{error}</p>}
          <button className="graylyn-primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        </form>
      </DialogContent>}
    </Dialog>
  </section>;
}
