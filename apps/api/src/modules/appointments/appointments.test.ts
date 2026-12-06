import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, inArray } from "drizzle-orm";
import { createApp } from "../../app.js";
import { loadConfig } from "../../config/config.js";
import { createConfiguredDatabase } from "../../db/client.js";
import {
  appointments,
  diagnosticCentres,
  doctorCentres,
  doctors,
  locations,
  partnerAccounts,
  partnerSessions,
  patientSessions,
  patients,
} from "../../db/schema.js";
import { createSessionToken, hashSessionToken } from "../auth/service.js";
import { getDateKeyInIndia } from "./schedule.js";

test("patient booking requests are private, conflict-safe, and centre-reviewed", async () => {
  const config = loadConfig();
  const database = createConfiguredDatabase(config);
  const app = createApp(config, database);
  const suffix = randomUUID();
  const locationId = randomUUID();
  const doctorId = randomUUID();
  const centreIds = [randomUUID(), randomUUID()];
  const partnerIds = [randomUUID(), randomUUID()];
  const patientIds = [randomUUID(), randomUUID()];
  const patientTokens = [createSessionToken(), createSessionToken()];
  const partnerTokens = [createSessionToken(), createSessionToken()];
  const emails = [
    `patient-one-${suffix}@example.test`,
    `patient-two-${suffix}@example.test`,
  ];
  const centreName = `Booking Centre ${suffix.slice(0, 8)}`;
  const doctorName = `Booking Doctor ${suffix.slice(0, 8)}`;
  const today = getDateKeyInIndia(new Date());
  const tomorrowDate = new Date(`${today}T12:00:00.000Z`);
  tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
  const date = tomorrowDate.toISOString().slice(0, 10);
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
  }).format(new Date(`${date}T12:00:00.000Z`));
  const origin = config.webOrigins[0]!;
  const appointmentStart = `${date}T17:30:00.000Z`;
  const apiHeaders = { origin, "content-type": "application/json" };

  try {
    await app.ready();
    await database.db.insert(locations).values({
      id: locationId,
      name: `Booking Area ${suffix.slice(0, 8)}`,
      slug: `booking-area-${suffix}`,
      city: "Howrah",
      district: "Howrah",
      state: "West Bengal",
    });
    await database.db.insert(diagnosticCentres).values(
      centreIds.map((id, index) => ({
        id,
        name: index === 0 ? centreName : `${centreName} Other`,
        slug: `booking-centre-${index}-${suffix}`,
        address: `${index + 1} Booking Road, Howrah`,
        locationId,
        isActive: true,
        reviewStatus: "approved",
      })),
    );
    await database.db.insert(partnerAccounts).values(
      centreIds.map((centreId, index) => ({
        id: partnerIds[index]!,
        centreId,
        fullName: `Booking Partner ${index + 1}`,
        email: `booking-partner-${index}-${suffix}@example.test`,
        passwordHash: "test-session-only",
        status: "approved",
      })),
    );
    await database.db.insert(doctors).values({
      id: doctorId,
      name: doctorName,
      reviewStatus: "approved",
      isPublished: true,
      isVerified: true,
    });
    await database.db.insert(doctorCentres).values({
      doctorId,
      centreId: centreIds[0]!,
      consultationFeePaise: 45000,
      associationStatus: "active",
      initiatedBy: "doctor",
      availableDays: [weekday],
      startTime: "23:00",
      endTime: "23:30",
      slotDurationMinutes: 30,
      consultationMode: "in_clinic",
      partnerReviewedAt: new Date(),
      doctorApprovedAt: new Date(),
      isActive: true,
    });
    await database.db.insert(patients).values(
      patientIds.map((id, index) => ({
        id,
        fullName: `Booking Patient ${index + 1}`,
        email: emails[index]!,
      })),
    );
    await database.db.insert(patientSessions).values(
      patientIds.map((patientId, index) => ({
        patientId,
        tokenHash: hashSessionToken(patientTokens[index]!),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      })),
    );
    await database.db.insert(partnerSessions).values(
      partnerIds.map((partnerAccountId, index) => ({
        partnerAccountId,
        tokenHash: hashSessionToken(partnerTokens[index]!),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      })),
    );

    const availability = await app.inject({
      method: "GET",
      url: `/api/appointments/availability?doctorId=${doctorId}&centreId=${centreIds[0]}&date=${date}`,
    });
    assert.equal(availability.statusCode, 200, availability.body);
    assert.equal(availability.json().slots.length, 1);
    assert.equal(availability.json().slots[0].startsAt, appointmentStart);

    const unauthorizedRequest = await app.inject({
      method: "POST",
      url: "/api/appointments",
      headers: apiHeaders,
      payload: {
        doctorId,
        centreId: centreIds[0],
        startsAt: appointmentStart,
      },
    });
    assert.equal(unauthorizedRequest.statusCode, 401);

    const request = await app.inject({
      method: "POST",
      url: "/api/appointments",
      headers: {
        ...apiHeaders,
        cookie: `docnet_patient_session=${patientTokens[0]}`,
      },
      payload: {
        doctorId,
        centreId: centreIds[0],
        startsAt: appointmentStart,
      },
    });
    assert.equal(request.statusCode, 201, request.body);
    const appointmentId = request.json().appointment.id as string;
    assert.equal(request.json().appointment.status, "pending");

    const duplicateRequest = await app.inject({
      method: "POST",
      url: "/api/appointments",
      headers: {
        ...apiHeaders,
        cookie: `docnet_patient_session=${patientTokens[1]}`,
      },
      payload: {
        doctorId,
        centreId: centreIds[0],
        startsAt: appointmentStart,
      },
    });
    assert.equal(duplicateRequest.statusCode, 409);

    const privateHistory = await app.inject({
      method: "GET",
      url: "/api/appointments",
      headers: { cookie: `docnet_patient_session=${patientTokens[0]}` },
    });
    assert.equal(privateHistory.statusCode, 200);
    assert.equal(privateHistory.json().appointments.length, 1);
    assert.equal(privateHistory.json().appointments[0].canCancel, true);

    const otherPatientHistory = await app.inject({
      method: "GET",
      url: "/api/appointments",
      headers: { cookie: `docnet_patient_session=${patientTokens[1]}` },
    });
    assert.equal(otherPatientHistory.statusCode, 200);
    assert.equal(otherPatientHistory.json().appointments.length, 0);

    const partnerInbox = await app.inject({
      method: "GET",
      url: "/api/partner/bookings",
      headers: { cookie: `docnet_partner_session=${partnerTokens[0]}` },
    });
    assert.equal(partnerInbox.statusCode, 200);
    assert.equal(partnerInbox.json().bookings.length, 1);
    assert.equal(partnerInbox.json().bookings[0].patientEmail, emails[0]);

    const unrelatedCentreInbox = await app.inject({
      method: "GET",
      url: "/api/partner/bookings",
      headers: { cookie: `docnet_partner_session=${partnerTokens[1]}` },
    });
    assert.equal(unrelatedCentreInbox.statusCode, 200);
    assert.equal(unrelatedCentreInbox.json().bookings.length, 0);

    const unrelatedCentreDecision = await app.inject({
      method: "PATCH",
      url: `/api/partner/bookings/${appointmentId}`,
      headers: {
        ...apiHeaders,
        cookie: `docnet_partner_session=${partnerTokens[1]}`,
      },
      payload: { decision: "confirm" },
    });
    assert.equal(unrelatedCentreDecision.statusCode, 404);

    const confirmation = await app.inject({
      method: "PATCH",
      url: `/api/partner/bookings/${appointmentId}`,
      headers: {
        ...apiHeaders,
        cookie: `docnet_partner_session=${partnerTokens[0]}`,
      },
      payload: { decision: "confirm" },
    });
    assert.equal(confirmation.statusCode, 200, confirmation.body);

    const otherPatientCancel = await app.inject({
      method: "POST",
      url: `/api/appointments/${appointmentId}/cancel`,
      headers: {
        ...apiHeaders,
        cookie: `docnet_patient_session=${patientTokens[1]}`,
      },
      payload: {},
    });
    assert.equal(otherPatientCancel.statusCode, 404);

    const cancellation = await app.inject({
      method: "POST",
      url: `/api/appointments/${appointmentId}/cancel`,
      headers: {
        ...apiHeaders,
        cookie: `docnet_patient_session=${patientTokens[0]}`,
      },
      payload: {},
    });
    assert.equal(cancellation.statusCode, 200, cancellation.body);

    const cancellationVisibleToCentre = await app.inject({
      method: "GET",
      url: "/api/partner/bookings",
      headers: { cookie: `docnet_partner_session=${partnerTokens[0]}` },
    });
    assert.equal(cancellationVisibleToCentre.json().bookings[0].status, "cancelled");

    const reopenedAvailability = await app.inject({
      method: "GET",
      url: `/api/appointments/availability?doctorId=${doctorId}&centreId=${centreIds[0]}&date=${date}`,
    });
    assert.equal(reopenedAvailability.json().slots.length, 1);

    const secondRequest = await app.inject({
      method: "POST",
      url: "/api/appointments",
      headers: {
        ...apiHeaders,
        cookie: `docnet_patient_session=${patientTokens[1]}`,
      },
      payload: {
        doctorId,
        centreId: centreIds[0],
        startsAt: appointmentStart,
      },
    });
    assert.equal(secondRequest.statusCode, 201, secondRequest.body);

    const rejection = await app.inject({
      method: "PATCH",
      url: `/api/partner/bookings/${secondRequest.json().appointment.id}`,
      headers: {
        ...apiHeaders,
        cookie: `docnet_partner_session=${partnerTokens[0]}`,
      },
      payload: { decision: "reject" },
    });
    assert.equal(rejection.statusCode, 200, rejection.body);

    const rejectedHistory = await app.inject({
      method: "GET",
      url: "/api/appointments",
      headers: { cookie: `docnet_patient_session=${patientTokens[1]}` },
    });
    assert.equal(rejectedHistory.json().appointments[0].status, "rejected");
    assert.equal(rejectedHistory.json().appointments[0].canCancel, false);
  } finally {
    await database.db
      .delete(appointments)
      .where(inArray(appointments.patientId, patientIds));
    await database.db
      .delete(patientSessions)
      .where(inArray(patientSessions.patientId, patientIds));
    await database.db
      .delete(partnerSessions)
      .where(inArray(partnerSessions.partnerAccountId, partnerIds));
    await database.db.delete(patients).where(inArray(patients.id, patientIds));
    await database.db
      .delete(doctorCentres)
      .where(eq(doctorCentres.doctorId, doctorId));
    await database.db
      .delete(partnerAccounts)
      .where(inArray(partnerAccounts.id, partnerIds));
    await database.db.delete(doctors).where(eq(doctors.id, doctorId));
    await database.db
      .delete(diagnosticCentres)
      .where(inArray(diagnosticCentres.id, centreIds));
    await database.db.delete(locations).where(eq(locations.id, locationId));
    await app.close();
  }
});
