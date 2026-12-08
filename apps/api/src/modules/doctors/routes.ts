import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, asc, eq, gt, ilike, or } from "drizzle-orm";
import type { ApiConfig } from "../../config/config.js";
import type { createDatabase } from "../../db/client.js";
import {
  doctorAccounts,
  diagnosticCentres,
  doctorCentres,
  doctorSessions,
  doctorSpecialties,
  doctors,
  locations,
  partnerAccounts,
  specialties,
} from "../../db/schema.js";
import {
  createSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  verifyLoginPassword,
} from "../auth/service.js";
import {
  formatAssociationTimings,
  validateAssociationProposal,
} from "../associations/validation.js";
import {
  createImageKey,
  imageMimeTypes,
  isAllowedImageUrl,
  uploadImage,
  uploadLimitBytes,
} from "../image-storage.js";

type DatabaseResources = ReturnType<typeof createDatabase>;
type DoctorAccount = {
  id: string;
  doctorId: string | null;
  fullName: string;
  email: string;
  status: string;
};

const sessionCookieName = "docnet_doctor_session";
const sessionMaxAgeSeconds = 30 * 24 * 60 * 60;
const registerSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["fullName", "email", "password"],
    properties: {
      fullName: { type: "string", minLength: 2, maxLength: 120 },
      email: { type: "string", format: "email", maxLength: 254 },
      password: { type: "string", minLength: 12, maxLength: 128 },
    },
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

const profileSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: [
      "name",
      "specialty",
      "qualification",
      "experienceYears",
      "imageUrl",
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
    },
  },
} as const;

const partnerSearchSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      q: { type: "string", maxLength: 120 },
      limit: { type: "integer", minimum: 1, maximum: 50 },
      offset: { type: "integer", minimum: 0, maximum: 1000000 },
    },
  },
} as const;

const joinPartnerSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["centreId", "message"],
    properties: {
      centreId: { type: "string", format: "uuid" },
      message: { type: ["string", "null"], maxLength: 500 },
    },
  },
} as const;

const decisionSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["decision", "reason"],
    properties: {
      decision: { type: "string", enum: ["approve", "reject"] },
      reason: { type: ["string", "null"], maxLength: 500 },
    },
  },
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
    let trusted = origin !== undefined && config.webOrigins.includes(origin);
    if (origin && !trusted && !config.isProduction) {
      try {
        const requestOrigin = new URL(origin);
        const isLocalhost = (hostname: string) =>
          hostname === "localhost" ||
          hostname === "127.0.0.1" ||
          hostname === "::1";
        trusted =
          requestOrigin.origin === origin &&
          isLocalhost(requestOrigin.hostname) &&
          config.webOrigins.some((configuredOrigin) => {
            const configured = new URL(configuredOrigin);
            return (
              isLocalhost(configured.hostname) &&
              configured.protocol === requestOrigin.protocol &&
              configured.port === requestOrigin.port
            );
          });
      } catch {
        trusted = false;
      }
    }
    if (!trusted) {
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
  reply.clearCookie(sessionCookieName, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "lax",
    path: "/api/doctor",
  });
}

function clearSessionCookie(reply: FastifyReply, config: ApiConfig): void {
  reply.clearCookie(sessionCookieName, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "lax",
    path: "/",
  });
  reply.clearCookie(sessionCookieName, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "lax",
    path: "/api/doctor",
  });
}

async function findDoctorSession(
  database: DatabaseResources,
  token: string,
): Promise<DoctorAccount | null> {
  const [account] = await database.db
    .select({
      id: doctorAccounts.id,
      doctorId: doctorAccounts.doctorId,
      fullName: doctorAccounts.fullName,
      email: doctorAccounts.email,
      status: doctorAccounts.status,
    })
    .from(doctorSessions)
    .innerJoin(
      doctorAccounts,
      eq(doctorSessions.doctorAccountId, doctorAccounts.id),
    )
    .where(
      and(
        eq(doctorSessions.tokenHash, hashSessionToken(token)),
        gt(doctorSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return account ?? null;
}

async function requireDoctor(
  request: FastifyRequest,
  reply: FastifyReply,
  database: DatabaseResources,
): Promise<DoctorAccount | null> {
  const token = request.cookies[sessionCookieName];
  if (!token) {
    reply.code(401).send({ error: "Doctor sign in required." });
    return null;
  }
  const account = await findDoctorSession(database, token);
  if (!account) {
    reply.code(401).send({ error: "Doctor session expired." });
    return null;
  }
  return account;
}

async function requireApprovedDoctor(
  request: FastifyRequest,
  reply: FastifyReply,
  database: DatabaseResources,
): Promise<(DoctorAccount & { doctorId: string }) | null> {
  const account = await requireDoctor(request, reply, database);
  if (!account) return null;
  if (account.status !== "approved" || !account.doctorId) {
    reply.code(403).send({
      error: "Your DocNet doctor profile must be approved before managing centre associations.",
    });
    return null;
  }
  const [profile] = await database.db
    .select({ id: doctors.id })
    .from(doctors)
    .where(
      and(
        eq(doctors.id, account.doctorId),
        eq(doctors.reviewStatus, "approved"),
        eq(doctors.isPublished, true),
        eq(doctors.isVerified, true),
      ),
    )
    .limit(1);
  if (!profile) {
    reply.code(403).send({
      error: "Your DocNet doctor profile must be approved before managing centre associations.",
    });
    return null;
  }
  return { ...account, doctorId: account.doctorId };
}

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 140);
}

export function registerDoctorRoutes(
  app: FastifyInstance,
  config: ApiConfig,
  database: DatabaseResources,
): void {
  const requireOrigin = requireTrustedOrigin(config);

  app.post<{
    Body: { fullName: string; email: string; password: string };
  }>(
    "/api/doctor/auth/register",
    {
      schema: registerSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 5, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const passwordHash = await hashPassword(request.body.password);
      const token = createSessionToken();
      try {
        const account = await database.db.transaction(async (tx) => {
          const [created] = await tx
            .insert(doctorAccounts)
            .values({
              fullName: request.body.fullName.trim(),
              email,
              passwordHash,
            })
            .returning({
              id: doctorAccounts.id,
              doctorId: doctorAccounts.doctorId,
              fullName: doctorAccounts.fullName,
              email: doctorAccounts.email,
              status: doctorAccounts.status,
            });
          if (!created) throw new Error("Doctor account was not created.");
          await tx.insert(doctorSessions).values({
            doctorAccountId: created.id,
            tokenHash: hashSessionToken(token),
            expiresAt: new Date(Date.now() + sessionMaxAgeSeconds * 1000),
          });
          return created;
        });
        setSessionCookie(reply, token, config);
        return reply.code(201).send({
          account,
          message: "Your account is ready. Complete your profile to submit it for review.",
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
    "/api/doctor/auth/login",
    {
      schema: loginSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 5, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const [account] = await database.db
        .select({
          id: doctorAccounts.id,
          doctorId: doctorAccounts.doctorId,
          fullName: doctorAccounts.fullName,
          email: doctorAccounts.email,
          status: doctorAccounts.status,
          passwordHash: doctorAccounts.passwordHash,
        })
        .from(doctorAccounts)
        .where(eq(doctorAccounts.email, email))
        .limit(1);
      if (
        !(await verifyLoginPassword(
          request.body.password,
          account?.passwordHash ?? null,
        ))
      ) {
        return reply.code(401).send({ error: "Email or password is incorrect." });
      }

      const token = createSessionToken();
      await database.db.insert(doctorSessions).values({
        doctorAccountId: account!.id,
        tokenHash: hashSessionToken(token),
        expiresAt: new Date(Date.now() + sessionMaxAgeSeconds * 1000),
      });
      setSessionCookie(reply, token, config);
      return {
        account: {
          id: account!.id,
          doctorId: account!.doctorId,
          fullName: account!.fullName,
          email: account!.email,
          status: account!.status,
        },
      };
    },
  );

  app.get("/api/doctor/auth/me", async (request, reply) => {
    const doctor = await requireDoctor(request, reply, database);
    if (!doctor) return;
    const token = request.cookies[sessionCookieName];
    if (token) setSessionCookie(reply, token, config);
    return { account: doctor };
  });

  app.post(
    "/api/doctor/auth/logout",
    { preHandler: requireOrigin },
    async (request, reply) => {
      const token = request.cookies[sessionCookieName];
      if (token) {
        await database.db
          .delete(doctorSessions)
          .where(eq(doctorSessions.tokenHash, hashSessionToken(token)));
      }
      clearSessionCookie(reply, config);
      return reply.code(204).send();
    },
  );

  app.get("/api/doctor/profile", async (request, reply) => {
    const account = await requireDoctor(request, reply, database);
    if (!account) return;
    if (!account.doctorId) return { profile: null };

    const [row] = await database.db
      .select({
        id: doctors.id,
        name: doctors.name,
        qualification: doctors.qualification,
        experienceYears: doctors.experienceYears,
        imageUrl: doctors.imageUrl,
        isPublished: doctors.isPublished,
        reviewStatus: doctors.reviewStatus,
        specialtyId: specialties.id,
        specialtyName: specialties.name,
      })
      .from(doctors)
      .leftJoin(doctorSpecialties, eq(doctorSpecialties.doctorId, doctors.id))
      .leftJoin(specialties, eq(specialties.id, doctorSpecialties.specialtyId))
      .where(eq(doctors.id, account.doctorId))
      .orderBy(asc(specialties.name))
      .limit(1);
    if (!row) return { profile: null };
    return {
      profile: {
        id: row.id,
        name: row.name,
        qualification: row.qualification,
        experienceYears: row.experienceYears,
        imageUrl: row.imageUrl,
        isPublished: row.isPublished,
        reviewStatus: row.reviewStatus,
        specialty: row.specialtyName ?? "",
      },
    };
  });

  app.put<{
    Body: {
      name: string;
      specialty: string;
      qualification: string | null;
      experienceYears: number | null;
      imageUrl: string | null;
    };
  }>(
    "/api/doctor/profile",
    { schema: profileSchema, preHandler: requireOrigin },
    async (request, reply) => {
      const account = await requireDoctor(request, reply, database);
      if (!account) return;
      if (!isAllowedImageUrl(request.body.imageUrl)) {
        return reply.code(400).send({
          error: "Doctor image URL must use HTTPS.",
        });
      }

      const specialtyName = request.body.specialty.trim();
      const specialtySlug = slugify(specialtyName);
      if (!specialtySlug) {
        return reply.code(400).send({ error: "Enter a valid speciality." });
      }

      const profile = await database.db.transaction(async (tx) => {
        let [specialty] = await tx
          .select()
          .from(specialties)
          .where(eq(specialties.slug, specialtySlug))
          .limit(1);
        if (!specialty) {
          await tx
            .insert(specialties)
            .values({ name: specialtyName, slug: specialtySlug })
            .onConflictDoNothing({ target: specialties.slug });
          [specialty] = await tx
            .select()
            .from(specialties)
            .where(eq(specialties.slug, specialtySlug))
            .limit(1);
        }
        if (!specialty) throw new Error("Could not save doctor speciality.");

        let doctorId = account.doctorId;
        if (doctorId) {
          const [updatedDoctor] = await tx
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
            .where(eq(doctors.id, doctorId))
            .returning({ id: doctors.id });
          if (!updatedDoctor) {
            throw new Error("Your doctor profile could not be found.");
          }
        } else {
          const [createdDoctor] = await tx
            .insert(doctors)
            .values({
              name: request.body.name.trim(),
              qualification: request.body.qualification?.trim() || null,
              experienceYears: request.body.experienceYears,
              imageUrl: request.body.imageUrl,
              isPublished: false,
              isVerified: false,
              reviewStatus: "pending",
            })
            .returning({ id: doctors.id });
          if (!createdDoctor) throw new Error("Doctor profile was not created.");
          doctorId = createdDoctor.id;
          await tx
            .update(doctorAccounts)
            .set({ doctorId, status: "pending", updatedAt: new Date() })
            .where(eq(doctorAccounts.id, account.id));
        }

        await tx
          .delete(doctorSpecialties)
          .where(eq(doctorSpecialties.doctorId, doctorId));
        await tx.insert(doctorSpecialties).values({
          doctorId,
          specialtyId: specialty.id,
        });
        if (account.doctorId) {
          await tx
            .update(doctorAccounts)
            .set({ status: "pending", updatedAt: new Date() })
            .where(eq(doctorAccounts.id, account.id));
        }
        return { doctorId };
      });
      return reply.code(account.doctorId ? 200 : 201).send({
        doctorId: profile.doctorId,
        status: "pending_review",
      });
    },
  );

  app.get<{
    Querystring: { q?: string; limit?: number; offset?: number };
  }>(
    "/api/doctor/partners",
    { schema: partnerSearchSchema },
    async (request, reply) => {
      const doctor = await requireApprovedDoctor(request, reply, database);
      if (!doctor) return;
      const filters = [
        eq(diagnosticCentres.isActive, true),
        eq(diagnosticCentres.reviewStatus, "approved"),
        eq(partnerAccounts.status, "approved"),
      ];
      const query = request.query.q?.trim();
      if (query) {
        const pattern = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
        filters.push(
          or(
            ilike(diagnosticCentres.name, pattern),
            ilike(diagnosticCentres.address, pattern),
            ilike(locations.name, pattern),
            ilike(locations.city, pattern),
          )!,
        );
      }
      const limit = request.query.limit ?? 20;
      const offset = request.query.offset ?? 0;
      const rows = await database.db
        .selectDistinct({
          id: diagnosticCentres.id,
          name: diagnosticCentres.name,
          address: diagnosticCentres.address,
          locationName: locations.name,
          city: locations.city,
          associationStatus: doctorCentres.associationStatus,
        })
        .from(diagnosticCentres)
        .innerJoin(
          partnerAccounts,
          and(
            eq(partnerAccounts.centreId, diagnosticCentres.id),
            eq(partnerAccounts.status, "approved"),
          ),
        )
        .innerJoin(locations, eq(locations.id, diagnosticCentres.locationId))
        .leftJoin(
          doctorCentres,
          and(
            eq(doctorCentres.centreId, diagnosticCentres.id),
            eq(doctorCentres.doctorId, doctor.doctorId),
          ),
        )
        .where(and(...filters))
        .orderBy(asc(diagnosticCentres.name))
        .limit(limit + 1)
        .offset(offset);
      return {
        data: rows.slice(0, limit),
        pagination: {
          limit,
          offset,
          hasMore: rows.length > limit,
        },
      };
    },
  );

  app.get("/api/doctor/partner-requests", async (request, reply) => {
    const doctor = await requireApprovedDoctor(request, reply, database);
    if (!doctor) return;
    return database.db
      .select({
        centreId: diagnosticCentres.id,
        centreName: diagnosticCentres.name,
        address: diagnosticCentres.address,
        locationName: locations.name,
        city: locations.city,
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
      })
      .from(doctorCentres)
      .innerJoin(
        diagnosticCentres,
        eq(doctorCentres.centreId, diagnosticCentres.id),
      )
      .innerJoin(locations, eq(diagnosticCentres.locationId, locations.id))
      .where(eq(doctorCentres.doctorId, doctor.doctorId))
      .orderBy(asc(doctorCentres.associationStatus), asc(diagnosticCentres.name));
  });

  app.post<{
    Body: { centreId: string; message: string | null };
  }>(
    "/api/doctor/partner-requests",
    { schema: joinPartnerSchema, preHandler: requireOrigin },
    async (request, reply) => {
      const doctor = await requireApprovedDoctor(request, reply, database);
      if (!doctor) return;
      const [centre] = await database.db
        .select({ id: diagnosticCentres.id })
        .from(diagnosticCentres)
        .innerJoin(
          partnerAccounts,
          and(
            eq(partnerAccounts.centreId, diagnosticCentres.id),
            eq(partnerAccounts.status, "approved"),
          ),
        )
        .where(
          and(
            eq(diagnosticCentres.id, request.body.centreId),
            eq(diagnosticCentres.isActive, true),
            eq(diagnosticCentres.reviewStatus, "approved"),
          ),
        )
        .limit(1);
      if (!centre) {
        return reply.code(404).send({
          error: "Approved partner centre not found.",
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
                eq(doctorCentres.doctorId, doctor.doctorId),
                eq(doctorCentres.centreId, request.body.centreId),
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
            associationStatus: "pending_partner_review",
            initiatedBy: "doctor",
            consultationFeePaise: null,
            availableDays: [],
            startTime: null,
            endTime: null,
            slotDurationMinutes: null,
            consultationMode: null,
            timings: null,
            message: request.body.message?.trim() || null,
            proposalStatus: null,
            proposedFeePaise: null,
            proposedAvailableDays: [],
            proposedStartTime: null,
            proposedEndTime: null,
            proposedSlotDurationMinutes: null,
            proposedConsultationMode: null,
            proposedMessage: null,
            partnerReviewedAt: null,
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
                  eq(doctorCentres.doctorId, doctor.doctorId),
                  eq(doctorCentres.centreId, request.body.centreId),
                  or(
                    eq(doctorCentres.associationStatus, "rejected"),
                    eq(doctorCentres.associationStatus, "cancelled"),
                  ),
                ),
              )
              .returning({ centreId: doctorCentres.centreId });
            return updated ?? null;
          }
          const [created] = await tx
            .insert(doctorCentres)
            .values({
              doctorId: doctor.doctorId,
              centreId: request.body.centreId,
              ...values,
            })
            .returning({ centreId: doctorCentres.centreId });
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
      return reply.code(201).send({ status: "pending_partner_review" });
    },
  );

  app.post<{
    Params: { centreId: string };
    Body: { decision: "approve" | "reject"; reason: string | null };
  }>(
    "/api/doctor/partner-requests/:centreId/decision",
    {
      schema: {
        params: {
          type: "object",
          additionalProperties: false,
          required: ["centreId"],
          properties: { centreId: { type: "string", format: "uuid" } },
        },
        ...decisionSchema,
      },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const doctor = await requireApprovedDoctor(request, reply, database);
      if (!doctor) return;
      const [association] = await database.db
        .select({
          associationStatus: doctorCentres.associationStatus,
          proposalStatus: doctorCentres.proposalStatus,
          proposedFeePaise: doctorCentres.proposedFeePaise,
          proposedAvailableDays: doctorCentres.proposedAvailableDays,
          proposedStartTime: doctorCentres.proposedStartTime,
          proposedEndTime: doctorCentres.proposedEndTime,
          proposedSlotDurationMinutes:
            doctorCentres.proposedSlotDurationMinutes,
          proposedConsultationMode: doctorCentres.proposedConsultationMode,
          proposedMessage: doctorCentres.proposedMessage,
        })
        .from(doctorCentres)
        .where(
          and(
            eq(doctorCentres.doctorId, doctor.doctorId),
            eq(doctorCentres.centreId, request.params.centreId),
            or(
              eq(doctorCentres.associationStatus, "pending_doctor_approval"),
              and(
                eq(doctorCentres.associationStatus, "active"),
                eq(
                  doctorCentres.proposalStatus,
                  "pending_doctor_approval",
                ),
              ),
            ),
          ),
        )
        .limit(1);
      if (!association) {
        return reply.code(409).send({
          error: "This proposal is no longer awaiting your approval.",
        });
      }

      let associationStatus: "active" | "rejected";
      const activeAssociation = association.associationStatus === "active";
      if (request.body.decision === "approve") {
        if (
          association.proposedFeePaise === null ||
          association.proposedStartTime === null ||
          association.proposedEndTime === null ||
          association.proposedSlotDurationMinutes === null ||
          (association.proposedConsultationMode !== "in_clinic" &&
            association.proposedConsultationMode !== "online")
        ) {
          return reply.code(400).send({
            error: "The partner proposal is missing booking terms.",
          });
        }
        const invalid = validateAssociationProposal({
          consultationFeePaise: association.proposedFeePaise,
          availableDays: association.proposedAvailableDays,
          startTime: association.proposedStartTime,
          endTime: association.proposedEndTime,
          slotDurationMinutes: association.proposedSlotDurationMinutes,
          consultationMode: association.proposedConsultationMode,
          message: association.proposedMessage,
        });
        if (invalid) return reply.code(400).send({ error: invalid });
        const [eligibleCentre] = await database.db
          .select({ id: diagnosticCentres.id })
          .from(diagnosticCentres)
          .innerJoin(
            partnerAccounts,
            and(
              eq(partnerAccounts.centreId, diagnosticCentres.id),
              eq(partnerAccounts.status, "approved"),
            ),
          )
          .where(
            and(
              eq(diagnosticCentres.id, request.params.centreId),
              eq(diagnosticCentres.isActive, true),
              eq(diagnosticCentres.reviewStatus, "approved"),
            ),
          )
          .limit(1);
        if (!eligibleCentre) {
          return reply.code(409).send({
            error: "This centre is no longer active and approved.",
          });
        }
        associationStatus = "active";
      } else {
        associationStatus = activeAssociation ? "active" : "rejected";
      }

      const [updated] = await database.db
        .update(doctorCentres)
        .set({
          associationStatus,
          isActive: associationStatus === "active",
          doctorApprovedAt:
            request.body.decision === "approve"
              ? new Date()
              : activeAssociation
                ? undefined
                : null,
          consultationFeePaise:
            request.body.decision === "approve"
              ? association.proposedFeePaise
              : undefined,
          availableDays:
            request.body.decision === "approve"
              ? association.proposedAvailableDays
              : undefined,
          startTime:
            request.body.decision === "approve"
              ? association.proposedStartTime
              : undefined,
          endTime:
            request.body.decision === "approve"
              ? association.proposedEndTime
              : undefined,
          slotDurationMinutes:
            request.body.decision === "approve"
              ? association.proposedSlotDurationMinutes
              : undefined,
          consultationMode:
            request.body.decision === "approve"
              ? association.proposedConsultationMode
              : undefined,
          timings:
            request.body.decision === "approve"
              ? formatAssociationTimings({
                  availableDays: association.proposedAvailableDays,
                  startTime: association.proposedStartTime!,
                  endTime: association.proposedEndTime!,
                })
              : undefined,
          message:
            request.body.decision === "approve"
              ? association.proposedMessage
              : undefined,
          proposalStatus: null,
          proposedFeePaise: null,
          proposedAvailableDays: [],
          proposedStartTime: null,
          proposedEndTime: null,
          proposedSlotDurationMinutes: null,
          proposedConsultationMode: null,
          proposedMessage: null,
          rejectedAt:
            request.body.decision === "reject" ? new Date() : null,
          rejectionReason:
            request.body.decision === "reject"
              ? request.body.reason?.trim() || null
              : null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(doctorCentres.doctorId, doctor.doctorId),
            eq(doctorCentres.centreId, request.params.centreId),
            or(
              eq(doctorCentres.associationStatus, "pending_doctor_approval"),
              and(
                eq(doctorCentres.associationStatus, "active"),
                eq(
                  doctorCentres.proposalStatus,
                  "pending_doctor_approval",
                ),
              ),
            ),
          ),
        )
        .returning({ centreId: doctorCentres.centreId });
      if (!updated) {
        return reply.code(409).send({
          error: "This proposal has already been updated.",
        });
      }
      return { status: associationStatus };
    },
  );

  app.post(
    "/api/doctor/images",
    {
      preHandler: requireOrigin,
      config: { rateLimit: { max: 20, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const doctor = await requireDoctor(request, reply, database);
      if (!doctor) return;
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
      const key = createImageKey(`doctors/${doctor.id}`, extension);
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
