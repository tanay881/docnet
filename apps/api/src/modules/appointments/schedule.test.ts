import assert from "node:assert/strict";
import test from "node:test";
import {
  dateKeyWithinBookingHorizon,
  generateAppointmentSlots,
  isValidDateKey,
} from "./schedule.js";

const tuesdaySchedule = {
  availableDays: ["Tuesday"],
  startTime: "10:00",
  endTime: "11:00",
  slotDurationMinutes: 30,
};

test("generates India-local slots only within the approved weekly schedule", () => {
  const slots = generateAppointmentSlots(
    tuesdaySchedule,
    "2026-12-08",
    new Date("2026-12-07T04:00:00.000Z"),
  );

  assert.deepEqual(
    slots.map(({ time, startsAt, endsAt }) => ({
      time,
      startsAt,
      endsAt,
    })),
    [
      {
        time: "10:00",
        startsAt: "2026-12-08T04:30:00.000Z",
        endsAt: "2026-12-08T05:00:00.000Z",
      },
      {
        time: "10:30",
        startsAt: "2026-12-08T05:00:00.000Z",
        endsAt: "2026-12-08T05:30:00.000Z",
      },
    ],
  );
  assert.deepEqual(
    generateAppointmentSlots(
      tuesdaySchedule,
      "2026-12-09",
      new Date("2026-12-07T04:00:00.000Z"),
    ),
    [],
  );
});

test("excludes elapsed slots and dates outside the booking horizon", () => {
  assert.deepEqual(
    generateAppointmentSlots(
      tuesdaySchedule,
      "2026-12-08",
      new Date("2026-12-08T05:00:00.000Z"),
    ),
    [],
  );
  const now = new Date("2026-12-03T20:00:00.000Z");
  assert.equal(dateKeyWithinBookingHorizon("2026-12-04", now), true);
  assert.equal(dateKeyWithinBookingHorizon("2027-02-02", now), true);
  assert.equal(dateKeyWithinBookingHorizon("2027-02-03", now), false);
});

test("rejects malformed dates and invalid approved schedules", () => {
  assert.equal(isValidDateKey("2026-02-30"), false);
  assert.throws(() =>
    generateAppointmentSlots(tuesdaySchedule, "2026-02-30"),
  );
  assert.throws(() =>
    generateAppointmentSlots(
      { ...tuesdaySchedule, startTime: "11:30" },
      "2026-12-08",
    ),
  );
});
