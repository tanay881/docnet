export const associationDays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export type AssociationDay = (typeof associationDays)[number];
export type ConsultationMode = "in_clinic" | "online";

export type AssociationProposal = {
  consultationFeePaise: number;
  availableDays: string[];
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
  consultationMode: ConsultationMode;
  message: string | null;
};

export function validateAssociationProposal(
  proposal: AssociationProposal,
): string | null {
  const start = parseTime(proposal.startTime);
  const end = parseTime(proposal.endTime);
  if (start === null || end === null || start >= end) {
    return "End time must be later than start time.";
  }
  if (
    proposal.availableDays.length === 0 ||
    proposal.availableDays.some(
      (day) => !associationDays.some((allowedDay) => allowedDay === day),
    )
  ) {
    return "Choose at least one valid day of availability.";
  }
  if (proposal.slotDurationMinutes > end - start) {
    return "Slot duration cannot exceed the available time window.";
  }
  if (
    !Number.isSafeInteger(proposal.consultationFeePaise) ||
    proposal.consultationFeePaise < 0 ||
    proposal.consultationFeePaise > 500_000_000
  ) {
    return "Enter a valid consultation fee.";
  }
  return null;
}

export function formatAssociationTimings(
  proposal: Pick<AssociationProposal, "availableDays" | "startTime" | "endTime">,
): string {
  return `${proposal.availableDays.join(", ")} · ${proposal.startTime}–${proposal.endTime}`;
}

function parseTime(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}
