const UNREADABLE = "unreadable_registration: ";

/** Says in plain words why a registration did not become a membership, and what to do next. */
export const describeRegistrationFailure = (reason: string | null): string => {
  if (!reason) return "";
  if (reason.startsWith(UNREADABLE)) {
    return `The field "${reason.slice(UNREADABLE.length)}" is missing or cannot be read. View the registration to see what arrived.`;
  }
  switch (reason) {
    case "pricing_not_set":
      return "The club has not finished its pricing. Ask a club admin to save it, then process this again.";
    case "contact_already_in_club":
      return "This contact already belongs to a member of the club, such as last season's. Renewals cannot be processed yet.";
    case "processing_error":
      return "Something went wrong on our side. Process this again.";
    default:
      return reason;
  }
};
