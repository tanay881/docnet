import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, eq } from "drizzle-orm";
import { createApp } from "../../app.js";
import { loadConfig } from "../../config/config.js";
import { createConfiguredDatabase, createDatabase } from "../../db/client.js";
import {
  appointments,
  chatConversations,
  diagnosticCentres,
  doctorAccounts,
  doctorCentres,
  doctorSessions,
  doctors,
  locations,
  partnerAccounts,
  partnerSessions,
  patientSessions,
  patients,
} from "../../db/schema.js";
import { createSessionToken, hashSessionToken } from "../auth/service.js";

test("chat routes require a valid role and an authenticated session", async () => {
  const config = loadConfig();
  const database = createDatabase(
    "postgresql://unused:unused@127.0.0.1:1/docnet-test",
  );
  const app = createApp(config, database);

  try {
    await app.ready();

    const unauthenticated = await app.inject({
      method: "GET",
      url: "/api/chat/patient/contacts?type=doctors",
    });
    assert.equal(unauthenticated.statusCode, 401, unauthenticated.body);

    const invalidRole = await app.inject({
      method: "GET",
      url: "/api/chat/unknown/contacts?type=doctors",
    });
    assert.equal(invalidRole.statusCode, 400, invalidRole.body);

    const unauthenticatedSend = await app.inject({
      method: "POST",
      url: "/api/chat/doctor/conversations",
      headers: {
        origin: config.webOrigins[0]!,
        "content-type": "application/json",
      },
      payload: { type: "patients", counterpartId: "8a67c4e7-91f7-4a14-9f8a-0d67a6bf9e62" },
    });
    assert.equal(unauthenticatedSend.statusCode, 401, unauthenticatedSend.body);
  } finally {
    await app.close();
  }
});

test("linked patient, doctor, and centre can chat only through their relationship", async () => {
  const config = loadConfig();
  const database = createConfiguredDatabase(config);
  const app = createApp(config, database);
  const suffix = randomUUID();
  const locationId = randomUUID();
  const centreId = randomUUID();
  const doctorId = randomUUID();
  const doctorAccountId = randomUUID();
  const partnerAccountId = randomUUID();
  const patientId = randomUUID();
  const appointmentId = randomUUID();
  const doctorToken = createSessionToken();
  const partnerToken = createSessionToken();
  const patientToken = createSessionToken();
  const origin = config.webOrigins[0]!;
  const headers = { origin, "content-type": "application/json" };
  const doctorCookie = `docnet_doctor_session=${doctorToken}`;
  const partnerCookie = `docnet_partner_session=${partnerToken}`;
  const patientCookie = `docnet_patient_session=${patientToken}`;
  let doctorCentreConversationId: string | null = null;

  try {
    await app.ready();
    await database.db.insert(locations).values({
      id: locationId,
      name: `Chat Area ${suffix.slice(0, 8)}`,
      slug: `chat-area-${suffix}`,
      city: "Howrah",
      district: "Howrah",
      state: "West Bengal",
    });
    await database.db.insert(diagnosticCentres).values({
      id: centreId,
      name: `Chat Centre ${suffix.slice(0, 8)}`,
      slug: `chat-centre-${suffix}`,
      address: "1 Chat Test Road, Howrah",
      locationId,
      isActive: true,
      reviewStatus: "approved",
    });
    await database.db.insert(doctors).values({
      id: doctorId,
      name: `Chat Doctor ${suffix.slice(0, 8)}`,
      reviewStatus: "approved",
      isPublished: true,
    });
    await database.db.insert(doctorAccounts).values({
      id: doctorAccountId,
      doctorId,
      fullName: `Chat Doctor ${suffix.slice(0, 8)}`,
      email: `doctor-${suffix}@example.test`,
      passwordHash: "unused-test-password",
      status: "approved",
    });
    await database.db.insert(partnerAccounts).values({
      id: partnerAccountId,
      centreId,
      fullName: `Chat Partner ${suffix.slice(0, 8)}`,
      email: `partner-${suffix}@example.test`,
      passwordHash: "unused-test-password",
      status: "approved",
    });
    await database.db.insert(patients).values({
      id: patientId,
      fullName: `Chat Patient ${suffix.slice(0, 8)}`,
      email: `patient-${suffix}@example.test`,
    });
    await database.db.insert(doctorCentres).values({
      doctorId,
      centreId,
      consultationFeePaise: 45000,
      associationStatus: "active",
      initiatedBy: "doctor",
      availableDays: ["Monday"],
      startTime: "10:00",
      endTime: "12:00",
      slotDurationMinutes: 30,
      consultationMode: "in_clinic",
      doctorApprovedAt: new Date(),
      isActive: true,
    });
    await database.db.insert(appointments).values({
      id: appointmentId,
      patientId,
      doctorId,
      centreId,
      startsAt: new Date(Date.now() + 60 * 60 * 1000),
      endsAt: new Date(Date.now() + 90 * 60 * 1000),
      consultationFeePaise: 45000,
      slotDurationMinutes: 30,
      consultationMode: "in_clinic",
      status: "confirmed",
    });
    await database.db.insert(doctorSessions).values({
      doctorAccountId,
      tokenHash: hashSessionToken(doctorToken),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    await database.db.insert(partnerSessions).values({
      partnerAccountId,
      tokenHash: hashSessionToken(partnerToken),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    await database.db.insert(patientSessions).values({
      patientId,
      tokenHash: hashSessionToken(patientToken),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    const doctorContacts = await app.inject({
      method: "GET",
      url: "/api/chat/doctor/contacts?type=centres",
      headers: { cookie: doctorCookie },
    });
    assert.equal(doctorContacts.statusCode, 200, doctorContacts.body);
    assert.equal(doctorContacts.json().contacts[0].id, centreId);

    const doctorChatCount = await app.inject({
      method: "GET",
      url: "/api/chat/doctor/count",
      headers: { cookie: doctorCookie },
    });
    assert.equal(doctorChatCount.statusCode, 200, doctorChatCount.body);
    assert.equal(doctorChatCount.json().count, 0);

    const patientContacts = await app.inject({
      method: "GET",
      url: "/api/chat/patient/contacts?type=doctors",
      headers: { cookie: patientCookie },
    });
    assert.equal(patientContacts.statusCode, 200, patientContacts.body);
    assert.equal(patientContacts.json().contacts[0].id, doctorId);

    const patientChatCount = await app.inject({
      method: "GET",
      url: "/api/chat/patient/count",
      headers: { cookie: patientCookie },
    });
    assert.equal(patientChatCount.statusCode, 200, patientChatCount.body);
    assert.equal(patientChatCount.json().count, 0);

    const partnerChatCount = await app.inject({
      method: "GET",
      url: "/api/chat/partner/count",
      headers: { cookie: partnerCookie },
    });
    assert.equal(partnerChatCount.statusCode, 200, partnerChatCount.body);
    assert.equal(partnerChatCount.json().count, 0);

    const openedDoctorCentre = await app.inject({
      method: "POST",
      url: "/api/chat/doctor/conversations",
      headers: { ...headers, cookie: doctorCookie },
      payload: { type: "centres", counterpartId: centreId },
    });
    assert.equal(openedDoctorCentre.statusCode, 200, openedDoctorCentre.body);
    doctorCentreConversationId =
      openedDoctorCentre.json().conversationId as string;

    const openedDoctorPatient = await app.inject({
      method: "POST",
      url: "/api/chat/patient/conversations",
      headers: { ...headers, cookie: patientCookie },
      payload: { type: "doctors", counterpartId: doctorId },
    });
    assert.equal(openedDoctorPatient.statusCode, 200, openedDoctorPatient.body);
    const doctorPatientConversationId =
      openedDoctorPatient.json().conversationId as string;

    const sentMessage = await app.inject({
      method: "POST",
      url: `/api/chat/doctor/conversations/${doctorPatientConversationId}/messages`,
      headers: { ...headers, cookie: doctorCookie },
      payload: { message: "Test message from the connected doctor." },
    });
    assert.equal(sentMessage.statusCode, 201, sentMessage.body);

    const patientUnreadCount = await app.inject({
      method: "GET",
      url: "/api/chat/patient/count",
      headers: { cookie: patientCookie },
    });
    assert.equal(patientUnreadCount.json().count, 1);

    const patientMessages = await app.inject({
      method: "GET",
      url: `/api/chat/patient/conversations/${doctorPatientConversationId}/messages`,
      headers: { cookie: patientCookie },
    });
    assert.equal(patientMessages.statusCode, 200, patientMessages.body);
    assert.equal(
      patientMessages.json().messages[0].message,
      "Test message from the connected doctor.",
    );
    const patientStillUnread = await app.inject({
      method: "GET",
      url: "/api/chat/patient/count",
      headers: { cookie: patientCookie },
    });
    assert.equal(patientStillUnread.json().count, 1);
    const patientMarkedRead = await app.inject({
      method: "POST",
      url: `/api/chat/patient/conversations/${doctorPatientConversationId}/read`,
      headers: { ...headers, cookie: patientCookie },
      payload: {},
    });
    assert.equal(patientMarkedRead.statusCode, 200, patientMarkedRead.body);
    const patientReadCount = await app.inject({
      method: "GET",
      url: "/api/chat/patient/count",
      headers: { cookie: patientCookie },
    });
    assert.equal(patientReadCount.json().count, 0);

    const patientReply = await app.inject({
      method: "POST",
      url: `/api/chat/patient/conversations/${doctorPatientConversationId}/messages`,
      headers: { ...headers, cookie: patientCookie },
      payload: { message: "Patient reply." },
    });
    assert.equal(patientReply.statusCode, 201, patientReply.body);
    const doctorUnreadCount = await app.inject({
      method: "GET",
      url: "/api/chat/doctor/count",
      headers: { cookie: doctorCookie },
    });
    assert.equal(doctorUnreadCount.json().count, 1);

    const doctorMessages = await app.inject({
      method: "GET",
      url: `/api/chat/doctor/conversations/${doctorPatientConversationId}/messages`,
      headers: { cookie: doctorCookie },
    });
    assert.equal(doctorMessages.statusCode, 200, doctorMessages.body);
    const doctorMarkedRead = await app.inject({
      method: "POST",
      url: `/api/chat/doctor/conversations/${doctorPatientConversationId}/read`,
      headers: { ...headers, cookie: doctorCookie },
      payload: {},
    });
    assert.equal(doctorMarkedRead.statusCode, 200, doctorMarkedRead.body);
    const doctorReadCount = await app.inject({
      method: "GET",
      url: "/api/chat/doctor/count",
      headers: { cookie: doctorCookie },
    });
    assert.equal(doctorReadCount.json().count, 0);

    const openedCentrePatient = await app.inject({
      method: "POST",
      url: "/api/chat/partner/conversations",
      headers: { ...headers, cookie: partnerCookie },
      payload: { type: "patients", counterpartId: patientId },
    });
    assert.equal(openedCentrePatient.statusCode, 200, openedCentrePatient.body);
    const centrePatientConversationId =
      openedCentrePatient.json().conversationId as string;
    const patientCentreMessage = await app.inject({
      method: "POST",
      url: `/api/chat/patient/conversations/${centrePatientConversationId}/messages`,
      headers: { ...headers, cookie: patientCookie },
      payload: { message: "Message for the diagnostic centre." },
    });
    assert.equal(
      patientCentreMessage.statusCode,
      201,
      patientCentreMessage.body,
    );
    const centreUnreadCount = await app.inject({
      method: "GET",
      url: "/api/chat/partner/count",
      headers: { cookie: partnerCookie },
    });
    assert.equal(centreUnreadCount.json().count, 1);
    const centreMessages = await app.inject({
      method: "GET",
      url: `/api/chat/partner/conversations/${centrePatientConversationId}/messages`,
      headers: { cookie: partnerCookie },
    });
    assert.equal(centreMessages.statusCode, 200, centreMessages.body);
    const centreMarkedRead = await app.inject({
      method: "POST",
      url: `/api/chat/partner/conversations/${centrePatientConversationId}/read`,
      headers: { ...headers, cookie: partnerCookie },
      payload: {},
    });
    assert.equal(centreMarkedRead.statusCode, 200, centreMarkedRead.body);
    const centreReadCount = await app.inject({
      method: "GET",
      url: "/api/chat/partner/count",
      headers: { cookie: partnerCookie },
    });
    assert.equal(centreReadCount.json().count, 0);

    const unauthorisedCentreRead = await app.inject({
      method: "GET",
      url: `/api/chat/doctor/conversations/${centrePatientConversationId}/messages`,
      headers: { cookie: doctorCookie },
    });
    assert.equal(unauthorisedCentreRead.statusCode, 404);

    await database.db
      .update(doctorCentres)
      .set({ associationStatus: "cancelled", isActive: false })
      .where(
        and(
          eq(doctorCentres.doctorId, doctorId),
          eq(doctorCentres.centreId, centreId),
        ),
      );
    const endedAssociationRead = await app.inject({
      method: "GET",
      url: `/api/chat/partner/conversations/${doctorCentreConversationId}/messages`,
      headers: { cookie: partnerCookie },
    });
    assert.equal(endedAssociationRead.statusCode, 404);
  } finally {
    await database.db
      .delete(chatConversations)
      .where(eq(chatConversations.doctorId, doctorId));
    await database.db.delete(appointments).where(eq(appointments.id, appointmentId));
    await database.db
      .delete(doctorCentres)
      .where(eq(doctorCentres.doctorId, doctorId));
    await database.db.delete(doctorSessions).where(
      eq(doctorSessions.doctorAccountId, doctorAccountId),
    );
    await database.db.delete(partnerSessions).where(
      eq(partnerSessions.partnerAccountId, partnerAccountId),
    );
    await database.db
      .delete(patientSessions)
      .where(eq(patientSessions.patientId, patientId));
    await database.db.delete(doctorAccounts).where(
      eq(doctorAccounts.id, doctorAccountId),
    );
    await database.db.delete(partnerAccounts).where(
      eq(partnerAccounts.id, partnerAccountId),
    );
    await database.db.delete(patients).where(eq(patients.id, patientId));
    await database.db.delete(doctors).where(eq(doctors.id, doctorId));
    await database.db
      .delete(diagnosticCentres)
      .where(eq(diagnosticCentres.id, centreId));
    await database.db.delete(locations).where(eq(locations.id, locationId));
    await app.close();
  }
});
