import { format, isThisYear } from "date-fns";

/** "Jun 12", or "Aug 30, 2026" when it was not this year. */
export const formatDay = (isoDate: string): string => {
  const date = new Date(isoDate);
  return format(date, isThisYear(date) ? "MMM d" : "MMM d, yyyy");
};

/** "Jun 12, 1:42 pm" */
export const formatDayTime = (isoDate: string): string => `${formatDay(isoDate)}, ${format(new Date(isoDate), "h:mm aaa")}`;
