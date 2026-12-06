export const bookingHorizonDays = 60;
export const bookingTimezone = "Asia/Kolkata";

export type AppointmentSchedule = {
  availableDays: string[];
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
};

export type AppointmentSlot = {
  time: string;
  startsAt: string;
  endsAt: string;
};

function timeToMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}
export function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function getDateKeyInIndia(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: bookingTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = new Map(parts.map(({ type, value }) => [type, value]));
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

export function dateKeyWithinBookingHorizon(
  dateKey: string,
  now = new Date(),
): boolean {
  if (!isValidDateKey(dateKey)) return false;
  const today = getDateKeyInIndia(now);
  const lastDate = new Date(`${today}T12:00:00.000Z`);
  lastDate.setUTCDate(lastDate.getUTCDate() + bookingHorizonDays);
  return dateKey >= today && dateKey <= lastDate.toISOString().slice(0, 10);
}

function getWeekday(dateKey: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
  }).format(new Date(`${dateKey}T12:00:00.000Z`));
}

function indiaDateTime(dateKey: string, minutes: number): Date {
  const hours = String(Math.floor(minutes / 60)).padStart(2, "0");
  const remainingMinutes = String(minutes % 60).padStart(2, "0");
  return new Date(`${dateKey}T${hours}:${remainingMinutes}:00+05:30`);
}

export function generateAppointmentSlots(
  schedule: AppointmentSchedule,
  dateKey: string,
  now = new Date(),
): AppointmentSlot[] {
  if (!isValidDateKey(dateKey)) {
    throw new Error("Appointment date must use YYYY-MM-DD.");
  }
  if (!dateKeyWithinBookingHorizon(dateKey, now)) return [];
  if (!schedule.availableDays.includes(getWeekday(dateKey))) return [];

  const start = timeToMinutes(schedule.startTime);
  const end = timeToMinutes(schedule.endTime);
  if (
    start === null ||
    end === null ||
    start >= end ||
    !Number.isInteger(schedule.slotDurationMinutes) ||
    schedule.slotDurationMinutes < 5 ||
    schedule.slotDurationMinutes > 240
  ) {
    throw new Error("The approved doctor schedule is invalid.");
  }

  const slots: AppointmentSlot[] = [];
  for (
    let startMinute = start;
    startMinute + schedule.slotDurationMinutes <= end;
    startMinute += schedule.slotDurationMinutes
  ) {
    const startsAt = indiaDateTime(dateKey, startMinute);
    const endsAt = indiaDateTime(
      dateKey,
      startMinute + schedule.slotDurationMinutes,
    );
    if (startsAt > now) {
      slots.push({
        time: `${String(Math.floor(startMinute / 60)).padStart(2, "0")}:${String(startMinute % 60).padStart(2, "0")}`,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
      });
    }
  }
  return slots;
}

export function getLocalDateTimeInIndia(date: Date): {
  dateKey: string;
  time: string;
} {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: bookingTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = new Map(parts.map(({ type, value }) => [type, value]));
  return {
    dateKey: `${values.get("year")}-${values.get("month")}-${values.get("day")}`,
    time: `${values.get("hour")}:${values.get("minute")}`,
  };
}
