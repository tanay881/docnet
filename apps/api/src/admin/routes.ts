import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, asc, eq, gt } from "drizzle-orm";
import type { ApiConfig } from "../config.js";
import type { createDatabase } from "../db/client.js";
import {
  adminAccounts,
  adminSessions,
  diagnosticCentreServices,
  diagnosticCentres,
  doctorAccounts,
  doctorCentres,
  doctorSpecialties,
  doctors,
  locations,
  partnerAccounts,
  specialties,
} from "../db/schema.js";
import {
  createSessionToken,
  hashSessionToken,
  normalizeEmail,
  verifyLoginPassword,
} from "../auth/service.js";

type DatabaseResources = ReturnType<typeof createDatabase>;
type ReviewDecision = "approved" | "rejected";
type AdminSession = {
  id: string;
  fullName: string;
  email: string;
};

const sessionCookieName = "docnet_admin_session";
const sessionMaxAgeSeconds = 8 * 60 * 60;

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

const idParamsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: { id: { type: "string", format: "uuid" } },
} as const;

const decisionSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["decision"],
    properties: { decision: { type: "string", enum: ["approved", "rejected"] } },
  },
} as const;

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
    sameSite: "strict",
    path: "/api/admin",
    maxAge: sessionMaxAgeSeconds,
  });
}

function clearSessionCookie(reply: FastifyReply, config: ApiConfig): void {
  reply.clearCookie(sessionCookieName, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "strict",
    path: "/api/admin",
  });
}

async function findAdminSession(
  database: DatabaseResources,
  token: string,
): Promise<AdminSession | null> {
  const [admin] = await database.db
    .select({
      id: adminAccounts.id,
      fullName: adminAccounts.fullName,
      email: adminAccounts.email,
    })
    .from(adminSessions)
    .innerJoin(
      adminAccounts,
      eq(adminSessions.adminAccountId, adminAccounts.id),
    )
    .where(
      and(
        eq(adminSessions.tokenHash, hashSessionToken(token)),
        gt(adminSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return admin ?? null;
}

async function requireAdmin(
  request: FastifyRequest,
  reply: FastifyReply,
  database: DatabaseResources,
): Promise<AdminSession | null> {
  const token = request.cookies[sessionCookieName];
  if (!token) {
    reply.code(401).send({ error: "Super admin sign in required." });
    return null;
  }
  const admin = await findAdminSession(database, token);
  if (!admin) {
    reply.code(401).send({ error: "Super admin session expired." });
    return null;
  }
  return admin;
}

function pendingReviewConflict(reply: FastifyReply) {
  return reply.code(409).send({
    error: "This item is no longer awaiting review. Refresh the review queue.",
  });
}

export function registerAdminRoutes(
  app: FastifyInstance,
  config: ApiConfig,
  database: DatabaseResources,
): void {
  const requireOrigin = requireTrustedOrigin(config);

  app.post<{ Body: { email: string; password: string } }>(
    "/api/admin/auth/login",
    {
      schema: loginSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 5, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const [admin] = await database.db
        .select({
          id: adminAccounts.id,
          fullName: adminAccounts.fullName,
          email: adminAccounts.email,
          passwordHash: adminAccounts.passwordHash,
        })
        .from(adminAccounts)
        .where(eq(adminAccounts.email, email))
        .limit(1);
      if (
        !(await verifyLoginPassword(
          request.body.password,
          admin?.passwordHash ?? null,
        ))
      ) {
        return reply.code(401).send({ error: "Email or password is incorrect." });
      }

      const token = createSessionToken();
      await database.db.insert(adminSessions).values({
        adminAccountId: admin!.id,
        tokenHash: hashSessionToken(token),
        expiresAt: new Date(Date.now() + sessionMaxAgeSeconds * 1000),
      });
      setSessionCookie(reply, token, config);
      return {
        account: {
          id: admin!.id,
          fullName: admin!.fullName,
          email: admin!.email,
        },
      };
    },
  );

  app.get("/api/admin/auth/me", async (request, reply) => {
    const admin = await requireAdmin(request, reply, database);
    if (!admin) return;
    return { account: admin };
  });

  app.post(
    "/api/admin/auth/logout",
    { preHandler: requireOrigin },
    async (request, reply) => {
      const token = request.cookies[sessionCookieName];
      if (token) {
        await database.db
          .delete(adminSessions)
          .where(eq(adminSessions.tokenHash, hashSessionToken(token)));
      }
      clearSessionCookie(reply, config);
      return reply.code(204).send();
    },
  );

  app.get("/api/admin/reviews", async (request, reply) => {
    const admin = await requireAdmin(request, reply, database);
    if (!admin) return;

    const [partners, centres, doctorRows, services] = await Promise.all([
      database.db
        .select({
          id: partnerAccounts.id,
          fullName: partnerAccounts.fullName,
          email: partnerAccounts.email,
          createdAt: partnerAccounts.createdAt,
          centreId: diagnosticCentres.id,
          centreName: diagnosticCentres.name,
          location: locations.name,
          city: locations.city,
        })
        .from(partnerAccounts)
        .innerJoin(
          diagnosticCentres,
          eq(partnerAccounts.centreId, diagnosticCentres.id),
        )
        .innerJoin(locations, eq(diagnosticCentres.locationId, locations.id))
        .where(eq(partnerAccounts.status, "pending"))
        .orderBy(asc(partnerAccounts.createdAt)),
      database.db
        .select({
          id: diagnosticCentres.id,
          name: diagnosticCentres.name,
          address: diagnosticCentres.address,
          phoneNumbers: diagnosticCentres.phoneNumbers,
          imageUrl: diagnosticCentres.imageUrl,
          createdAt: diagnosticCentres.updatedAt,
          location: locations.name,
          city: locations.city,
          state: locations.state,
        })
        .from(diagnosticCentres)
        .innerJoin(locations, eq(diagnosticCentres.locationId, locations.id))
        .where(eq(diagnosticCentres.reviewStatus, "pending"))
        .orderBy(asc(diagnosticCentres.updatedAt)),
      database.db
        .select({
          id: doctors.id,
          name: doctors.name,
          qualification: doctors.qualification,
          experienceYears: doctors.experienceYears,
          imageUrl: doctors.imageUrl,
          createdAt: doctors.updatedAt,
          centreName: diagnosticCentres.name,
          location: locations.name,
          city: locations.city,
          consultationFeePaise: doctorCentres.consultationFeePaise,
          timings: doctorCentres.timings,
          specialtyId: specialties.id,
          specialtyName: specialties.name,
          partnerName: partnerAccounts.fullName,
          doctorAccountName: doctorAccounts.fullName,
          doctorAccountEmail: doctorAccounts.email,
        })
        .from(doctors)
        .leftJoin(doctorCentres, eq(doctorCentres.doctorId, doctors.id))
        .leftJoin(
          diagnosticCentres,
          eq(doctorCentres.centreId, diagnosticCentres.id),
        )
        .leftJoin(locations, eq(diagnosticCentres.locationId, locations.id))
        .leftJoin(
          partnerAccounts,
          eq(partnerAccounts.id, doctors.createdByPartnerAccountId),
        )
        .leftJoin(doctorAccounts, eq(doctorAccounts.doctorId, doctors.id))
        .leftJoin(
          doctorSpecialties,
          eq(doctorSpecialties.doctorId, doctors.id),
        )
        .leftJoin(
          specialties,
          eq(doctorSpecialties.specialtyId, specialties.id),
        )
        .where(eq(doctors.reviewStatus, "pending"))
        .orderBy(asc(doctors.updatedAt)),
      database.db
        .select({
          id: diagnosticCentreServices.id,
          name: diagnosticCentreServices.name,
          description: diagnosticCentreServices.description,
          pricePaise: diagnosticCentreServices.pricePaise,
          imageUrl: diagnosticCentreServices.imageUrl,
          createdAt: diagnosticCentreServices.updatedAt,
          centreName: diagnosticCentres.name,
          location: locations.name,
          city: locations.city,
        })
        .from(diagnosticCentreServices)
        .innerJoin(
          diagnosticCentres,
          eq(diagnosticCentreServices.centreId, diagnosticCentres.id),
        )
        .innerJoin(locations, eq(diagnosticCentres.locationId, locations.id))
        .where(eq(diagnosticCentreServices.reviewStatus, "pending"))
        .orderBy(asc(diagnosticCentreServices.updatedAt)),
    ]);

    const doctorMap = new Map<
      string,
      {
        id: string;
        name: string;
        qualification: string | null;
        experienceYears: number | null;
        imageUrl: string | null;
        createdAt: Date;
        partnerName: string | null;
        doctorAccountName: string | null;
        doctorAccountEmail: string | null;
        specialties: string[];
        centres: Array<{
          name: string;
          location: string;
          city: string;
          consultationFeePaise: number | null;
          timings: string | null;
        }>;
      }
    >();
    for (const row of doctorRows) {
      let doctor = doctorMap.get(row.id);
      if (!doctor) {
        doctor = {
          id: row.id,
          name: row.name,
          qualification: row.qualification,
          experienceYears: row.experienceYears,
          imageUrl: row.imageUrl,
          createdAt: row.createdAt,
          partnerName: row.partnerName,
          doctorAccountName: row.doctorAccountName,
          doctorAccountEmail: row.doctorAccountEmail,
          specialties: [],
          centres: [],
        };
        doctorMap.set(row.id, doctor);
      }
      if (row.specialtyName && !doctor.specialties.includes(row.specialtyName)) {
        doctor.specialties.push(row.specialtyName);
      }
      if (
        row.centreName &&
        row.location &&
        row.city &&
        !doctor.centres.some(
          (centre) =>
            centre.name === row.centreName &&
            centre.location === row.location &&
            centre.city === row.city,
        )
      ) {
        doctor.centres.push({
          name: row.centreName,
          location: row.location,
          city: row.city,
          consultationFeePaise: row.consultationFeePaise,
          timings: row.timings,
        });
      }
    }

    return {
      partners,
      centres,
      doctors: [...doctorMap.values()],
      services,
    };
  });

  app.post<{
    Params: { id: string };
    Body: { decision: ReviewDecision };
  }>(
    "/api/admin/reviews/partners/:id",
    {
      schema: { params: idParamsSchema, ...decisionSchema },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const admin = await requireAdmin(request, reply, database);
      if (!admin) return;
      const [updated] = await database.db
        .update(partnerAccounts)
        .set({ status: request.body.decision, updatedAt: new Date() })
        .where(
          and(
            eq(partnerAccounts.id, request.params.id),
            eq(partnerAccounts.status, "pending"),
          ),
        )
        .returning({ id: partnerAccounts.id });
      if (!updated) return pendingReviewConflict(reply);
      return { status: request.body.decision };
    },
  );

  app.post<{
    Params: { id: string };
    Body: { decision: ReviewDecision };
  }>(
    "/api/admin/reviews/centres/:id",
    {
      schema: { params: idParamsSchema, ...decisionSchema },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const admin = await requireAdmin(request, reply, database);
      if (!admin) return;
      const approved = request.body.decision === "approved";
      const [updated] = await database.db
        .update(diagnosticCentres)
        .set({
          reviewStatus: request.body.decision,
          isActive: approved,
          sourceNote: approved
            ? null
            : "Partner profile changes rejected by DocNet review.",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(diagnosticCentres.id, request.params.id),
            eq(diagnosticCentres.reviewStatus, "pending"),
          ),
        )
        .returning({ id: diagnosticCentres.id });
      if (!updated) return pendingReviewConflict(reply);
      return { status: request.body.decision };
    },
  );

  app.post<{
    Params: { id: string };
    Body: { decision: ReviewDecision };
  }>(
    "/api/admin/reviews/doctors/:id",
    {
      schema: { params: idParamsSchema, ...decisionSchema },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const admin = await requireAdmin(request, reply, database);
      if (!admin) return;
      const approved = request.body.decision === "approved";
      const updated = await database.db.transaction(async (tx) => {
        const [doctor] = await tx
          .update(doctors)
          .set({
            reviewStatus: request.body.decision,
            isPublished: approved,
            isVerified: approved,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(doctors.id, request.params.id),
              eq(doctors.reviewStatus, "pending"),
            ),
          )
          .returning({ id: doctors.id });
        if (!doctor) return null;
        await tx
          .update(doctorCentres)
          .set({ isActive: approved, updatedAt: new Date() })
          .where(eq(doctorCentres.doctorId, doctor.id));
        await tx
          .update(doctorAccounts)
          .set({
            status: request.body.decision,
            updatedAt: new Date(),
          })
          .where(eq(doctorAccounts.doctorId, doctor.id));
        return doctor;
      });
      if (!updated) return pendingReviewConflict(reply);
      return { status: request.body.decision };
    },
  );

  app.post<{
    Params: { id: string };
    Body: { decision: ReviewDecision };
  }>(
    "/api/admin/reviews/services/:id",
    {
      schema: { params: idParamsSchema, ...decisionSchema },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const admin = await requireAdmin(request, reply, database);
      if (!admin) return;
      const approved = request.body.decision === "approved";
      const [updated] = await database.db
        .update(diagnosticCentreServices)
        .set({
          reviewStatus: request.body.decision,
          isActive: approved,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(diagnosticCentreServices.id, request.params.id),
            eq(diagnosticCentreServices.reviewStatus, "pending"),
          ),
        )
        .returning({ id: diagnosticCentreServices.id });
      if (!updated) return pendingReviewConflict(reply);
      return { status: request.body.decision };
    },
  );
}
