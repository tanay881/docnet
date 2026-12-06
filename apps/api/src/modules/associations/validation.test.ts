import assert from "node:assert/strict";
import test from "node:test";
import {
  formatAssociationTimings,
  validateAssociationProposal,
  type AssociationProposal,
} from "./validation.js";

const validProposal: AssociationProposal = {
  consultationFeePaise: 50000,
  availableDays: ["Monday", "Wednesday", "Friday"],
  startTime: "09:00",
  endTime: "12:00",
  slotDurationMinutes: 30,
  consultationMode: "in_clinic",
  message: null,
};

test("validates and formats doctor-approved association terms", () => {
  assert.equal(validateAssociationProposal(validProposal), null);
  assert.equal(
    formatAssociationTimings(validProposal),
    "Monday, Wednesday, Friday · 09:00–12:00",
  );
});

test("rejects incomplete or invalid proposed booking terms", () => {
  assert.equal(
    validateAssociationProposal({ ...validProposal, availableDays: [] }),
    "Choose at least one valid day of availability.",
  );
  assert.equal(
    validateAssociationProposal({ ...validProposal, startTime: "12:00" }),
    "End time must be later than start time.",
  );
  assert.equal(
    validateAssociationProposal({
      ...validProposal,
      slotDurationMinutes: 181,
    }),
    "Slot duration cannot exceed the available time window.",
  );
  assert.equal(
    validateAssociationProposal({
      ...validProposal,
      consultationFeePaise: Number.MAX_SAFE_INTEGER,
    }),
    "Enter a valid consultation fee.",
  );
});
