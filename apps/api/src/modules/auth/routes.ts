import cookie from "@fastify/cookie";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  createImageKey,
  imageMimeTypes,
  uploadImage,
  uploadLimitBytes,
} from "../image-storage.js";
import type { ApiConfig } from "../../config/config.js";
import type { createDatabase } from "../../db/client.js";
import {
  patientSessions,
  patients,
  phoneOtpChallenges,
} from "../../db/schema.js";
import {
  createSessionToken,
  deletePatientSession,
  getPatientForSession,
  hashPassword,
  hashSessionToken,
  matchesOtp,
  normalizeEmail,
  normalizeIndianPhone,
  requestPhoneOtp,
  verifyLoginPassword,
  type Patient,
} from "./service.js";

const sessionCookieName = "docnet_patient_session";
const sessionMaxAgeSeconds = 30 * 24 * 60 * 60;

type DatabaseResources = ReturnType<typeof createDatabase>;

const signupSchema = {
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

const phoneRequestSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["phone"],
    properties: {
      phone: { type: "string", minLength: 10, maxLength: 20 },
    },
  },
} as const;

const phoneVerifySchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["phone", "code"],
    properties: {
      phone: { type: "string", minLength: 10, maxLength: 20 },
      code: { type: "string", pattern: "^\\d{6}$" },
      fullName: { type: "string", minLength: 2, maxLength: 120 },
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

function publicPatient(patient: Patient) {
  return {
    id: patient.id,
    fullName: patient.fullName,
    imageUrl: patient.imageUrl,
    email: patient.email,
    phone: patient.phoneE164,
    emailVerified: patient.emailVerifiedAt !== null,
    phoneVerified: patient.phoneVerifiedAt !== null,
  };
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

export function registerAuthRoutes(
  app: FastifyInstance,
  config: ApiConfig,
  database: DatabaseResources,
): void {
  app.register(cookie);
  const requireOrigin = requireTrustedOrigin(config);

  app.post<{ Body: { fullName: string; email: string; password: string } }>(
    "/api/auth/signup",
    {
      schema: signupSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 5, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const fullName = request.body.fullName.trim();
      const email = normalizeEmail(request.body.email);
      if (fullName.length < 2) {
        return reply.code(400).send({ error: "Enter your full name." });
      }
      const passwordHash = await hashPassword(request.body.password);

      const token = createSessionToken();
      let patient: Patient;
      try {
        patient = await database.db.transaction(async (tx) => {
          const [created] = await tx
            .insert(patients)
            .values({ fullName, email, passwordHash })
            .returning({
              id: patients.id,
              fullName: patients.fullName,
              imageUrl: patients.imageUrl,
              email: patients.email,
              phoneE164: patients.phoneE164,
              emailVerifiedAt: patients.emailVerifiedAt,
              phoneVerifiedAt: patients.phoneVerifiedAt,
            });
          if (!created) {
            throw new Error("Patient registration returned no account.");
          }
          await tx.insert(patientSessions).values({
            patientId: created.id,
            tokenHash: hashSessionToken(token),
            expiresAt: new Date(Date.now() + sessionMaxAgeSeconds * 1000),
          });
          return created;
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          return reply.code(409).send({
            error: "An account with this email already exists.",
          });
        }
        throw error;
      }

      setSessionCookie(reply, token, config);
      return reply.code(201).send({ patient: publicPatient(patient) });
    },
  );

  app.post<{ Body: { email: string; password: string } }>(
    "/api/auth/login",
    {
      schema: loginSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const [patient] = await database.db
        .select({
          id: patients.id,
          fullName: patients.fullName,
          imageUrl: patients.imageUrl,
          email: patients.email,
          phoneE164: patients.phoneE164,
          emailVerifiedAt: patients.emailVerifiedAt,
          phoneVerifiedAt: patients.phoneVerifiedAt,
          passwordHash: patients.passwordHash,
        })
        .from(patients)
        .where(eq(patients.email, email))
        .limit(1);

      if (
        !(await verifyLoginPassword(
          request.body.password,
          patient?.passwordHash ?? null,
        )) ||
        !patient
      ) {
        return reply.code(401).send({ error: "Email or password is incorrect." });
      }

      const token = createSessionToken();
      await database.db.insert(patientSessions).values({
        patientId: patient.id,
        tokenHash: hashSessionToken(token),
        expiresAt: new Date(Date.now() + sessionMaxAgeSeconds * 1000),
      });
      setSessionCookie(reply, token, config);

      const { passwordHash: _passwordHash, ...safePatient } = patient;
      return { patient: publicPatient(safePatient) };
    },
  );

  app.post<{ Body: { phone: string } }>(
    "/api/auth/phone/request",
    {
      schema: phoneRequestSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 5, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      if (config.phoneOtpMode === "disabled") {
        return reply.code(503).send({
          error: "Phone sign-in is unavailable until an SMS provider is configured.",
        });
      }

      const phone = normalizeIndianPhone(request.body.phone);
      if (!phone) {
        return reply.code(400).send({
          error: "Enter a valid 10-digit Indian mobile number.",
        });
      }

      try {
        const code = await requestPhoneOtp(
          database.db,
          phone,
          config.authSecret,
        );
        return {
          message: "A verification code has been issued.",
          expiresInSeconds: 300,
          developmentCode:
            config.phoneOtpMode === "development" ? code : undefined,
        };
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "PHONE_OTP_RATE_LIMITED"
        ) {
          return reply.code(429).send({
            error: "Please wait before requesting another code.",
          });
        }
        throw error;
      }
    },
  );

  app.post<{
    Body: { phone: string; code: string; fullName?: string };
  }>(
    "/api/auth/phone/verify",
    {
      schema: phoneVerifySchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      if (config.phoneOtpMode === "disabled") {
        return reply.code(503).send({
          error: "Phone sign-in is unavailable until an SMS provider is configured.",
        });
      }

      const phone = normalizeIndianPhone(request.body.phone);
      const fullName = request.body.fullName?.trim();
      if (!phone) {
        return reply.code(400).send({
          error: "Enter a valid 10-digit Indian mobile number.",
        });
      }
      if (request.body.fullName !== undefined && (fullName?.length ?? 0) < 2) {
        return reply.code(400).send({ error: "Enter your full name." });
      }

      const token = createSessionToken();
      const result = await database.db.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${phone}, 0))`,
        );

        const [challenge] = await tx
          .select()
          .from(phoneOtpChallenges)
          .where(eq(phoneOtpChallenges.phoneE164, phone))
          .orderBy(desc(phoneOtpChallenges.createdAt))
          .limit(1)
          .for("update");

        const now = new Date();
        if (
          !challenge ||
          challenge.consumedAt ||
          challenge.expiresAt <= now ||
          challenge.attempts >= 5
        ) {
          return null;
        }

        if (
          !matchesOtp(
            phone,
            request.body.code,
            challenge.codeHash,
            config.authSecret,
          )
        ) {
          const attempts = challenge.attempts + 1;
          await tx
            .update(phoneOtpChallenges)
            .set({
              attempts,
              consumedAt: attempts >= 5 ? now : null,
            })
            .where(eq(phoneOtpChallenges.id, challenge.id));
          return null;
        }

        const [existingPatient] = await tx
          .select({
            id: patients.id,
            fullName: patients.fullName,
            imageUrl: patients.imageUrl,
            email: patients.email,
            phoneE164: patients.phoneE164,
            emailVerifiedAt: patients.emailVerifiedAt,
            phoneVerifiedAt: patients.phoneVerifiedAt,
          })
          .from(patients)
          .where(eq(patients.phoneE164, phone))
          .limit(1)
          .for("update");

        let patient = existingPatient;
        if (!patient) {
          if (!fullName) {
            return { needsName: true as const };
          }
          const [createdPatient] = await tx
            .insert(patients)
            .values({
              fullName,
              phoneE164: phone,
              phoneVerifiedAt: now,
            })
            .returning({
              id: patients.id,
              fullName: patients.fullName,
              imageUrl: patients.imageUrl,
              email: patients.email,
              phoneE164: patients.phoneE164,
              emailVerifiedAt: patients.emailVerifiedAt,
              phoneVerifiedAt: patients.phoneVerifiedAt,
            });
          patient = createdPatient;
        }

        if (!patient) {
          throw new Error("Phone verification returned no patient account.");
        }

        await tx
          .update(phoneOtpChallenges)
          .set({ consumedAt: now })
          .where(eq(phoneOtpChallenges.id, challenge.id));

        await tx.insert(patientSessions).values({
          patientId: patient.id,
          tokenHash: hashSessionToken(token),
          expiresAt: new Date(now.getTime() + sessionMaxAgeSeconds * 1000),
        });

        return { needsName: false as const, patient };
      });

      if (!result) {
        return reply.code(400).send({
          error: "The verification code is invalid or expired. Request a new code.",
        });
      }
      if (result.needsName) {
        return { requiresName: true };
      }

      setSessionCookie(reply, token, config);
      return { patient: publicPatient(result.patient) };
    },
  );

  app.get("/api/auth/me", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const token = request.cookies[sessionCookieName];
    if (!token) {
      return reply.code(401).send({ error: "Sign in to view your account." });
    }

    const patient = await getPatientForSession(database.db, token);
    if (!patient) {
      clearSessionCookie(reply, config);
      return reply.code(401).send({ error: "Your session has expired." });
    }

    return { patient: publicPatient(patient) };
  });

  app.post(
    "/api/auth/images",
    {
      preHandler: requireOrigin,
      config: { rateLimit: { max: 20, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const token = request.cookies[sessionCookieName];
      if (!token) {
        return reply.code(401).send({ error: "Sign in required." });
      }

      const patient = await getPatientForSession(database.db, token);
      if (!patient) {
        clearSessionCookie(reply, config);
        return reply.code(401).send({ error: "Your session has expired." });
      }
      if (!config.imageStorage) {
        return reply.code(503).send({
          error: "S3 image storage is not configured.",
        });
      }

      const file = await request.file();
      if (!file) {
        return reply.code(400).send({ error: "Choose an image to upload." });
      }
      const extension = imageMimeTypes.get(file.mimetype);
      if (!extension) {
        file.file.resume();
        return reply.code(415).send({
          error: "Upload a JPEG, PNG, or WebP image.",
        });
      }

      const body = await file.toBuffer();
      if (body.length === 0) {
        return reply.code(400).send({ error: "The selected image is empty." });
      }
      if (body.length > uploadLimitBytes) {
        return reply.code(413).send({ error: "Images must be 5 MB or smaller." });
      }

      const key = createImageKey(`patients/${patient.id}`, extension);
      const imageUrl = await uploadImage(
        config.imageStorage,
        key,
        body,
        file.mimetype,
      );
      await database.db
        .update(patients)
        .set({ imageUrl, updatedAt: new Date() })
        .where(eq(patients.id, patient.id));

      return reply.code(201).send({ imageUrl });
    },
  );

  app.post(
    "/api/auth/logout",
    { preHandler: requireOrigin },
    async (request, reply) => {
      const token = request.cookies[sessionCookieName];
      if (token) {
        await deletePatientSession(database.db, token);
      }
      clearSessionCookie(reply, config);
      return reply.code(204).send();
    },
  );
}
