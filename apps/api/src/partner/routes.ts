import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, asc, eq, gt } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { ApiConfig } from "../config.js";
import type { createDatabase } from "../db/client.js";
import {
  diagnosticCentreServices,
  diagnosticCentres,
  doctorCentres,
  doctorSpecialties,
  doctors,
  locations,
  partnerAccounts,
  partnerSessions,
  specialties,
} from "../db/schema.js";
import {
  createSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  verifyLoginPassword,
} from "../auth/service.js";
import { listDiagnosticCentres } from "../directory/queries.js";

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
const uploadLimitBytes = 5 * 1024 * 1024;
const imageMimeTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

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

const centreUpdateSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name", "address", "phoneNumbers", "imageUrl"],
    properties: {
      name: { type: "string", minLength: 2, maxLength: 180 },
      address: { type: "string", minLength: 5, maxLength: 300 },
      phoneNumbers: {
        type: "array",
        maxItems: 5,
        items: { type: "string", minLength: 8, maxLength: 20 },
      },
      imageUrl: { type: ["string", "null"], maxLength: 2048 },
    },
  },
} as const;

const doctorSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: [
      "name",
      "specialty",
      "qualification",
      "experienceYears",
      "imageUrl",
      "consultationFeePaise",
      "timings",
    ],
    properties: {
      name: { type: "string", minLength: 2, maxLength: 160 },
      specialty: { type: "string", minLength: 2, maxLength: 120 },
      qualification: { type: ["string", "null"], maxLength: 240 },
      experienceYears: {
        type: ["integer", "null"],
        minimum: 0,
        maximum: 80,
      },
      imageUrl: { type: ["string", "null"], maxLength: 2048 },
      consultationFeePaise: {
        type: ["integer", "null"],
        minimum: 0,
      },
      timings: { type: ["string", "null"], maxLength: 180 },
    },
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

function validateImageUrl(value: string | null): boolean {
  if (value === null) return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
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
        .where(eq(doctorCentres.centreId, partner.centreId))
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

  app.put<{
    Body: {
      name: string;
      address: string;
      phoneNumbers: string[];
      imageUrl: string | null;
    };
  }>(
    "/api/partner/centre",
    { schema: centreUpdateSchema, preHandler: requireOrigin },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      if (!validateImageUrl(request.body.imageUrl)) {
        return reply.code(400).send({ error: "Centre image URL must use HTTPS." });
      }
      await database.db
        .update(diagnosticCentres)
        .set({
          name: request.body.name.trim(),
          address: request.body.address.trim(),
          phoneNumbers: request.body.phoneNumbers.map((phone) => phone.trim()),
          imageUrl: request.body.imageUrl,
          isActive: false,
          reviewStatus: "pending",
          sourceNote: "Partner profile changes pending DocNet review.",
          updatedAt: new Date(),
        })
        .where(eq(diagnosticCentres.id, partner.centreId));
      return { status: "pending_review" };
    },
  );

  app.post<{
    Body: {
      name: string;
      specialty: string;
      qualification: string | null;
      experienceYears: number | null;
      imageUrl: string | null;
      consultationFeePaise: number | null;
      timings: string | null;
    };
  }>(
    "/api/partner/doctors",
    { schema: doctorSchema, preHandler: requireOrigin },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      if (!validateImageUrl(request.body.imageUrl)) {
        return reply.code(400).send({ error: "Doctor image URL must use HTTPS." });
      }
      const specialtyName = request.body.specialty.trim();
      const specialtySlug = slugify(specialtyName);
      if (!specialtySlug) {
        return reply.code(400).send({ error: "Enter a valid speciality." });
      }

      const created = await database.db.transaction(async (tx) => {
        let [specialty] = await tx
          .select()
          .from(specialties)
          .where(eq(specialties.slug, specialtySlug))
          .limit(1);
        if (!specialty) {
          [specialty] = await tx
            .insert(specialties)
            .values({ name: specialtyName, slug: specialtySlug })
            .returning();
        }
        if (!specialty) throw new Error("Could not save doctor speciality.");

        const [doctor] = await tx
          .insert(doctors)
          .values({
            name: request.body.name.trim(),
            qualification: request.body.qualification?.trim() || null,
            experienceYears: request.body.experienceYears,
            imageUrl: request.body.imageUrl,
            createdByPartnerAccountId: partner.accountId,
            isPublished: false,
            isVerified: false,
            reviewStatus: "pending",
          })
          .returning({ id: doctors.id });
        if (!doctor) throw new Error("Could not create doctor listing.");

        await tx.insert(doctorSpecialties).values({
          doctorId: doctor.id,
          specialtyId: specialty.id,
        });
        await tx.insert(doctorCentres).values({
          doctorId: doctor.id,
          centreId: partner.centreId,
          consultationFeePaise: request.body.consultationFeePaise,
          timings: request.body.timings?.trim() || null,
          isActive: false,
        });
        return doctor;
      });
      return reply.code(201).send({
        doctorId: created.id,
        status: "pending_review",
      });
    },
  );

  app.put<{
    Params: { id: string };
    Body: {
      name: string;
      specialty: string;
      qualification: string | null;
      experienceYears: number | null;
      imageUrl: string | null;
      consultationFeePaise: number | null;
      timings: string | null;
    };
  }>(
    "/api/partner/doctors/:id",
    {
      schema: { params: idParamsSchema, ...doctorSchema },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      if (!validateImageUrl(request.body.imageUrl)) {
        return reply.code(400).send({ error: "Doctor image URL must use HTTPS." });
      }
      const [ownedDoctor] = await database.db
        .select({ id: doctors.id })
        .from(doctors)
        .innerJoin(doctorCentres, eq(doctorCentres.doctorId, doctors.id))
        .where(
          and(
            eq(doctors.id, request.params.id),
            eq(doctors.createdByPartnerAccountId, partner.accountId),
            eq(doctorCentres.centreId, partner.centreId),
          ),
        )
        .limit(1);
      if (!ownedDoctor) {
        return reply.code(404).send({ error: "Doctor listing not found." });
      }

      const specialtyName = request.body.specialty.trim();
      const specialtySlug = slugify(specialtyName);
      if (!specialtySlug) {
        return reply.code(400).send({ error: "Enter a valid speciality." });
      }
      await database.db.transaction(async (tx) => {
        let [specialty] = await tx
          .select()
          .from(specialties)
          .where(eq(specialties.slug, specialtySlug))
          .limit(1);
        if (!specialty) {
          [specialty] = await tx
            .insert(specialties)
            .values({ name: specialtyName, slug: specialtySlug })
            .returning();
        }
        if (!specialty) throw new Error("Could not save doctor speciality.");
        await tx
          .update(doctors)
          .set({
            name: request.body.name.trim(),
            qualification: request.body.qualification?.trim() || null,
            experienceYears: request.body.experienceYears,
            imageUrl: request.body.imageUrl,
            isPublished: false,
            isVerified: false,
            reviewStatus: "pending",
            updatedAt: new Date(),
          })
          .where(eq(doctors.id, ownedDoctor.id));
        await tx
          .delete(doctorSpecialties)
          .where(eq(doctorSpecialties.doctorId, ownedDoctor.id));
        await tx.insert(doctorSpecialties).values({
          doctorId: ownedDoctor.id,
          specialtyId: specialty.id,
        });
        await tx
          .update(doctorCentres)
          .set({
            consultationFeePaise: request.body.consultationFeePaise,
            timings: request.body.timings?.trim() || null,
            isActive: false,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(doctorCentres.doctorId, ownedDoctor.id),
              eq(doctorCentres.centreId, partner.centreId),
            ),
          );
      });
      return { status: "pending_review" };
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/partner/doctors/:id",
    { schema: { params: idParamsSchema }, preHandler: requireOrigin },
    async (request, reply) => {
      const partner = await requireApprovedPartner(request, reply, database);
      if (!partner) return;
      const [ownedDoctor] = await database.db
        .select({ id: doctors.id })
        .from(doctors)
        .where(
          and(
            eq(doctors.id, request.params.id),
            eq(doctors.createdByPartnerAccountId, partner.accountId),
          ),
        )
        .limit(1);
      if (!ownedDoctor) {
        return reply.code(404).send({ error: "Doctor listing not found." });
      }
      const removed = await database.db
        .update(doctorCentres)
        .set({ isActive: false, updatedAt: new Date() })
        .where(
          and(
            eq(doctorCentres.doctorId, request.params.id),
            eq(doctorCentres.centreId, partner.centreId),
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
      if (!validateImageUrl(request.body.imageUrl)) {
        return reply.code(400).send({ error: "Service image URL must use HTTPS." });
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
      if (!validateImageUrl(request.body.imageUrl)) {
        return reply.code(400).send({ error: "Service image URL must use HTTPS." });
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
          error: "Image storage is not configured. Contact DocNet support.",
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
      const key = `centres/${partner.centreId}/${randomUUID()}.${extension}`;
      const client = new S3Client({
        region: config.imageStorage.region,
        ...(config.imageStorage.endpoint
          ? {
              endpoint: config.imageStorage.endpoint,
              forcePathStyle: true,
            }
          : {}),
        credentials: {
          accessKeyId: config.imageStorage.accessKeyId,
          secretAccessKey: config.imageStorage.secretAccessKey,
        },
      });
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: config.imageStorage.bucket,
            Key: key,
            Body: body,
            ContentType: file.mimetype,
            CacheControl: "public, max-age=31536000, immutable",
          }),
        );
      } finally {
        client.destroy();
      }
      const encodedKey = key.split("/").map(encodeURIComponent).join("/");
      return reply.code(201).send({
        imageUrl: `${config.imageStorage.publicBaseUrl}/${encodedKey}`,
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
