import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, inArray, or } from "drizzle-orm";
import { createApp } from "../../app.js";
import { loadConfig } from "../../config/config.js";
import { createConfiguredDatabase } from "../../db/client.js";
import {
  adminAccounts,
  diagnosticCentres,
  diagnosticCentreServices,
  doctorAccounts,
  doctorCentres,
  doctors,
  doctorSpecialties,
  locations,
  partnerAccounts,
  specialties,
} from "../../db/schema.js";
import { hashPassword } from "../auth/service.js";

type InjectResponse = Awaited<
  ReturnType<ReturnType<typeof createApp>["inject"]>
>;

function sessionCookie(response: InjectResponse, name: string): string {
  const setCookie = response.headers["set-cookie"];
  const headers = Array.isArray(setCookie) ? setCookie : [setCookie];
  const cookie = headers.find((header) => header?.startsWith(`${name}=`));
  assert.ok(cookie, `Expected ${name} session cookie.`);
  return cookie.split(";")[0]!;
}

function assertStatus(
  response: InjectResponse,
  expectedStatus: number,
): void {
  assert.equal(response.statusCode, expectedStatus, response.body);
}

test("doctor-centre association requires approval before patient visibility", async () => {
  const config = loadConfig();
  const database = createConfiguredDatabase(config);
  const app = createApp(config, database);
  const suffix = randomUUID();
  const locationId = randomUUID();
  const specialtyId = randomUUID();
  const doctorId = randomUUID();
  const doctorAccountId = randomUUID();
  const adminId = randomUUID();
  const serviceId = randomUUID();
  const centreIds = [randomUUID(), randomUUID()];
  const partnerAccountIds = [randomUUID(), randomUUID()];
  const emailDomain = "example.test";
  const adminEmail = `admin-${suffix}@${emailDomain}`;
  const doctorEmail = `doctor-${suffix}@${emailDomain}`;
  const partnerEmails = [
    `partner-one-${suffix}@${emailDomain}`,
    `partner-two-${suffix}@${emailDomain}`,
  ];
  const password = `dummy-workflow-${suffix}`;
  const origin = config.webOrigins[0]!;

  try {
    await app.ready();

    await database.db.insert(locations).values({
      id: locationId,
      name: `Dummy Area ${suffix.slice(0, 8)}`,
      slug: `dummy-area-${suffix}`,
      city: "Howrah",
      district: "Howrah",
      state: "West Bengal",
    });
    await database.db.insert(specialties).values({
      id: specialtyId,
      name: `Dummy Specialty ${suffix.slice(0, 8)}`,
      slug: `dummy-specialty-${suffix}`,
    });
    const hashedPassword = await hashPassword(password);
    await database.db.insert(diagnosticCentres).values(
      centreIds.map((id, index) => ({
        id,
        name: `Dummy Centre ${index + 1} ${suffix.slice(0, 8)}`,
        slug: `dummy-centre-${index + 1}-${suffix}`,
        address: `${index + 1} Test Road, Howrah`,
        locationId,
        isActive: true,
        reviewStatus: "approved",
      })),
    );
    await database.db.insert(partnerAccounts).values(
      centreIds.map((centreId, index) => ({
        id: partnerAccountIds[index]!,
        centreId,
        fullName: `Dummy Partner ${index + 1}`,
        email: partnerEmails[index]!,
        passwordHash: hashedPassword,
        status: "approved",
      })),
    );
    await database.db.insert(doctors).values({
      id: doctorId,
      name: `Dummy Doctor ${suffix.slice(0, 8)}`,
      qualification: "MBBS, MD",
      experienceYears: 8,
      reviewStatus: "approved",
      isPublished: true,
      isVerified: true,
    });
    await database.db.insert(doctorAccounts).values({
      id: doctorAccountId,
      doctorId,
      fullName: `Dummy Doctor ${suffix.slice(0, 8)}`,
      email: doctorEmail,
      passwordHash: hashedPassword,
      status: "approved",
    });
    await database.db.insert(doctorSpecialties).values({
      doctorId,
      specialtyId,
    });
    await database.db.insert(diagnosticCentreServices).values({
      id: serviceId,
      centreId: centreIds[0]!,
      name: `Dummy Service ${suffix.slice(0, 8)}`,
      description: "Test service directory entry.",
      pricePaise: 23000,
      isActive: true,
      reviewStatus: "approved",
    });

    const partnerCookies: string[] = [];
    for (const email of partnerEmails) {
      const login = await app.inject({
        method: "POST",
        url: "/api/partner/auth/login",
        headers: { origin, "content-type": "application/json" },
        payload: { email, password },
      });
      assertStatus(login, 200);
      partnerCookies.push(
        sessionCookie(login, "docnet_partner_session"),
      );
    }
    const doctorLogin = await app.inject({
      method: "POST",
      url: "/api/doctor/auth/login",
      headers: { origin, "content-type": "application/json" },
      payload: { email: doctorEmail, password },
    });
    assertStatus(doctorLogin, 200);
    const doctorCookie = sessionCookie(
      doctorLogin,
      "docnet_doctor_session",
    );

    const doctorRequest = await app.inject({
      method: "POST",
      url: "/api/doctor/partner-requests",
      headers: {
        origin,
        cookie: doctorCookie,
        "content-type": "application/json",
      },
      payload: {
        centreId: centreIds[0],
        message: "Dummy doctor-originated request.",
      },
    });
    assertStatus(doctorRequest, 201);

    const partnerInbox = await app.inject({
      method: "GET",
      url: "/api/partner/doctor-requests",
      headers: { cookie: partnerCookies[0]! },
    });
    assertStatus(partnerInbox, 200);
    assert.equal(
      partnerInbox
        .json<{ incoming: Array<{ doctorId: string }> }>()
        .incoming.some((request) => request.doctorId === doctorId),
      true,
    );

    const firstTerms = {
      consultationFeePaise: 75000,
      availableDays: ["Monday", "Wednesday", "Friday"],
      startTime: "09:00",
      endTime: "12:00",
      slotDurationMinutes: 30,
      consultationMode: "in_clinic",
      message: "Dummy terms from the centre.",
    };
    const firstProposal = await app.inject({
      method: "PUT",
      url: `/api/partner/doctor-requests/${doctorId}/proposal`,
      headers: {
        origin,
        cookie: partnerCookies[0]!,
        "content-type": "application/json",
      },
      payload: firstTerms,
    });
    assertStatus(firstProposal, 200);

    const hiddenBeforeApproval = await app.inject({
      method: "GET",
      url: `/api/doctors/${doctorId}`,
    });
    assertStatus(hiddenBeforeApproval, 404);

    const firstApproval = await app.inject({
      method: "POST",
      url: `/api/doctor/partner-requests/${centreIds[0]}/decision`,
      headers: {
        origin,
        cookie: doctorCookie,
        "content-type": "application/json",
      },
      payload: { decision: "approve", reason: null },
    });
    assertStatus(firstApproval, 200);
    assert.equal(firstApproval.json<{ status: string }>().status, "active");

    const partnerInvitationTerms = {
      consultationFeePaise: 90000,
      availableDays: ["Tuesday", "Thursday"],
      startTime: "14:00",
      endTime: "17:00",
      slotDurationMinutes: 30,
      consultationMode: "online",
      message: "Dummy partner-originated invitation.",
    };
    const partnerInvitation = await app.inject({
      method: "POST",
      url: "/api/partner/doctor-requests",
      headers: {
        origin,
        cookie: partnerCookies[1]!,
        "content-type": "application/json",
      },
      payload: { doctorId, ...partnerInvitationTerms },
    });
    assertStatus(partnerInvitation, 201);

    const doctorInbox = await app.inject({
      method: "GET",
      url: "/api/doctor/partner-requests",
      headers: { cookie: doctorCookie },
    });
    assertStatus(doctorInbox, 200);
    assert.equal(
      doctorInbox
        .json<Array<{ centreId: string; associationStatus: string }>>()
        .some(
          (association) =>
            association.centreId === centreIds[1] &&
            association.associationStatus === "pending_doctor_approval",
        ),
      true,
    );

    const secondApproval = await app.inject({
      method: "POST",
      url: `/api/doctor/partner-requests/${centreIds[1]}/decision`,
      headers: {
        origin,
        cookie: doctorCookie,
        "content-type": "application/json",
      },
      payload: { decision: "approve", reason: null },
    });
    assertStatus(secondApproval, 200);

    await database.db.insert(adminAccounts).values({
      id: adminId,
      fullName: `Dummy Admin ${suffix.slice(0, 8)}`,
      email: adminEmail,
      passwordHash: await hashPassword(password),
    });
    const unauthenticatedDirectory = await app.inject({
      method: "GET",
      url: "/api/admin/directory",
    });
    assertStatus(unauthenticatedDirectory, 401);
    const adminLogin = await app.inject({
      method: "POST",
      url: "/api/admin/auth/login",
      headers: { origin, "content-type": "application/json" },
      payload: { email: adminEmail, password },
    });
    assertStatus(adminLogin, 200);
    const adminCookie = sessionCookie(adminLogin, "docnet_admin_session");

    const visibleAfterApprovals = await app.inject({
      method: "GET",
      url: `/api/doctors/${doctorId}`,
    });
    assertStatus(visibleAfterApprovals, 200);
    const visibleDoctor = visibleAfterApprovals.json<{
      centres: Array<{
        id: string;
        consultationFeePaise: number;
        availableDays: string[];
        consultationMode: string;
      }>;
    }>();
    assert.ok(visibleDoctor, "Approved doctor should appear in the directory.");
    assert.equal(visibleDoctor.centres.length, 2);
    assert.deepEqual(
      visibleDoctor.centres.map((centre) => centre.id).sort(),
      [...centreIds].sort(),
    );
    assert.equal(
      visibleDoctor.centres.find((centre) => centre.id === centreIds[0])
        ?.consultationFeePaise,
      firstTerms.consultationFeePaise,
    );
    assert.deepEqual(
      visibleDoctor.centres.find((centre) => centre.id === centreIds[1])
        ?.availableDays,
      partnerInvitationTerms.availableDays,
    );
    assert.equal(
      visibleDoctor.centres.find((centre) => centre.id === centreIds[1])
        ?.consultationMode,
      "online",
    );

    const adminDirectory = await app.inject({
      method: "GET",
      url: "/api/admin/directory",
      headers: { cookie: adminCookie },
    });
    assertStatus(adminDirectory, 200);
    const directory = adminDirectory.json<{
      doctors: Array<{
        id: string;
        activeCentreCount: number;
        totalCentreCount: number;
        bookingCount: null;
        centres: Array<{
          id: string;
          consultationFeePaise: number | null;
          availableDays: string[];
          startTime: string | null;
        }>;
      }>;
      centres: Array<{
        id: string;
        activeDoctorCount: number;
        totalDoctorCount: number;
        activeServiceCount: number;
        totalServiceCount: number;
        bookingCount: null;
        doctors: Array<{
          id: string;
          consultationFeePaise: number | null;
          availableDays: string[];
        }>;
      }>;
      services: Array<{
        id: string;
        centreId: string;
        pricePaise: number | null;
        centreName: string;
      }>;
    }>();
    const adminDoctor = directory.doctors.find((doctor) => doctor.id === doctorId);
    assert.ok(adminDoctor);
    assert.equal(adminDoctor.activeCentreCount, 2);
    assert.equal(adminDoctor.totalCentreCount, 2);
    assert.equal(adminDoctor.bookingCount, null);
    assert.equal(
      adminDoctor.centres.find((centre) => centre.id === centreIds[0])
        ?.consultationFeePaise,
      firstTerms.consultationFeePaise,
    );
    assert.deepEqual(
      adminDoctor.centres.find((centre) => centre.id === centreIds[1])
        ?.availableDays,
      partnerInvitationTerms.availableDays,
    );
    const adminCentre = directory.centres.find(
      (centre) => centre.id === centreIds[0],
    );
    assert.ok(adminCentre);
    assert.equal(adminCentre.activeDoctorCount, 1);
    assert.equal(adminCentre.totalDoctorCount, 1);
    assert.equal(adminCentre.activeServiceCount, 1);
    assert.equal(adminCentre.totalServiceCount, 1);
    assert.equal(adminCentre.bookingCount, null);
    assert.equal(adminCentre.doctors[0]?.id, doctorId);
    assert.equal(
      adminCentre.doctors[0]?.consultationFeePaise,
      firstTerms.consultationFeePaise,
    );
    assert.deepEqual(
      adminCentre.doctors[0]?.availableDays,
      firstTerms.availableDays,
    );
    const adminService = directory.services.find(
      (service) => service.id === serviceId,
    );
    assert.ok(adminService);
    assert.equal(adminService.centreId, centreIds[0]);
    assert.equal(adminService.pricePaise, 23000);
    assert.equal(adminService.centreName, `Dummy Centre 1 ${suffix.slice(0, 8)}`);
  } finally {
    await database.db
      .delete(doctorCentres)
      .where(
        or(
          eq(doctorCentres.doctorId, doctorId),
          inArray(doctorCentres.centreId, centreIds),
        ),
      );
    await database.db
      .delete(doctorSpecialties)
      .where(eq(doctorSpecialties.doctorId, doctorId));
    await database.db
      .delete(diagnosticCentreServices)
      .where(eq(diagnosticCentreServices.id, serviceId));
    await database.db.delete(doctors).where(eq(doctors.id, doctorId));
    await database.db
      .delete(diagnosticCentres)
      .where(inArray(diagnosticCentres.id, centreIds));
    await database.db.delete(locations).where(eq(locations.id, locationId));
    await database.db
      .delete(specialties)
      .where(eq(specialties.id, specialtyId));
    await database.db.delete(adminAccounts).where(eq(adminAccounts.id, adminId));
    await app.close();
  }
});
