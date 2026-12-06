import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { createDatabase } from "../../db/client.js";
import {
  patientSessions,
  patients,
  phoneOtpChallenges,
} from "../../db/schema.js";

type Database = ReturnType<typeof createDatabase>["db"];

const SCRYPT_OPTIONS = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
} as const;
const passwordKeyLength = 64;

export type Patient = {
  id: string;
  fullName: string;
  imageUrl: string | null;
  email: string | null;
  phoneE164: string | null;
  emailVerifiedAt: Date | null;
  phoneVerifiedAt: Date | null;
};

function deriveKey(
  password: string,
  salt: Buffer,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      passwordKeyLength,
      SCRYPT_OPTIONS,
      (error, derivedKey) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return [
    "scrypt",
    SCRYPT_OPTIONS.N,
    SCRYPT_OPTIONS.r,
    SCRYPT_OPTIONS.p,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  encodedHash: string,
): Promise<boolean> {
  const [algorithm, n, r, p, saltValue, keyValue] = encodedHash.split("$");
  if (
    algorithm !== "scrypt" ||
    n !== String(SCRYPT_OPTIONS.N) ||
    r !== String(SCRYPT_OPTIONS.r) ||
    p !== String(SCRYPT_OPTIONS.p) ||
    !saltValue ||
    !keyValue
  ) {
    return false;
  }

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(saltValue, "base64url");
    expected = Buffer.from(keyValue, "base64url");
  } catch {
    return false;
  }
  if (salt.length !== 16 || expected.length !== passwordKeyLength) {
    return false;
  }

  const actual = await deriveKey(password, salt);
  return timingSafeEqual(actual, expected);
}

export async function verifyLoginPassword(
  password: string,
  passwordHash: string | null,
): Promise<boolean> {
  if (!passwordHash) {
    await deriveKey(password, Buffer.alloc(16));
    return false;
  }
  return verifyPassword(password, passwordHash);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeIndianPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  const nationalNumber = digits.startsWith("91") && digits.length === 12
    ? digits.slice(2)
    : digits;

  return /^[6-9]\d{9}$/.test(nationalNumber)
    ? `+91${nationalNumber}`
    : null;
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function hashOtp(phone: string, code: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`${phone}:${code}`)
    .digest("hex");
}

export function createSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function getPatientForSession(
  db: Database,
  token: string,
): Promise<Patient | null> {
  const [row] = await db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      imageUrl: patients.imageUrl,
      email: patients.email,
      phoneE164: patients.phoneE164,
      emailVerifiedAt: patients.emailVerifiedAt,
      phoneVerifiedAt: patients.phoneVerifiedAt,
    })
    .from(patientSessions)
    .innerJoin(patients, eq(patientSessions.patientId, patients.id))
    .where(
      and(
        eq(patientSessions.tokenHash, hashSessionToken(token)),
        gt(patientSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return row ?? null;
}

export async function deletePatientSession(
  db: Database,
  token: string,
): Promise<void> {
  await db
    .delete(patientSessions)
    .where(eq(patientSessions.tokenHash, hashSessionToken(token)));
}

export function generateOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export async function requestPhoneOtp(
  db: Database,
  phone: string,
  secret: string,
): Promise<string> {
  const code = generateOtp();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);

  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${phone}, 0))`,
    );

    const recentChallenges = await tx
      .select({ createdAt: phoneOtpChallenges.createdAt })
      .from(phoneOtpChallenges)
      .where(
        and(
          eq(phoneOtpChallenges.phoneE164, phone),
          gt(
            phoneOtpChallenges.createdAt,
            new Date(now.getTime() - 60 * 60 * 1000),
          ),
        ),
      )
      .orderBy(desc(phoneOtpChallenges.createdAt))
      .limit(5);

    const mostRecent = recentChallenges[0];
    if (
      recentChallenges.length >= 5 ||
      (mostRecent &&
        now.getTime() - mostRecent.createdAt.getTime() < 60 * 1000)
    ) {
      throw new Error("PHONE_OTP_RATE_LIMITED");
    }

    await tx
      .update(phoneOtpChallenges)
      .set({ consumedAt: now })
      .where(
        and(
          eq(phoneOtpChallenges.phoneE164, phone),
          isNull(phoneOtpChallenges.consumedAt),
        ),
      );

    await tx.insert(phoneOtpChallenges).values({
      phoneE164: phone,
      codeHash: hashOtp(phone, code, secret),
      expiresAt,
    });
  });

  return code;
}

export function matchesOtp(
  phone: string,
  code: string,
  storedHash: string,
  secret: string,
): boolean {
  const actual = Buffer.from(hashOtp(phone, code, secret), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return (
    actual.length === expected.length &&
    timingSafeEqual(actual, expected)
  );
}
