import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, asc, eq, gt } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { ApiConfig } from "../config.js";
import type { createDatabase } from "../db/client.js";
import {
  doctorAccounts,
  doctorSessions,
  doctorSpecialties,
  doctors,
  specialties,
} from "../db/schema.js";
import {
  createSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  verifyLoginPassword,
} from "../auth/service.js";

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
const uploadLimitBytes = 5 * 1024 * 1024;
const imageMimeTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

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
    path: "/api/doctor",
    maxAge: sessionMaxAgeSeconds,
  });
}

function clearSessionCookie(reply: FastifyReply, config: ApiConfig): void {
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
      if (!validateImageUrl(request.body.imageUrl)) {
        return reply.code(400).send({ error: "Doctor image URL must use HTTPS." });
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
      const key = `doctors/${doctor.id}/${randomUUID()}.${extension}`;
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
