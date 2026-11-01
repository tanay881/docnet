import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
};

export const locations = pgTable(
  "locations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    slug: varchar("slug", { length: 140 }).notNull(),
    city: varchar("city", { length: 120 }).notNull(),
    district: varchar("district", { length: 120 }).notNull(),
    state: varchar("state", { length: 120 }).notNull(),
    country: varchar("country", { length: 2 }).notNull().default("IN"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("locations_slug_unique").on(table.slug),
    index("locations_city_idx").on(table.city),
  ],
);

export const specialties = pgTable(
  "specialties",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    slug: varchar("slug", { length: 140 }).notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("specialties_slug_unique").on(table.slug)],
);

export const diagnosticCentres = pgTable(
  "diagnostic_centres",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 180 }).notNull(),
    slug: varchar("slug", { length: 200 }).notNull(),
    address: varchar("address", { length: 300 }).notNull(),
    phoneNumbers: text("phone_numbers")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    sourceNote: text("source_note"),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    isActive: boolean("is_active").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("diagnostic_centres_slug_unique").on(table.slug),
    index("diagnostic_centres_location_active_idx").on(
      table.locationId,
      table.isActive,
    ),
  ],
);

export const doctors = pgTable(
  "doctors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    qualification: varchar("qualification", { length: 240 }),
    experienceYears: integer("experience_years"),
    imageUrl: text("image_url"),
    isPublished: boolean("is_published").notNull().default(false),
    isVerified: boolean("is_verified").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index("doctors_published_name_idx").on(table.isPublished, table.name),
    check(
      "doctors_experience_years_nonnegative",
      sql`${table.experienceYears} >= 0`,
    ),
  ],
);

export const doctorSpecialties = pgTable(
  "doctor_specialties",
  {
    doctorId: uuid("doctor_id")
      .notNull()
      .references(() => doctors.id, { onDelete: "cascade" }),
    specialtyId: uuid("specialty_id")
      .notNull()
      .references(() => specialties.id, { onDelete: "restrict" }),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.doctorId, table.specialtyId] }),
    index("doctor_specialties_specialty_idx").on(table.specialtyId),
  ],
);

export const doctorCentres = pgTable(
  "doctor_centres",
  {
    doctorId: uuid("doctor_id")
      .notNull()
      .references(() => doctors.id, { onDelete: "cascade" }),
    centreId: uuid("centre_id")
      .notNull()
      .references(() => diagnosticCentres.id, { onDelete: "restrict" }),
    consultationFeePaise: integer("consultation_fee_paise"),
    timings: varchar("timings", { length: 180 }),
    isActive: boolean("is_active").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.doctorId, table.centreId] }),
    index("doctor_centres_centre_active_idx").on(
      table.centreId,
      table.isActive,
    ),
    check(
      "doctor_centres_fee_nonnegative",
      sql`${table.consultationFeePaise} >= 0`,
    ),
  ],
);

export const patients = pgTable(
  "patients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    email: varchar("email", { length: 254 }),
    phoneE164: varchar("phone_e164", { length: 16 }),
    passwordHash: text("password_hash"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("patients_email_unique").on(table.email),
    uniqueIndex("patients_phone_e164_unique").on(table.phoneE164),
    check(
      "patients_have_login_identifier",
      sql`${table.email} is not null or ${table.phoneE164} is not null`,
    ),
    check(
      "patients_email_password_pair",
      sql`${table.passwordHash} is null or ${table.email} is not null`,
    ),
  ],
);

export const patientSessions = pgTable(
  "patient_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("patient_sessions_token_hash_unique").on(table.tokenHash),
    index("patient_sessions_patient_id_idx").on(table.patientId),
    index("patient_sessions_expires_at_idx").on(table.expiresAt),
  ],
);

export const phoneOtpChallenges = pgTable(
  "phone_otp_challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    phoneE164: varchar("phone_e164", { length: 16 }).notNull(),
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("phone_otp_challenges_phone_created_idx").on(
      table.phoneE164,
      table.createdAt,
    ),
    index("phone_otp_challenges_expires_at_idx").on(table.expiresAt),
    check(
      "phone_otp_challenges_attempts_nonnegative",
      sql`${table.attempts} >= 0`,
    ),
  ],
);
