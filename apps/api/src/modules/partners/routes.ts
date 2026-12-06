import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, asc, desc, eq, gt, ilike, inArray, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { ApiConfig } from "../../config/config.js";
import type { createDatabase } from "../../db/client.js";
import {
  diagnosticCentreServices,
  diagnosticCentres,
  centreOpeningDays,
  doctorAccounts,
  doctorCentres,
  doctorSpecialties,
  doctors,
  locations,
  partnerAccounts,
  partnerSessions,
  specialties,
  type CentreOpeningHours,
} from "../../db/schema.js";
import {
  createSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  verifyLoginPassword,
} from "../auth/service.js";
import { listDiagnosticCentres } from "../directory/queries.js";
import {
  associationDays,
  formatAssociationTimings,
  validateAssociationProposal,
  type AssociationProposal,
} from "../associations/validation.js";
import {
  createImageKey,
  imageMimeTypes,
  isAllowedImageUrl,
  uploadImage,
  uploadLimitBytes,
} from "../image-storage.js";

type DatabaseResources = ReturnType<typeof createDatabase>;
type PartnerSession = {
  accountId: string;
  centreId: string;
  fullName: string;
  email: string;
  status: string;
  centreName: string;
};

const sessionCookieName = "docnet_partner_session";
const sessionMaxAgeSeconds = 30 * 24 * 60 * 60;

function hasChronologicalOpeningHours(hours: CentreOpeningHours): boolean {
  return centreOpeningDays.every((day) => {
    const schedule = hours[day];
    return (
      schedule.status !== "open" || schedule.opensAt < schedule.closesAt
    );
  });
}
const signupSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["fullName", "email", "password"],
    properties: {
      centreId: { type: "string", format: "uuid" },
      newCentre: {
        type: "object",
        additionalProperties: false,
        required: ["name", "address", "locationId", "phoneNumbers"],
        properties: {
          name: { type: "string", minLength: 2, maxLength: 180 },
          address: { type: "string", minLength: 5, maxLength: 300 },
          locationId: { type: "string", format: "uuid" },
          phoneNumbers: {
            type: "array",
            maxItems: 5,
            items: { type: "string", minLength: 8, maxLength: 20 },
          },
        },
      },
      fullName: { type: "string", minLength: 2, maxLength: 120 },
      email: { type: "string", format: "email", maxLength: 254 },
      password: { type: "string", minLength: 12, maxLength: 128 },
    },
    allOf: [
      {
        oneOf: [
          {
            required: ["centreId"],
            not: { required: ["newCentre"] },
          },
          {
            required: ["newCentre"],
            not: { required: ["centreId"] },
          },
        ],
      },
    ],
  },
} as const;

const loginSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["email", "password"],
    properties: {
      email: { type: "string", format: "email", maxLength: 254 },
      password: { type: "string", minLength: 1, maxLength: 128 },
    },
  },
} as const;

const openingHoursDaySchema = {
  type: "object",
  additionalProperties: false,
  required: ["status"],
  properties: {
    status: { enum: ["unknown", "closed", "open"] },
    opensAt: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
    closesAt: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
  },
  allOf: [
    {
      if: { properties: { status: { const: "open" } }, required: ["status"] },
      then: { required: ["opensAt", "closesAt"] },
    },
    {
      if: {
        properties: { status: { enum: ["unknown", "closed"] } },
        required: ["status"],
      },
      then: {
        not: {
          anyOf: [{ required: ["opensAt"] }, { required: ["closesAt"] }],
        },
      },
    },
  ],
} as const;

const openingHoursSchema = {
  type: "object",
  additionalProperties: false,
  required: centreOpeningDays,
  properties: Object.fromEntries(
    centreOpeningDays.map((day) => [day, openingHoursDaySchema]),
  ),
} as const;

const centreUpdateSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name", "address", "phoneNumbers", "imageUrl", "openingHours"],
    properties: {
      name: { type: "string", minLength: 2, maxLength: 180 },
      address: { type: "string", minLength: 5, maxLength: 300 },
      phoneNumbers: {
        type: "array",
        maxItems: 5,
        items: { type: "string", minLength: 8, maxLength: 20 },
      },
      imageUrl: { type: ["string", "null"], maxLength: 2048 },
      openingHours: openingHoursSchema,
    },
  },
} as const;

const doctorSearchSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      q: { type: "string", maxLength: 120 },
      specialty: { type: "string", maxLength: 120 },
      limit: { type: "integer", minimum: 1, maximum: 50 },
      offset: { type: "integer", minimum: 0, maximum: 1000000 },
    },
  },
} as const;

const proposalSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: [
      "consultationFeePaise",
      "availableDays",
      "startTime",
      "endTime",
      "slotDurationMinutes",
      "consultationMode",
      "message",
    ],
    properties: {
      consultationFeePaise: {
        type: "integer",
        minimum: 0,
        maximum: 500000000,
      },
      availableDays: {
        type: "array",
        minItems: 1,
        uniqueItems: true,
        items: { type: "string", enum: associationDays },
      },
      startTime: {
        type: "string",
        pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$",
      },
      endTime: {
        type: "string",
        pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$",
      },
      slotDurationMinutes: { type: "integer", minimum: 5, maximum: 240 },
      consultationMode: { type: "string", enum: ["in_clinic", "online"] },
      message: { type: ["string", "null"], maxLength: 500 },
    },
  },
} as const;

const doctorAssociationRequestSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: [
      "doctorId",
      "consultationFeePaise",
      "availableDays",
      "startTime",
      "endTime",
      "slotDurationMinutes",
      "consultationMode",
      "message",
    ],
    properties: {
      doctorId: { type: "string", format: "uuid" },
      ...proposalSchema.body.properties,
    },
  },
} as const;

const rejectRequestSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["reason"],
    properties: { reason: { type: ["string", "null"], maxLength: 500 } },
  },
} as const;

const serviceSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name", "description", "pricePaise", "imageUrl"],
    properties: {
      name: { type: "string", minLength: 2, maxLength: 160 },
      description: { type: ["string", "null"], maxLength: 500 },
      pricePaise: { type: ["integer", "null"], minimum: 0 },
      imageUrl: { type: ["string", "null"], maxLength: 2048 },
    },
  },
} as const;

const idParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: { id: { type: "string", format: "uuid" } },
} as const;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

function requireTrustedOrigin(config: ApiConfig) {
  return async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void | FastifyReply> => {
    const origin = request.headers.origin;
    if (!origin || !config.webOrigins.includes(origin)) {
      return reply.code(403).send({ error: "Untrusted request origin." });
    }
  };
}

function setSessionCookie(
  reply: FastifyReply,
  token: string,
  config: ApiConfig,
): void {
  reply.setCookie(sessionCookieName, token, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: sessionMaxAgeSeconds,
  });
}

function clearSessionCookie(reply: FastifyReply, config: ApiConfig): void {
  reply.clearCookie(sessionCookieName, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "lax",
    path: "/",
  });
}

async function findPartnerSession(
  database: DatabaseResources,
  token: string,
): Promise<PartnerSession | null> {
  const [account] = await database.db
    .select({
      accountId: partnerAccounts.id,
      centreId: partnerAccounts.centreId,
      fullName: partnerAccounts.fullName,
      email: partnerAccounts.email,
      status: partnerAccounts.status,
      centreName: diagnosticCentres.name,
    })
    .from(partnerSessions)
    .innerJoin(
      partnerAccounts,
      eq(partnerSessions.partnerAccountId, partnerAccounts.id),
    )
    .innerJoin(
      diagnosticCentres,
      eq(partnerAccounts.centreId, diagnosticCentres.id),
    )
    .where(
      and(
        eq(partnerSessions.tokenHash, hashSessionToken(token)),
        gt(partnerSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return account ?? null;
}

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 140);
}

function toPartnerDashboard(
  database: DatabaseResources,
  partner: PartnerSession,
) {
  return database.db
    .select({
      id: diagnosticCentres.id,
      name: diagnosticCentres.name,
      address: diagnosticCentres.address,
      openingHours: diagnosticCentres.openingHours,
      phoneNumbers: diagnosticCentres.phoneNumbers,
      imageUrl: diagnosticCentres.imageUrl,
      isActive: diagnosticCentres.isActive,
      locationId: locations.id,
      locationName: locations.name,
      city: locations.city,
      state: locations.state,
    })
    .from(diagnosticCentres)
    .innerJoin(locations, eq(diagnosticCentres.locationId, locations.id))
    .where(eq(diagnosticCentres.id, partner.centreId))
    .limit(1);
}

async function loadPartnerAssociationRequests(
  database: DatabaseResources,
  centreId: string,
) {
  const rows = await database.db
    .select({
      doctorId: doctors.id,
      name: doctors.name,
      qualification: doctors.qualification,
      experienceYears: doctors.experienceYears,
      imageUrl: doctors.imageUrl,
      isVerified: doctors.isVerified,
      associationStatus: doctorCentres.associationStatus,
      initiatedBy: doctorCentres.initiatedBy,
      consultationFeePaise: doctorCentres.consultationFeePaise,
      availableDays: doctorCentres.availableDays,
      startTime: doctorCentres.startTime,
      endTime: doctorCentres.endTime,
      slotDurationMinutes: doctorCentres.slotDurationMinutes,
      consultationMode: doctorCentres.consultationMode,
      message: doctorCentres.message,
      proposalStatus: doctorCentres.proposalStatus,
      proposedFeePaise: doctorCentres.proposedFeePaise,
      proposedAvailableDays: doctorCentres.proposedAvailableDays,
      proposedStartTime: doctorCentres.proposedStartTime,
      proposedEndTime: doctorCentres.proposedEndTime,
      proposedSlotDurationMinutes: doctorCentres.proposedSlotDurationMinutes,
      proposedConsultationMode: doctorCentres.proposedConsultationMode,
      proposedMessage: doctorCentres.proposedMessage,
      createdAt: doctorCentres.createdAt,
      updatedAt: doctorCentres.updatedAt,
      specialtyId: specialties.id,
      specialtyName: specialties.name,
    })
    .from(doctorCentres)
    .innerJoin(doctors, eq(doctorCentres.doctorId, doctors.id))
    .leftJoin(doctorSpecialties, eq(doctorSpecialties.doctorId, doctors.id))
    .leftJoin(specialties, eq(doctorSpecialties.specialtyId, specialties.id))
    .where(
      and(
        eq(doctorCentres.centreId, centreId),
        inArray(doctorCentres.associationStatus, [
          "pending_partner_review",
          "pending_doctor_approval",
          "active",
          "rejected",
          "cancelled",
        ]),
      ),
    )
    .orderBy(desc(doctorCentres.updatedAt), asc(doctors.name));

  const requests = new Map<
    string,
    {
      doctorId: string;
      name: string;
      qualification: string | null;
      experienceYears: number | null;
      imageUrl: string | null;
      isVerified: boolean;
      associationStatus: string;
      initiatedBy: string;
      consultationFeePaise: number | null;
      availableDays: string[];
      startTime: string | null;
      endTime: string | null;
      slotDurationMinutes: number | null;
      consultationMode: string | null;
      message: string | null;
      proposalStatus: string | null;
      proposedFeePaise: number | null;
      proposedAvailableDays: string[];
      proposedStartTime: string | null;
      proposedEndTime: string | null;
      proposedSlotDurationMinutes: number | null;
      proposedConsultationMode: string | null;
      proposedMessage: string | null;
      createdAt: Date;
      updatedAt: Date;
      specialties: Array<{ id: string; name: string }>;
    }
  >();

  for (const row of rows) {
    let request = requests.get(row.doctorId);
    if (!request) {
      request = {
        doctorId: row.doctorId,
        name: row.name,
        qualification: row.qualification,
        experienceYears: row.experienceYears,
        imageUrl: row.imageUrl,
        isVerified: row.isVerified,
        associationStatus: row.associationStatus,
        initiatedBy: row.initiatedBy,
        consultationFeePaise: row.consultationFeePaise,
        availableDays: row.availableDays,
        startTime: row.startTime,
        endTime: row.endTime,
        slotDurationMinutes: row.slotDurationMinutes,
        consultationMode: row.consultationMode,
        message: row.message,
        proposalStatus: row.proposalStatus,
        proposedFeePaise: row.proposedFeePaise,
        proposedAvailableDays: row.proposedAvailableDays,
        proposedStartTime: row.proposedStartTime,
        proposedEndTime: row.proposedEndTime,
        proposedSlotDurationMinutes: row.proposedSlotDurationMinutes,
        proposedConsultationMode: row.proposedConsultationMode,
        proposedMessage: row.proposedMessage,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        specialties: [],
      };
      requests.set(row.doctorId, request);
    }
    if (
      row.specialtyId &&
      row.specialtyName &&
      !request.specialties.some(({ id }) => id === row.specialtyId)
    ) {
      request.specialties.push({
        id: row.specialtyId,
        name: row.specialtyName,
      });
    }
  }
  return [...requests.values()];
}

export function registerPartnerRoutes(
  app: FastifyInstance,
  config: ApiConfig,
  database: DatabaseResources,
): void {
  const requireOrigin = requireTrustedOrigin(config);

  app.get("/api/partner/centres", async () => {
    const result = await listDiagnosticCentres(database.db, {
      limit: 50,
      offset: 0,
    });
    return result.data.map(({ id, name, location }) => ({
      id,
      name,
      location: `${location.name}, ${location.city}`,
    }));
  });

  app.get("/api/partner/locations", async () =>
    database.db
      .select({
        id: locations.id,
        name: locations.name,
        slug: locations.slug,
        city: locations.city,
        district: locations.district,
        state: locations.state,
      })
      .from(locations)
      .orderBy(asc(locations.name)),
  );

  app.post<{
    Body: {
      centreId?: string;
      newCentre?: {
        name: string;
        address: string;
        locationId: string;
        phoneNumbers: string[];
      };
      fullName: string;
      email: string;
      password: string;
    };
  }>(
    "/api/partner/auth/request-access",
    {
      schema: signupSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 5, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      let existingCentreId: string | null = null;
      let newCentreLocation:
        | { id: string; slug: string }
        | undefined;

      if (request.body.centreId) {
        const [centre] = await database.db
          .select({ id: diagnosticCentres.id })
          .from(diagnosticCentres)
          .where(
            and(
              eq(diagnosticCentres.id, request.body.centreId),
              eq(diagnosticCentres.isActive, true),
            ),
          )
          .limit(1);
        if (!centre) {
          return reply.code(404).send({
            error: "Select a listed diagnostic centre to request access.",
          });
        }
        existingCentreId = centre.id;
      } else if (request.body.newCentre) {
        [newCentreLocation] = await database.db
          .select({ id: locations.id, slug: locations.slug })
          .from(locations)
          .where(eq(locations.id, request.body.newCentre.locationId))
          .limit(1);
        if (!newCentreLocation) {
          return reply.code(404).send({
            error: "Select a valid DocNet service area for the new centre.",
          });
        }
      } else {
        return reply.code(400).send({
          error: "Choose an existing centre or submit a new centre.",
        });
      }

      const passwordHash = await hashPassword(request.body.password);
      const token = createSessionToken();
      try {
        const result = await database.db.transaction(async (tx) => {
          let centreId: string;
          let centreName: string;
          if (request.body.newCentre && newCentreLocation) {
            const name = request.body.newCentre.name.trim();
            const slug = `${slugify(`${name}-${newCentreLocation.slug}`).slice(0, 185)}-${randomUUID().slice(0, 8)}`;
            const [createdCentre] = await tx
              .insert(diagnosticCentres)
              .values({
                name,
                slug,
                address: request.body.newCentre.address.trim(),
                phoneNumbers: request.body.newCentre.phoneNumbers.map((phone) =>
                  phone.trim(),
                ),
                locationId: newCentreLocation.id,
                isActive: false,
                reviewStatus: "pending",
                sourceNote: "New centre submitted by partner; pending DocNet review.",
              })
              .returning({
                id: diagnosticCentres.id,
                name: diagnosticCentres.name,
              });
            if (!createdCentre) {
              throw new Error("New diagnostic centre was not created.");
            }
            centreId = createdCentre.id;
            centreName = createdCentre.name;
          } else if (existingCentreId) {
            const [existingCentre] = await tx
              .select({
                id: diagnosticCentres.id,
                name: diagnosticCentres.name,
              })
              .from(diagnosticCentres)
              .where(eq(diagnosticCentres.id, existingCentreId))
              .limit(1);
            if (!existingCentre) {
              throw new Error("Selected diagnostic centre is no longer available.");
            }
            centreId = existingCentre.id;
            centreName = existingCentre.name;
          } else {
            throw new Error("Choose an existing centre or submit a new centre.");
          }

          const [created] = await tx
            .insert(partnerAccounts)
            .values({
              centreId,
              fullName: request.body.fullName.trim(),
              email,
              passwordHash,
            })
            .returning({
              id: partnerAccounts.id,
              fullName: partnerAccounts.fullName,
              email: partnerAccounts.email,
              status: partnerAccounts.status,
              centreId: partnerAccounts.centreId,
            });
          if (!created) throw new Error("Partner access request was not created.");
          await tx.insert(partnerSessions).values({
            partnerAccountId: created.id,
            tokenHash: hashSessionToken(token),
            expiresAt: new Date(Date.now() + sessionMaxAgeSeconds * 1000),
          });
          return { ...created, centreName };
        });
        setSessionCookie(reply, token, config);
        return reply.code(201).send({
          account: result,
          message: request.body.newCentre
            ? "Your new centre and partner access request are pending DocNet review."
            : "Your centre access request is pending DocNet review.",
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          return reply.code(409).send({
            error: "An account with this email already exists.",
          });
        }
        throw error;
      }
    },
  );

  app.post<{ Body: { email: string; password: string } }>(
    "/api/partner/auth/login",
    {
      schema: loginSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const [account] = await database.db
        .select({
          id: partnerAccounts.id,
          fullName: partnerAccounts.fullName,
          email: partnerAccounts.email,
          status: partnerAccounts.status,
          centreId: partnerAccounts.centreId,
          passwordHash: partnerAccounts.passwordHash,
        })
        .from(partnerAccounts)
        .where(eq(partnerAccounts.email, email))
        .limit(1);
      if (!(await verifyLoginPassword(request.body.password, account?.passwordHash ?? null))) {
        return reply.code(401).send({ error: "Email or password is incorrect." });
      }

      const token = createSessionToken();
      await database.db.insert(partnerSessions).values({
        partnerAccountId: account!.id,
        tokenHash: hashSessionToken(token),
        expiresAt: new Date(Date.now() + sessionMaxAgeSeconds * 1000),
      });
      setSessionCookie(reply, token, config);
      return {
        account: {
          id: account!.id,
          centreId: account!.centreId,
          fullName: account!.fullName,
          email: account!.email,
          status: account!.status,
        },
      };
    },
  );

  app.get("/api/partner/auth/me", async (request, reply) => {
    const token = request.cookies[sessionCookieName];
    if (!token) return reply.code(401).send({ error: "Sign in required." });
    const partner = await findPartnerSession(database, token);
    if (!partner) return reply.code(401).send({ error: "Session expired." });
    return { account: partner };
  });

  app.post(
    "/api/partner/auth/logout",
    { preHandler: requireOrigin },
    async (request, reply) => {
      const token = request.cookies[sessionCookieName];
      if (token) {
        await database.db
          .delete(partnerSessions)
          .where(eq(partnerSessions.tokenHash, hashSessionToken(token)));
      }
      clearSessionCookie(reply, config);
      return reply.code(204).send();
    },
  );

  app.get("/api/partner/dashboard", async (request, reply) => {
    const token = request.cookies[sessionCookieName];
    if (!token) return reply.code(401).send({ error: "Sign in required." });
    const partner = await findPartnerSession(database, token);
    if (!partner) return reply.code(401).send({ error: "Session expired." });
    if (partner.status !== "approved") {
      return reply.code(403).send({
        error: "Your centre account is waiting for DocNet approval.",
        status: partner.status,
      });
    }

    const [centreRows, doctorRows, serviceRows] = await Promise.all([
      toPartnerDashboard(database, partner),
      database.db
        .select({
          id: doctors.id,
          name: doctors.name,
          qualification: doctors.qualification,
          experienceYears: doctors.experienceYears,
          imageUrl: doctors.imageUrl,
          isPublished: doctors.isPublished,
          createdByPartnerAccountId: doctors.createdByPartnerAccountId,
          consultationFeePaise: doctorCentres.consultationFeePaise,
          timings: doctorCentres.timings,
          centreActive: doctorCentres.isActive,
          associationStatus: doctorCentres.associationStatus,
          availableDays: doctorCentres.availableDays,
          startTime: doctorCentres.startTime,
          endTime: doctorCentres.endTime,
          slotDurationMinutes: doctorCentres.slotDurationMinutes,
          consultationMode: doctorCentres.consultationMode,
          specialtyId: specialties.id,
          specialtyName: specialties.name,
        })
        .from(doctorCentres)
        .innerJoin(doctors, eq(doctorCentres.doctorId, doctors.id))
        .leftJoin(
          doctorSpecialties,
          eq(doctorSpecialties.doctorId, doctors.id),
        )
        .leftJoin(
          specialties,
          eq(doctorSpecialties.specialtyId, specialties.id),
        )
        .where(
          and(
            eq(doctorCentres.centreId, partner.centreId),
            eq(doctorCentres.associationStatus, "active"),
            eq(doctorCentres.isActive, true),
            eq(doctors.isPublished, true),
            eq(doctors.isVerified, true),
          ),
        )
        .orderBy(asc(doctors.name)),
      database.db
        .select()
        .from(diagnosticCentreServices)
        .where(eq(diagnosticCentreServices.centreId, partner.centreId))
        .orderBy(asc(diagnosticCentreServices.name)),
    ]);

    const doctorMap = new Map<string, {
      id: string;
      name: string;
      qualification: string | null;
      experienceYears: number | null;
      imageUrl: string | null;
      isPublished: boolean;
      isOwned: boolean;
      consultationFeePaise: number | null;
      timings: string | null;
      centreActive: boolean;
      associationStatus: string;
      availableDays: string[];
      startTime: string | null;
      endTime: string | null;
      slotDurationMinutes: number | null;
      consultationMode: string | null;
      specialties: Array<{ id: string; name: string }>;
    }>();
    for (const row of doctorRows) {
      let doctor = doctorMap.get(row.id);
      if (!doctor) {
        doctor = {
          id: row.id,
          name: row.name,
          qualification: row.qualification,
          experienceYears: row.experienceYears,
          imageUrl: row.imageUrl,
          isPublished: row.isPublished,
          isOwned: row.createdByPartnerAccountId === partner.accountId,
          consultationFeePaise: row.consultationFeePaise,
          timings: row.timings,
          centreActive: row.centreActive,
          associationStatus: row.associationStatus,
          availableDays: row.availableDays,
          startTime: row.startTime,
          endTime: row.endTime,
          slotDurationMinutes: row.slotDurationMinutes,
          consultationMode: row.consultationMode,
          specialties: [],
        };
        doctorMap.set(row.id, doctor);
      }
      if (
        row.specialtyId &&
        row.specialtyName &&
        !doctor.specialties.some((specialty) => specialty.id === row.specialtyId)
      ) {
        doctor.specialties.push({
          id: row.specialtyId,
          name: row.specialtyName,
        });
      }
    }

    return {
      account: {
        id: partner.accountId,
        fullName: partner.fullName,
        email: partner.email,
      },
      centre: centreRows[0] ?? null,
      doctors: [...doctorMap.values()],
      services: serviceRows,
    };
  });

  app.get<{
    Querystring: { q?: string; specialty?: string; limit?: number; offset?: number };
  }>(
    "/api/partner/doctors/search",
    { schema: doctorSearchSchema },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      const filters = [
        eq(doctorAccounts.status, "approved"),
        eq(doctors.isPublished, true),
        eq(doctors.isVerified, true),
        eq(doctors.reviewStatus, "approved"),
      ];
      const query = request.query.q?.trim();
      if (query) {
        const pattern = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
        filters.push(
          or(
            ilike(doctors.name, pattern),
            ilike(doctors.qualification, pattern),
            ilike(specialties.name, pattern),
          )!,
        );
      }
      const specialty = request.query.specialty?.trim();
      if (specialty) {
        const pattern = `%${specialty.replace(/[\\%_]/g, "\\$&")}%`;
        filters.push(
          or(
            ilike(specialties.name, pattern),
            eq(specialties.slug, slugify(specialty)),
          )!,
        );
      }
      const limit = request.query.limit ?? 20;
      const offset = request.query.offset ?? 0;
      const rows = await database.db
        .select({
          id: doctors.id,
          name: doctors.name,
          qualification: doctors.qualification,
          experienceYears: doctors.experienceYears,
          imageUrl: doctors.imageUrl,
          specialtyId: specialties.id,
          specialtyName: specialties.name,
          associationStatus: doctorCentres.associationStatus,
        })
        .from(doctorAccounts)
        .innerJoin(doctors, eq(doctorAccounts.doctorId, doctors.id))
        .leftJoin(doctorSpecialties, eq(doctorSpecialties.doctorId, doctors.id))
        .leftJoin(specialties, eq(doctorSpecialties.specialtyId, specialties.id))
        .leftJoin(
          doctorCentres,
          and(
            eq(doctorCentres.doctorId, doctors.id),
            eq(doctorCentres.centreId, partner.centreId),
          ),
        )
        .where(and(...filters))
        .orderBy(asc(doctors.name), asc(doctors.id))
        .limit(limit + 1)
        .offset(offset);

      const hasMore = rows.length > limit;
      const candidates = new Map<
        string,
        {
          id: string;
          name: string;
          qualification: string | null;
          experienceYears: number | null;
          imageUrl: string | null;
          associationStatus: string | null;
          specialties: Array<{ id: string; name: string }>;
        }
      >();
      for (const row of rows.slice(0, limit)) {
        let doctor = candidates.get(row.id);
        if (!doctor) {
          doctor = {
            id: row.id,
            name: row.name,
            qualification: row.qualification,
            experienceYears: row.experienceYears,
            imageUrl: row.imageUrl,
            associationStatus: row.associationStatus,
            specialties: [],
          };
          candidates.set(row.id, doctor);
        }
        if (
          row.specialtyId &&
          row.specialtyName &&
          !doctor.specialties.some(({ id }) => id === row.specialtyId)
        ) {
          doctor.specialties.push({
            id: row.specialtyId,
            name: row.specialtyName,
          });
        }
      }
      return {
        data: [...candidates.values()],
        pagination: {
          limit,
          offset,
          hasMore,
        },
      };
    },
  );

  app.get("/api/partner/doctor-requests", async (request, reply) => {
    const partner = await requireApprovedPartner(request, reply, database);
    if (!partner) return;
    const all = await loadPartnerAssociationRequests(
      database,
      partner.centreId,
    );
    return {
      incoming: all.filter(
        (association) =>
          association.associationStatus === "pending_partner_review" &&
          association.initiatedBy === "doctor",
      ),
      sent: all.filter(
        (association) =>
          association.associationStatus === "pending_doctor_approval" ||
          association.proposalStatus === "pending_doctor_approval" ||
          association.associationStatus === "rejected",
      ),
    };
  });

  app.post<{
    Body: {
      doctorId: string;
    } & AssociationProposal;
  }>(
    "/api/partner/doctor-requests",
    {
      schema: doctorAssociationRequestSchema,
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      const proposal = request.body;
      const invalid = validateAssociationProposal(proposal);
      if (invalid) return reply.code(400).send({ error: invalid });

      const [centre] = await database.db
        .select({ id: diagnosticCentres.id })
        .from(diagnosticCentres)
        .where(
          and(
            eq(diagnosticCentres.id, partner.centreId),
            eq(diagnosticCentres.isActive, true),
            eq(diagnosticCentres.reviewStatus, "approved"),
          ),
        )
        .limit(1);
      if (!centre) {
        return reply.code(403).send({
          error: "Your centre must be active and approved before inviting doctors.",
        });
      }
      const [doctor] = await database.db
        .select({ id: doctors.id })
        .from(doctors)
        .innerJoin(doctorAccounts, eq(doctorAccounts.doctorId, doctors.id))
        .where(
          and(
            eq(doctors.id, proposal.doctorId),
            eq(doctorAccounts.status, "approved"),
            eq(doctors.reviewStatus, "approved"),
            eq(doctors.isPublished, true),
            eq(doctors.isVerified, true),
          ),
        )
        .limit(1);
      if (!doctor) {
        return reply.code(404).send({
          error: "Approved DocNet doctor profile not found.",
        });
      }

      try {
        const association = await database.db.transaction(async (tx) => {
          const [existing] = await tx
            .select({
              associationStatus: doctorCentres.associationStatus,
            })
            .from(doctorCentres)
            .where(
              and(
                eq(doctorCentres.doctorId, proposal.doctorId),
                eq(doctorCentres.centreId, partner.centreId),
              ),
            )
            .for("update")
            .limit(1);
          if (
            existing &&
            !["rejected", "cancelled"].includes(existing.associationStatus)
          ) {
            return null;
          }
          const values = {
            associationStatus: "pending_doctor_approval",
            initiatedBy: "partner",
            consultationFeePaise: null,
            availableDays: [],
            startTime: null,
            endTime: null,
            slotDurationMinutes: null,
            consultationMode: null,
            timings: null,
            message: null,
            proposalStatus: null,
            proposedFeePaise: proposal.consultationFeePaise,
            proposedAvailableDays: proposal.availableDays,
            proposedStartTime: proposal.startTime,
            proposedEndTime: proposal.endTime,
            proposedSlotDurationMinutes: proposal.slotDurationMinutes,
            proposedConsultationMode: proposal.consultationMode,
            proposedMessage: proposal.message?.trim() || null,
            partnerReviewedAt: new Date(),
            doctorApprovedAt: null,
            rejectedAt: null,
            rejectionReason: null,
            isActive: false,
            updatedAt: new Date(),
          };
          if (existing) {
            const [updated] = await tx
              .update(doctorCentres)
              .set(values)
              .where(
                and(
                  eq(doctorCentres.doctorId, proposal.doctorId),
                  eq(doctorCentres.centreId, partner.centreId),
                  inArray(doctorCentres.associationStatus, [
                    "rejected",
                    "cancelled",
                  ]),
                ),
              )
              .returning({ doctorId: doctorCentres.doctorId });
            return updated ?? null;
          }
          const [created] = await tx
            .insert(doctorCentres)
            .values({
              doctorId: proposal.doctorId,
              centreId: partner.centreId,
              ...values,
            })
            .returning({ doctorId: doctorCentres.doctorId });
          return created ?? null;
        });
        if (!association) {
          return reply.code(409).send({
            error: "An active or pending association already exists.",
          });
        }
      } catch (error) {
        if (isUniqueViolation(error)) {
          return reply.code(409).send({
            error: "An active or pending association already exists.",
          });
        }
        throw error;
      }
      return reply.code(201).send({ status: "pending_doctor_approval" });
    },
  );

  app.put<{
    Params: { doctorId: string };
    Body: AssociationProposal;
  }>(
    "/api/partner/doctor-requests/:doctorId/proposal",
    {
      schema: { params: { ...idParamsSchema, required: ["doctorId"], properties: { doctorId: { type: "string", format: "uuid" } } }, ...proposalSchema },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      const invalid = validateAssociationProposal(request.body);
      if (invalid) return reply.code(400).send({ error: invalid });
      const proposal = request.body;
      const updated = await database.db.transaction(async (tx) => {
        const proposalValues = {
          proposedFeePaise: proposal.consultationFeePaise,
          proposedAvailableDays: proposal.availableDays,
          proposedStartTime: proposal.startTime,
          proposedEndTime: proposal.endTime,
          proposedSlotDurationMinutes: proposal.slotDurationMinutes,
          proposedConsultationMode: proposal.consultationMode,
          proposedMessage: proposal.message?.trim() || null,
          partnerReviewedAt: new Date(),
          rejectedAt: null,
          rejectionReason: null,
          updatedAt: new Date(),
        };
        const [active] = await tx
          .update(doctorCentres)
          .set({
            ...proposalValues,
            proposalStatus: "pending_doctor_approval",
          })
          .where(
            and(
              eq(doctorCentres.doctorId, request.params.doctorId),
              eq(doctorCentres.centreId, partner.centreId),
              eq(doctorCentres.associationStatus, "active"),
            ),
          )
          .returning({ doctorId: doctorCentres.doctorId });
        if (active) return active;
        const [pending] = await tx
          .update(doctorCentres)
          .set({
            ...proposalValues,
            associationStatus: "pending_doctor_approval",
            proposalStatus: null,
            isActive: false,
            doctorApprovedAt: null,
          })
          .where(
            and(
              eq(doctorCentres.doctorId, request.params.doctorId),
              eq(doctorCentres.centreId, partner.centreId),
              inArray(doctorCentres.associationStatus, [
                "pending_partner_review",
                "pending_doctor_approval",
              ]),
            ),
          )
          .returning({ doctorId: doctorCentres.doctorId });
        return pending ?? null;
      });
      if (!updated) {
        return reply.code(409).send({
          error: "This association is no longer awaiting a proposal.",
        });
      }
      return { status: "pending_doctor_approval" };
    },
  );

  app.post<{
    Params: { doctorId: string };
    Body: { reason: string | null };
  }>(
    "/api/partner/doctor-requests/:doctorId/reject",
    {
      schema: {
        params: {
          type: "object",
          additionalProperties: false,
          required: ["doctorId"],
          properties: { doctorId: { type: "string", format: "uuid" } },
        },
        ...rejectRequestSchema,
      },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      const [rejected] = await database.db
        .update(doctorCentres)
        .set({
          associationStatus: "rejected",
          isActive: false,
          rejectedAt: new Date(),
          rejectionReason: request.body.reason?.trim() || null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(doctorCentres.doctorId, request.params.doctorId),
            eq(doctorCentres.centreId, partner.centreId),
            eq(doctorCentres.associationStatus, "pending_partner_review"),
            eq(doctorCentres.initiatedBy, "doctor"),
          ),
        )
        .returning({ doctorId: doctorCentres.doctorId });
      if (!rejected) {
        return reply.code(409).send({
          error: "This request is no longer awaiting partner review.",
        });
      }
      return { status: "rejected" };
    },
  );

  app.put<{
    Body: {
      name: string;
      address: string;
      phoneNumbers: string[];
      imageUrl: string | null;
      openingHours: CentreOpeningHours;
    };
  }>(
    "/api/partner/centre",
    { schema: centreUpdateSchema, preHandler: requireOrigin },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      let preserveExistingImageUrl = false;
      if (!isAllowedImageUrl(request.body.imageUrl)) {
        const [currentCentre] = await database.db
          .select({ imageUrl: diagnosticCentres.imageUrl })
          .from(diagnosticCentres)
          .where(eq(diagnosticCentres.id, partner.centreId))
          .limit(1);
        preserveExistingImageUrl =
          currentCentre?.imageUrl === request.body.imageUrl;
        if (!preserveExistingImageUrl) {
          return reply.code(400).send({
            error: "Centre image URL must use HTTPS.",
          });
        }
      }
      if (!hasChronologicalOpeningHours(request.body.openingHours)) {
        return reply.code(400).send({
          error: "Closing time must be after opening time for each open day.",
        });
      }
      await database.db
        .update(diagnosticCentres)
        .set({
          name: request.body.name.trim(),
          address: request.body.address.trim(),
          phoneNumbers: request.body.phoneNumbers.map((phone) => phone.trim()),
          ...(preserveExistingImageUrl
            ? {}
            : { imageUrl: request.body.imageUrl }),
          openingHours: request.body.openingHours,
          isActive: false,
          reviewStatus: "pending",
          sourceNote: "Partner profile changes pending DocNet review.",
          updatedAt: new Date(),
        })
        .where(eq(diagnosticCentres.id, partner.centreId));
      return { status: "pending_review" };
    },
  );

  app.post(
    "/api/partner/doctors",
    { preHandler: requireOrigin },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      return reply.code(410).send({
        error: "Direct doctor creation is disabled. Find an approved DocNet doctor and send an association request.",
      });
    },
  );

  app.put<{ Params: { id: string } }>(
    "/api/partner/doctors/:id",
    {
      schema: { params: idParamsSchema },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      return reply.code(410).send({
        error: "Doctor profile edits are managed by the doctor. Submit association terms for doctor approval instead.",
      });
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/partner/doctors/:id",
    { schema: { params: idParamsSchema }, preHandler: requireOrigin },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      const removed = await database.db
        .update(doctorCentres)
        .set({
          associationStatus: "cancelled",
          isActive: false,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(doctorCentres.doctorId, request.params.id),
            eq(doctorCentres.centreId, partner.centreId),
            inArray(doctorCentres.associationStatus, [
              "pending_partner_review",
              "pending_doctor_approval",
              "active",
            ]),
          ),
        )
        .returning({ doctorId: doctorCentres.doctorId });
      if (removed.length === 0) {
        return reply.code(404).send({ error: "Doctor listing not found." });
      }
      return reply.code(204).send();
    },
  );

  app.post<{ Body: { name: string; description: string | null; pricePaise: number | null; imageUrl: string | null } }>(
    "/api/partner/services",
    { schema: serviceSchema, preHandler: requireOrigin },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      if (!isAllowedImageUrl(request.body.imageUrl)) {
        return reply.code(400).send({
          error: "Service image URL must use HTTPS.",
        });
      }
      const [service] = await database.db
        .insert(diagnosticCentreServices)
        .values({
          centreId: partner.centreId,
          name: request.body.name.trim(),
          description: request.body.description?.trim() || null,
          pricePaise: request.body.pricePaise,
          imageUrl: request.body.imageUrl,
          isActive: false,
          reviewStatus: "pending",
        })
        .returning({ id: diagnosticCentreServices.id });
      if (!service) throw new Error("Could not create service listing.");
      return reply.code(201).send({
        serviceId: service.id,
        status: "pending_review",
      });
    },
  );

  app.put<{
    Params: { id: string };
    Body: { name: string; description: string | null; pricePaise: number | null; imageUrl: string | null };
  }>(
    "/api/partner/services/:id",
    {
      schema: { params: idParamsSchema, ...serviceSchema },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      if (!isAllowedImageUrl(request.body.imageUrl)) {
        return reply.code(400).send({
          error: "Service image URL must use HTTPS.",
        });
      }
      const [service] = await database.db
        .update(diagnosticCentreServices)
        .set({
          name: request.body.name.trim(),
          description: request.body.description?.trim() || null,
          pricePaise: request.body.pricePaise,
          imageUrl: request.body.imageUrl,
          isActive: false,
          reviewStatus: "pending",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(diagnosticCentreServices.id, request.params.id),
            eq(diagnosticCentreServices.centreId, partner.centreId),
          ),
        )
        .returning({ id: diagnosticCentreServices.id });
      if (!service) {
        return reply.code(404).send({ error: "Service listing not found." });
      }
      return { status: "pending_review" };
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/partner/services/:id",
    { schema: { params: idParamsSchema }, preHandler: requireOrigin },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      const removed = await database.db
        .delete(diagnosticCentreServices)
        .where(
          and(
            eq(diagnosticCentreServices.id, request.params.id),
            eq(diagnosticCentreServices.centreId, partner.centreId),
          ),
        )
        .returning({ id: diagnosticCentreServices.id });
      if (removed.length === 0) {
        return reply.code(404).send({ error: "Service listing not found." });
      }
      return reply.code(204).send();
    },
  );

  app.post(
    "/api/partner/images",
    {
      preHandler: requireOrigin,
      config: { rateLimit: { max: 20, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      if (!config.imageStorage) {
        return reply.code(503).send({
          error: "S3 image storage is not configured.",
        });
      }
      const file = await request.file();
      if (!file) return reply.code(400).send({ error: "Choose an image to upload." });
      const extension = imageMimeTypes.get(file.mimetype);
      if (!extension) {
        file.file.resume();
        return reply.code(415).send({
          error: "Upload a JPEG, PNG, or WebP image.",
        });
      }

      const body = await file.toBuffer();
      if (body.length > uploadLimitBytes) {
        return reply.code(413).send({ error: "Images must be 5 MB or smaller." });
      }
      const key = createImageKey(`centres/${partner.centreId}`, extension);
      const imageUrl = await uploadImage(
        config.imageStorage,
        key,
        body,
        file.mimetype,
      );
      return reply.code(201).send({
        imageUrl,
      });
    },
  );
}

async function requireApprovedPartner(
  request: FastifyRequest,
  reply: FastifyReply,
  database: DatabaseResources,
): Promise<PartnerSession | null> {
  const token = request.cookies[sessionCookieName];
  if (!token) {
    reply.code(401).send({ error: "Sign in required." });
    return null;
  }
  const partner = await findPartnerSession(database, token);
  if (!partner) {
    reply.code(401).send({ error: "Session expired." });
    return null;
  }
  if (partner.status !== "approved") {
    reply.code(403).send({
      error: "Your centre account is waiting for DocNet approval.",
      status: partner.status,
    });
    return null;
  }
  return partner;
}
