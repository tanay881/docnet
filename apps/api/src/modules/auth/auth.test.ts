import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, or } from "drizzle-orm";
import { createApp } from "../../app.js";
import { loadConfig } from "../../config/config.js";
import { createConfiguredDatabase } from "../../db/client.js";
import { isAllowedImageUrl } from "../image-storage.js";
import {
  createSessionToken,
  hashPassword,
  hashSessionToken,
} from "./service.js";
import {
  adminAccounts,
  diagnosticCentreServices,
  diagnosticCentres,
  doctorAccounts,
  doctors,
  locations,
  partnerAccounts,
  partnerSessions,
  patients,
  phoneOtpChallenges,
  specialties,
} from "../../db/schema.js";
import {
  getDoctor,
  getDiagnosticCentre,
  listDiagnosticCentres,
} from "../directory/queries.js";

test("image URLs require HTTPS and reject local upload URLs", () => {
  assert.equal(isAllowedImageUrl("https://images.example.test/photo.png"), true);
  assert.equal(
    isAllowedImageUrl("/api/uploads/00000000-0000-4000-8000-000000000000.png"),
    false,
  );
  assert.equal(isAllowedImageUrl("http://images.example.test/photo.png"), false);
});

test("centre partner saves preserve legacy photos and persist weekly hours", async (t) => {
  const config = loadConfig();
  const database = createConfiguredDatabase(config);
  const app = createApp(config, database);
  const token = createSessionToken();
  let centreId: string | null = null;

  await app.ready();

  try {
    const [location] = await database.db
      .select({ id: locations.id })
      .from(locations)
      .limit(1);
    if (!location) {
      t.skip("Seed at least one location to test centre opening hours.");
      return;
    }

    const legacyImageUrl = "/api/uploads/legacy-centre-photo.jpg";
    const [centre] = await database.db
      .insert(diagnosticCentres)
      .values({
        name: `Opening Hours Test ${randomUUID()}`,
        slug: `opening-hours-${randomUUID()}`,
        address: "123 Opening Hours Test Road",
        locationId: location.id,
        imageUrl: legacyImageUrl,
        isActive: true,
        reviewStatus: "approved",
      })
      .returning({ id: diagnosticCentres.id });
    assert.ok(centre);
    centreId = centre.id;

    const [partner] = await database.db
      .insert(partnerAccounts)
      .values({
        centreId,
        fullName: "Opening Hours Test Partner",
        email: `opening-hours-${randomUUID()}@example.test`,
        passwordHash: await hashPassword("secure test password 123"),
        status: "approved",
      })
      .returning({ id: partnerAccounts.id });
    assert.ok(partner);
    await database.db.insert(partnerSessions).values({
      partnerAccountId: partner.id,
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    const openingHours = {
      monday: { status: "open", opensAt: "08:30", closesAt: "17:30" },
      tuesday: { status: "closed" },
      wednesday: { status: "unknown" },
      thursday: { status: "open", opensAt: "09:00", closesAt: "18:00" },
      friday: { status: "open", opensAt: "09:00", closesAt: "16:00" },
      saturday: { status: "closed" },
      sunday: { status: "unknown" },
    } as const;
    const headers = {
      origin:
        config.webOrigins.find(
          (origin) => origin === "http://127.0.0.1:3001",
        ) ?? config.webOrigins[0]!,
      cookie: `docnet_partner_session=${token}`,
      "content-type": "application/json",
    };
    const update = await app.inject({
      method: "PUT",
      url: "/api/partner/centre",
      headers,
      payload: {
        name: "Opening Hours Test Centre",
        address: "123 Opening Hours Test Road",
        phoneNumbers: [],
        imageUrl: legacyImageUrl,
        openingHours,
      },
    });
    assert.equal(update.statusCode, 200, update.body);

    const [updatedCentre] = await database.db
      .select({ imageUrl: diagnosticCentres.imageUrl })
      .from(diagnosticCentres)
      .where(eq(diagnosticCentres.id, centreId));
    assert.equal(updatedCentre?.imageUrl, legacyImageUrl);

    const invalidImageUrlUpdate = await app.inject({
      method: "PUT",
      url: "/api/partner/centre",
      headers,
      payload: {
        name: "Opening Hours Test Centre",
        address: "123 Opening Hours Test Road",
        phoneNumbers: [],
        imageUrl: "http://example.test/new-photo.jpg",
        openingHours,
      },
    });
    assert.equal(invalidImageUrlUpdate.statusCode, 400);

    const invalidHoursUpdate = await app.inject({
      method: "PUT",
      url: "/api/partner/centre",
      headers,
      payload: {
        name: "Opening Hours Test Centre",
        address: "123 Opening Hours Test Road",
        phoneNumbers: [],
        imageUrl: legacyImageUrl,
        openingHours: {
          ...openingHours,
          monday: { status: "open", opensAt: "17:30", closesAt: "08:30" },
        },
      },
    });
    assert.equal(invalidHoursUpdate.statusCode, 400);

    await database.db
      .update(diagnosticCentres)
      .set({ isActive: true, reviewStatus: "approved" })
      .where(eq(diagnosticCentres.id, centreId));
    const publicProfile = await getDiagnosticCentre(database.db, centreId);
    assert.deepEqual(publicProfile?.openingHours, openingHours);
  } finally {
    if (centreId) {
      await database.db
        .delete(diagnosticCentres)
        .where(eq(diagnosticCentres.id, centreId));
    }
    await app.close();
  }
});

test("patient email and phone authentication flows", async () => {
  const config = loadConfig();
  const database = createConfiguredDatabase(config);
  const app = createApp({ ...config, imageStorage: null }, database);
  const email = `patient-${randomUUID()}@example.test`;
  const phone = `9${Math.floor(100_000_000 + Math.random() * 900_000_000)}`;
  const phoneE164 = `+91${phone}`;

  await app.ready();

  try {
    const originHeaders = {
      origin: config.webOrigins[0]!,
      "content-type": "application/json",
    };

    const untrustedSignup = await app.inject({
      method: "POST",
      url: "/api/auth/signup",
      headers: {
        ...originHeaders,
        origin: "https://untrusted.example",
      },
      payload: {
        fullName: "Test Patient",
        email,
        password: "secure test password 123",
      },
    });

    assert.equal(untrustedSignup.statusCode, 403);

    const signup = await app.inject({
      method: "POST",
      url: "/api/auth/signup",
      headers: originHeaders,
      payload: {
        fullName: "Test Patient",
        email: email.toUpperCase(),
        password: "secure test password 123",
      },
    });
    assert.equal(signup.statusCode, 201, signup.body);
    const signupBody = signup.json<{
      patient: {
        id: string;
        email: string;
        emailVerified: boolean;
        imageUrl: string | null;
      };
    }>();
    assert.equal(signupBody.patient.email, email);
    assert.equal(signupBody.patient.emailVerified, false);
    assert.equal(signupBody.patient.imageUrl, null);
    assert.doesNotMatch(signup.body, /passwordHash|secure test password/);

    const setCookie = signup.headers["set-cookie"];
    assert.ok(setCookie);
    const sessionCookie = (
      Array.isArray(setCookie) ? setCookie[0] : setCookie
    )?.split(";")[0];
    assert.ok(sessionCookie?.startsWith("docnet_patient_session="));
    assert.match(
      Array.isArray(setCookie) ? setCookie[0]! : setCookie,
      /HttpOnly/i,
    );

    const currentPatient = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: sessionCookie },
    });
    assert.equal(currentPatient.statusCode, 200, currentPatient.body);
    assert.equal(currentPatient.json().patient.id, signupBody.patient.id);
    assert.equal(currentPatient.json().patient.imageUrl, null);

    const unauthenticatedImageUpload = await app.inject({
      method: "POST",
      url: "/api/auth/images",
      headers: { origin: config.webOrigins[0]! },
    });
    assert.equal(unauthenticatedImageUpload.statusCode, 401);

    const boundary = "DocNetPatientPhotoTest";
    const imageBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/+WQAAAAASUVORK5CYII=",
      "base64",
    );
    const uploadPayload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="patient.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      imageBytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const imageUpload = await app.inject({
      method: "POST",
      url: "/api/auth/images",
      headers: {
        origin: config.webOrigins[0]!,
        cookie: sessionCookie,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload: uploadPayload,
    });
    assert.equal(imageUpload.statusCode, 503, imageUpload.body);
    assert.deepEqual(imageUpload.json(), {
      error: "S3 image storage is not configured.",
    });

    const updatedPatient = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: sessionCookie },
    });
    assert.equal(updatedPatient.json().patient.imageUrl, null);

    const wrongPassword = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: originHeaders,
      payload: { email, password: "incorrect password" },
    });
    assert.equal(wrongPassword.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: originHeaders,
      payload: { email, password: "secure test password 123" },
    });
    assert.equal(login.statusCode, 200, login.body);

    const otpRequest = await app.inject({
      method: "POST",
      url: "/api/auth/phone/request",
      headers: originHeaders,
      payload: { phone },
    });
    assert.equal(otpRequest.statusCode, 200, otpRequest.body);
    const code = otpRequest.json<{ developmentCode?: string }>()
      .developmentCode;
    assert.match(code ?? "", /^\d{6}$/);

    const needsName = await app.inject({
      method: "POST",
      url: "/api/auth/phone/verify",
      headers: originHeaders,
      payload: { phone, code },
    });
    assert.equal(needsName.statusCode, 200, needsName.body);
    assert.equal(needsName.json().requiresName, true);

    const wrongCode = await app.inject({
      method: "POST",
      url: "/api/auth/phone/verify",
      headers: originHeaders,
      payload: {
        phone,
        code: code === "000000" ? "000001" : "000000",
        fullName: "Test Phone Patient",
      },
    });
    assert.equal(wrongCode.statusCode, 400);

    const phoneSignup = await app.inject({
      method: "POST",
      url: "/api/auth/phone/verify",
      headers: originHeaders,
      payload: { phone, code, fullName: "Test Phone Patient" },
    });
    assert.equal(phoneSignup.statusCode, 200, phoneSignup.body);
    assert.equal(phoneSignup.json().patient.phone, phoneE164);
    assert.equal(phoneSignup.json().patient.phoneVerified, true);

    const replay = await app.inject({
      method: "POST",
      url: "/api/auth/phone/verify",
      headers: originHeaders,
      payload: { phone, code, fullName: "Test Phone Patient" },
    });
    assert.equal(replay.statusCode, 400);

    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { ...originHeaders, cookie: sessionCookie },
      payload: {},
    });
    assert.equal(logout.statusCode, 204);

    const invalidatedSession = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: sessionCookie },
    });
    assert.equal(invalidatedSession.statusCode, 401);
  } finally {
    await database.db
      .delete(phoneOtpChallenges)
      .where(eq(phoneOtpChallenges.phoneE164, phoneE164));
    await database.db
      .delete(patients)
      .where(or(eq(patients.email, email), eq(patients.phoneE164, phoneE164)));
    await app.close();
  }
});

test("doctor portal profiles require approval and can be reviewed without a centre", async (t) => {
  const config = loadConfig();
  const database = createConfiguredDatabase(config);
  const app = createApp(config, database);
  const email = `doctor-${randomUUID()}@example.test`;
  let doctorAccountId: string | null = null;
  let adminId: string | null = null;

  await app.ready();

  try {
    const [specialty] = await database.db
      .select({ name: specialties.name })
      .from(specialties)
      .limit(1);
    if (!specialty) {
      t.skip("Seed at least one speciality to test doctor profiles.");
      return;
    }

    const originHeaders = {
      origin: config.webOrigins[0]!,
      "content-type": "application/json",
    };
    const registrationOrigin = new URL(config.webOrigins[0]!);
    if (!config.isProduction && registrationOrigin.hostname === "localhost") {
      registrationOrigin.hostname = "127.0.0.1";
    }
    const registration = await app.inject({
      method: "POST",
      url: "/api/doctor/auth/register",
      headers: { ...originHeaders, origin: registrationOrigin.origin },
      payload: {
        fullName: "Test Doctor",
        email,
        password: "secure doctor password 123",
      },
    });
    assert.equal(registration.statusCode, 201, registration.body);
    assert.doesNotMatch(registration.body, /passwordHash|secure doctor password/);
    doctorAccountId = registration.json<{ account: { id: string } }>().account.id;
    const registrationCookieHeader = registration.headers["set-cookie"];
    assert.ok(registrationCookieHeader);
    const doctorCookie = (
      Array.isArray(registrationCookieHeader)
        ? registrationCookieHeader[0]
        : registrationCookieHeader
    )?.split(";")[0];
    assert.ok(doctorCookie?.startsWith("docnet_doctor_session="));
    const cookieAttributes = Array.isArray(registrationCookieHeader)
      ? registrationCookieHeader
      : [registrationCookieHeader];
    assert.ok(
      cookieAttributes.some(
        (value) =>
          value?.startsWith("docnet_doctor_session=") &&
          value.includes("Path=/;"),
      ),
      "Doctor session cookie must be available to chat routes.",
    );

    const emptyProfile = await app.inject({
      method: "GET",
      url: "/api/doctor/profile",
      headers: { cookie: doctorCookie },
    });
    assert.equal(emptyProfile.statusCode, 200);
    assert.equal(emptyProfile.json().profile, null);

    const refreshedSession = await app.inject({
      method: "GET",
      url: "/api/doctor/auth/me",
      headers: { cookie: doctorCookie },
    });
    assert.equal(refreshedSession.statusCode, 200);
    const refreshedCookieHeaders = refreshedSession.headers["set-cookie"];
    const refreshedCookies = Array.isArray(refreshedCookieHeaders)
      ? refreshedCookieHeaders
      : [refreshedCookieHeaders];
    assert.ok(
      refreshedCookies.some(
        (value) =>
          value?.startsWith("docnet_doctor_session=") &&
          value.includes("Path=/;"),
      ),
      "Existing doctor sessions must be upgraded to a root-path cookie.",
    );
    assert.ok(
      refreshedCookies.some(
        (value) =>
          value?.startsWith("docnet_doctor_session=") &&
          value.includes("Path=/api/doctor;") &&
          value.includes("Max-Age=0"),
      ),
      "Legacy doctor session cookies must be cleared.",
    );

    const profileSubmission = await app.inject({
      method: "PUT",
      url: "/api/doctor/profile",
      headers: { ...originHeaders, cookie: doctorCookie },
      payload: {
        name: "Test Doctor",
        specialty: specialty.name,
        qualification: "MBBS, MD",
        experienceYears: 8,
        imageUrl: null,
      },
    });
    assert.equal(profileSubmission.statusCode, 201, profileSubmission.body);
    const doctorId = profileSubmission.json<{ doctorId: string }>().doctorId;
    assert.equal(await getDoctor(database.db, doctorId), null);

    const pendingDoctor = await database.db
      .select({
        status: doctorAccounts.status,
        doctorId: doctorAccounts.doctorId,
      })
      .from(doctorAccounts)
      .where(eq(doctorAccounts.id, doctorAccountId))
      .limit(1);
    assert.equal(pendingDoctor[0]?.status, "pending");
    assert.equal(pendingDoctor[0]?.doctorId, doctorId);

    const adminEmail = `doctor-review-admin-${randomUUID()}@example.test`;
    const [admin] = await database.db
      .insert(adminAccounts)
      .values({
        fullName: "Doctor Review Admin",
        email: adminEmail,
        passwordHash: await hashPassword("secure admin password 123"),
      })
      .returning({ id: adminAccounts.id });
    assert.ok(admin);
    adminId = admin.id;
    const adminLogin = await app.inject({
      method: "POST",
      url: "/api/admin/auth/login",
      headers: originHeaders,
      payload: {
        email: adminEmail,
        password: "secure admin password 123",
      },
    });
    assert.equal(adminLogin.statusCode, 200, adminLogin.body);
    const adminSetCookie = adminLogin.headers["set-cookie"];
    assert.ok(adminSetCookie);
    const adminCookie = (
      Array.isArray(adminSetCookie) ? adminSetCookie[0] : adminSetCookie
    )?.split(";")[0];
    assert.ok(adminCookie);

    const reviewQueue = await app.inject({
      method: "GET",
      url: "/api/admin/reviews",
      headers: { cookie: adminCookie },
    });
    assert.equal(reviewQueue.statusCode, 200, reviewQueue.body);
    const doctorReview = reviewQueue
      .json<{
        doctors: Array<{
          id: string;
          doctorAccountEmail: string | null;
          centres: unknown[];
        }>;
      }>()
      .doctors.find((item) => item.id === doctorId);
    assert.ok(doctorReview);
    assert.equal(doctorReview.doctorAccountEmail, email);
    assert.deepEqual(doctorReview.centres, []);

    const approval = await app.inject({
      method: "POST",
      url: `/api/admin/reviews/doctors/${doctorId}`,
      headers: { ...originHeaders, cookie: adminCookie },
      payload: { decision: "approved" },
    });
    assert.equal(approval.statusCode, 200, approval.body);
    const [approvedAccount] = await database.db
      .select({ status: doctorAccounts.status })
      .from(doctorAccounts)
      .where(eq(doctorAccounts.id, doctorAccountId));
    assert.equal(approvedAccount?.status, "approved");
    const chatContacts = await app.inject({
      method: "GET",
      url: "/api/chat/doctor/contacts?type=centres",
      headers: { cookie: doctorCookie },
    });
    assert.equal(chatContacts.statusCode, 200, chatContacts.body);
    assert.equal(
      await getDoctor(database.db, doctorId),
      null,
      "Approved standalone doctors remain unlisted until connected to a centre.",
    );

    const resubmission = await app.inject({
      method: "PUT",
      url: "/api/doctor/profile",
      headers: { ...originHeaders, cookie: doctorCookie },
      payload: {
        name: "Test Doctor Updated",
        specialty: specialty.name,
        qualification: "MBBS, MD",
        experienceYears: 9,
        imageUrl: null,
      },
    });
    assert.equal(resubmission.statusCode, 200, resubmission.body);
    const [resubmittedAccount] = await database.db
      .select({ status: doctorAccounts.status })
      .from(doctorAccounts)
      .where(eq(doctorAccounts.id, doctorAccountId));
    assert.equal(resubmittedAccount?.status, "pending");

    const logout = await app.inject({
      method: "POST",
      url: "/api/doctor/auth/logout",
      headers: { ...originHeaders, cookie: doctorCookie },
      payload: {},
    });
    assert.equal(logout.statusCode, 204);
    const expiredSession = await app.inject({
      method: "GET",
      url: "/api/doctor/auth/me",
      headers: { cookie: doctorCookie },
    });
    assert.equal(expiredSession.statusCode, 401);
  } finally {
    if (doctorAccountId) {
      await database.db
        .delete(doctorAccounts)
        .where(eq(doctorAccounts.id, doctorAccountId));
    }
    if (adminId) {
      await database.db
        .delete(adminAccounts)
        .where(eq(adminAccounts.id, adminId));
    }
    await app.close();
  }
});

test("centre partner access stays pending until approved and new listings stay private", async (t) => {
  const config = loadConfig();
  const database = createConfiguredDatabase(config);
  const app = createApp(config, database);
  const email = `centre-partner-${randomUUID()}@example.test`;
  const serviceName = `Partner smoke service ${randomUUID()}`;
  let partnerId: string | null = null;
  let reviewPartnerId: string | null = null;
  let newCentrePartnerId: string | null = null;
  let adminId: string | null = null;
  let reviewCentreId: string | null = null;
  let requestedCentreId: string | null = null;
  let doctorId: string | null = null;
  let serviceId: string | null = null;
  let rejectedServiceId: string | null = null;

  await app.ready();

  try {
    const [centre] = await database.db
      .select({
        id: diagnosticCentres.id,
        locationId: diagnosticCentres.locationId,
      })
      .from(diagnosticCentres)
      .where(eq(diagnosticCentres.isActive, true))
      .limit(1);
    const [specialty] = await database.db
      .select({ name: specialties.name })
      .from(specialties)
      .limit(1);
    if (!centre || !specialty) {
      t.skip("Seed an active centre and speciality to test partner access.");
      return;
    }
    const [reviewCentre] = await database.db
      .insert(diagnosticCentres)
      .values({
        name: `Review Test Centre ${randomUUID()}`,
        slug: `review-test-${randomUUID()}`,
        address: "123 Review Test Road",
        locationId: centre.locationId,
        isActive: false,
        reviewStatus: "pending",
        sourceNote: "Test-only pending review",
      })
      .returning({ id: diagnosticCentres.id });
    assert.ok(reviewCentre);
    reviewCentreId = reviewCentre.id;

    const originHeaders = {
      origin: config.webOrigins[0]!,
      "content-type": "application/json",
    };
    const partnerLocations = await app.inject({
      method: "GET",
      url: "/api/partner/locations",
    });
    assert.equal(partnerLocations.statusCode, 200);
    assert.ok(
      partnerLocations
        .json<Array<{ id: string }>>()
        .some((location) => location.id === centre.locationId),
    );
    const request = await app.inject({
      method: "POST",
      url: "/api/partner/auth/request-access",
      headers: originHeaders,
      payload: {
        centreId: centre.id,
        fullName: "Test Centre Manager",
        email,
        password: "secure partner password 123",
      },
    });
    assert.equal(request.statusCode, 201, request.body);
    partnerId = request.json<{ account: { id: string } }>().account.id;
    const setCookie = request.headers["set-cookie"];
    assert.ok(setCookie);
    const sessionCookie = (
      Array.isArray(setCookie) ? setCookie[0] : setCookie
    )?.split(";")[0];
    assert.ok(sessionCookie?.startsWith("docnet_partner_session="));

    const pendingDashboard = await app.inject({
      method: "GET",
      url: "/api/partner/dashboard",
      headers: { cookie: sessionCookie },
    });
    assert.equal(pendingDashboard.statusCode, 403);
    assert.equal(pendingDashboard.json<{ status: string }>().status, "pending");

    await database.db
      .update(partnerAccounts)
      .set({ status: "approved" })
      .where(eq(partnerAccounts.id, partnerId));

    const doctorResponse = await app.inject({
      method: "POST",
      url: "/api/partner/doctors",
      headers: { ...originHeaders, cookie: sessionCookie },
      payload: {
        name: "Test Partner Doctor",
        specialty: specialty.name,
        qualification: "MBBS",
        experienceYears: 5,
        imageUrl: null,
        consultationFeePaise: 65000,
        timings: "Monday 10 AM",
      },
    });
    assert.equal(doctorResponse.statusCode, 201, doctorResponse.body);
    doctorId = doctorResponse.json<{ doctorId: string }>().doctorId;
    assert.equal(doctorResponse.json<{ status: string }>().status, "pending_review");
    assert.equal(await getDoctor(database.db, doctorId), null);

    const serviceResponse = await app.inject({
      method: "POST",
      url: "/api/partner/services",
      headers: { ...originHeaders, cookie: sessionCookie },
      payload: {
        name: serviceName,
        description: "Test-only unlisted service",
        pricePaise: 12000,
        imageUrl: null,
      },
    });
    assert.equal(serviceResponse.statusCode, 201, serviceResponse.body);
    serviceId = serviceResponse.json<{ serviceId: string }>().serviceId;
    const rejectedServiceResponse = await app.inject({
      method: "POST",
      url: "/api/partner/services",
      headers: { ...originHeaders, cookie: sessionCookie },
      payload: {
        name: `Rejected test service ${randomUUID()}`,
        description: null,
        pricePaise: null,
        imageUrl: null,
      },
    });
    assert.equal(rejectedServiceResponse.statusCode, 201);
    rejectedServiceId =
      rejectedServiceResponse.json<{ serviceId: string }>().serviceId;

    const pendingPartnerResponse = await app.inject({
      method: "POST",
      url: "/api/partner/auth/request-access",
      headers: originHeaders,
      payload: {
        centreId: centre.id,
        fullName: "Pending Test Manager",
        email: `pending-partner-${randomUUID()}@example.test`,
        password: "secure partner password 456",
      },
    });
    assert.equal(pendingPartnerResponse.statusCode, 201);
    reviewPartnerId =
      pendingPartnerResponse.json<{ account: { id: string } }>().account.id;

    const newCentreResponse = await app.inject({
      method: "POST",
      url: "/api/partner/auth/request-access",
      headers: originHeaders,
      payload: {
        newCentre: {
          name: `New Partner Centre ${randomUUID()}`,
          address: "42 Test Centre Road, Howrah",
          locationId: centre.locationId,
          phoneNumbers: ["9876543210"],
        },
        fullName: "New Centre Manager",
        email: `new-centre-partner-${randomUUID()}@example.test`,
        password: "secure partner password 789",
      },
    });
    assert.equal(newCentreResponse.statusCode, 201, newCentreResponse.body);
    const newCentreAccount = newCentreResponse.json<{
      account: { id: string; centreId: string; centreName: string };
      message: string;
    }>();
    newCentrePartnerId = newCentreAccount.account.id;
    requestedCentreId = newCentreAccount.account.centreId;
    assert.match(newCentreAccount.message, /new centre/i);
    assert.match(newCentreAccount.account.centreName, /New Partner Centre/);
    const [requestedCentre] = await database.db
      .select({
        isActive: diagnosticCentres.isActive,
        reviewStatus: diagnosticCentres.reviewStatus,
      })
      .from(diagnosticCentres)
      .where(eq(diagnosticCentres.id, requestedCentreId));
    assert.equal(requestedCentre?.isActive, false);
    assert.equal(requestedCentre?.reviewStatus, "pending");

    const untrustedUpdate = await app.inject({
      method: "POST",
      url: "/api/partner/services",
      headers: {
        ...originHeaders,
        origin: "https://untrusted.example",
        cookie: sessionCookie,
      },
      payload: {
        name: "Untrusted service",
        description: null,
        pricePaise: null,
        imageUrl: null,
      },
    });
    assert.equal(untrustedUpdate.statusCode, 403);

    const publicCentre = await getDiagnosticCentre(database.db, centre.id);
    assert.ok(publicCentre);
    assert.equal(
      publicCentre.services.some((service) => service.id === serviceId),
      false,
    );

    const imageUpload = await app.inject({
      method: "POST",
      url: "/api/partner/images",
      headers: {
        origin: config.webOrigins[0]!,
        cookie: sessionCookie,
      },
    });
    assert.equal(imageUpload.statusCode, 503);

    const adminEmail = `admin-${randomUUID()}@example.test`;
    const [admin] = await database.db
      .insert(adminAccounts)
      .values({
        fullName: "Test Super Admin",
        email: adminEmail,
        passwordHash: await hashPassword("secure admin password 123"),
      })
      .returning({ id: adminAccounts.id });
    assert.ok(admin);
    adminId = admin.id;

    const partnerCannotOpenAdminQueue = await app.inject({
      method: "GET",
      url: "/api/admin/reviews",
      headers: { cookie: sessionCookie },
    });
    assert.equal(partnerCannotOpenAdminQueue.statusCode, 401);

    const adminLogin = await app.inject({
      method: "POST",
      url: "/api/admin/auth/login",
      headers: originHeaders,
      payload: {
        email: adminEmail,
        password: "secure admin password 123",
      },
    });
    assert.equal(adminLogin.statusCode, 200, adminLogin.body);
    const adminSetCookie = adminLogin.headers["set-cookie"];
    assert.ok(adminSetCookie);
    assert.match(
      Array.isArray(adminSetCookie) ? adminSetCookie[0]! : adminSetCookie,
      /Path=\/api\/admin/i,
    );
    const adminCookie = (
      Array.isArray(adminSetCookie) ? adminSetCookie[0] : adminSetCookie
    )?.split(";")[0];
    assert.ok(adminCookie?.startsWith("docnet_admin_session="));

    const reviewQueue = await app.inject({
      method: "GET",
      url: "/api/admin/reviews",
      headers: { cookie: adminCookie },
    });
    assert.equal(reviewQueue.statusCode, 200, reviewQueue.body);
    const queues = reviewQueue.json<{
      partners: Array<{ id: string }>;
      centres: Array<{ id: string }>;
      doctors: Array<{ id: string }>;
      services: Array<{ id: string }>;
    }>();
    assert.ok(queues.partners.some((item) => item.id === reviewPartnerId));
    assert.ok(queues.partners.some((item) => item.id === newCentrePartnerId));
    assert.ok(queues.centres.some((item) => item.id === reviewCentreId));
    assert.ok(queues.centres.some((item) => item.id === requestedCentreId));
    assert.ok(queues.doctors.some((item) => item.id === doctorId));
    assert.ok(queues.services.some((item) => item.id === serviceId));
    assert.ok(queues.services.some((item) => item.id === rejectedServiceId));

    const untrustedAdminDecision = await app.inject({
      method: "POST",
      url: `/api/admin/reviews/doctors/${doctorId}`,
      headers: { cookie: adminCookie, origin: "https://untrusted.example" },
      payload: { decision: "approved" },
    });
    assert.equal(untrustedAdminDecision.statusCode, 403);

    const partnerApproval = await app.inject({
      method: "POST",
      url: `/api/admin/reviews/partners/${reviewPartnerId}`,
      headers: { ...originHeaders, cookie: adminCookie },
      payload: { decision: "approved" },
    });
    assert.equal(partnerApproval.statusCode, 200, partnerApproval.body);

    const centreApproval = await app.inject({
      method: "POST",
      url: `/api/admin/reviews/centres/${reviewCentreId}`,
      headers: { ...originHeaders, cookie: adminCookie },
      payload: { decision: "approved" },
    });
    assert.equal(centreApproval.statusCode, 200, centreApproval.body);
    const [approvedCentre] = await database.db
      .select({
        isActive: diagnosticCentres.isActive,
        reviewStatus: diagnosticCentres.reviewStatus,
      })
      .from(diagnosticCentres)
      .where(eq(diagnosticCentres.id, reviewCentreId));
    assert.equal(approvedCentre?.isActive, true);
    assert.equal(approvedCentre?.reviewStatus, "approved");
    const publicCentres = await listDiagnosticCentres(database.db, {
      limit: 50,
      offset: 0,
    });
    assert.ok(
      publicCentres.data.some((item) => item.id === reviewCentreId),
      "Approved centres should appear even before doctors are published.",
    );
    assert.equal(
      publicCentres.data.some((item) => item.id === requestedCentreId),
      false,
      "Pending centres should remain hidden from the public directory.",
    );
    const publicCentreProfile = await getDiagnosticCentre(
      database.db,
      reviewCentreId,
    );
    assert.ok(publicCentreProfile);
    assert.equal(publicCentreProfile.doctors.length, 0);

    const doctorApproval = await app.inject({
      method: "POST",
      url: `/api/admin/reviews/doctors/${doctorId}`,
      headers: { ...originHeaders, cookie: adminCookie },
      payload: { decision: "approved" },
    });
    assert.equal(doctorApproval.statusCode, 200, doctorApproval.body);
    assert.ok(await getDoctor(database.db, doctorId));

    const serviceApproval = await app.inject({
      method: "POST",
      url: `/api/admin/reviews/services/${serviceId}`,
      headers: { ...originHeaders, cookie: adminCookie },
      payload: { decision: "approved" },
    });
    assert.equal(serviceApproval.statusCode, 200, serviceApproval.body);
    const serviceRejection = await app.inject({
      method: "POST",
      url: `/api/admin/reviews/services/${rejectedServiceId}`,
      headers: { ...originHeaders, cookie: adminCookie },
      payload: { decision: "rejected" },
    });
    assert.equal(serviceRejection.statusCode, 200, serviceRejection.body);
    const publishedCentre = await getDiagnosticCentre(database.db, centre.id);
    assert.ok(publishedCentre?.services.some((service) => service.id === serviceId));
    assert.equal(
      publishedCentre?.services.some(
        (service) => service.id === rejectedServiceId,
      ),
      false,
    );
  } finally {
    if (serviceId) {
      await database.db
        .delete(diagnosticCentreServices)
        .where(eq(diagnosticCentreServices.id, serviceId));
    }
    if (rejectedServiceId) {
      await database.db
        .delete(diagnosticCentreServices)
        .where(eq(diagnosticCentreServices.id, rejectedServiceId));
    }
    if (doctorId) {
      await database.db.delete(doctors).where(eq(doctors.id, doctorId));
    }
    if (partnerId) {
      await database.db
        .delete(partnerAccounts)
        .where(eq(partnerAccounts.id, partnerId));
    }
    if (reviewPartnerId) {
      await database.db
        .delete(partnerAccounts)
        .where(eq(partnerAccounts.id, reviewPartnerId));
    }
    if (newCentrePartnerId) {
      await database.db
        .delete(partnerAccounts)
        .where(eq(partnerAccounts.id, newCentrePartnerId));
    }
    if (adminId) {
      await database.db
        .delete(adminAccounts)
        .where(eq(adminAccounts.id, adminId));
    }
    if (reviewCentreId) {
      await database.db
        .delete(diagnosticCentres)
        .where(eq(diagnosticCentres.id, reviewCentreId));
    }
    if (requestedCentreId) {
      await database.db
        .delete(diagnosticCentres)
        .where(eq(diagnosticCentres.id, requestedCentreId));
    }
    await app.close();
  }
});
