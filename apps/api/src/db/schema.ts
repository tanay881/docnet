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
    imageUrl: text("image_url"),
    sourceNote: text("source_note"),
    reviewStatus: varchar("review_status", { length: 20 })
      .notNull()
      .default("approved"),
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
    check(
      "diagnostic_centres_review_status_valid",
      sql`${table.reviewStatus} in ('pending', 'approved', 'rejected')`,
    ),
  ],
);

export const partnerAccounts = pgTable(
  "partner_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    centreId: uuid("centre_id")
      .notNull()
      .references(() => diagnosticCentres.id, { onDelete: "cascade" }),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    email: varchar("email", { length: 254 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("partner_accounts_email_unique").on(table.email),
    index("partner_accounts_centre_status_idx").on(
      table.centreId,
      table.status,
    ),
    check(
      "partner_accounts_status_valid",
      sql`${table.status} in ('pending', 'approved', 'rejected')`,
    ),
  ],
);

export const partnerSessions = pgTable(
  "partner_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    partnerAccountId: uuid("partner_account_id")
      .notNull()
      .references(() => partnerAccounts.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("partner_sessions_token_hash_unique").on(table.tokenHash),
    index("partner_sessions_account_id_idx").on(table.partnerAccountId),
    index("partner_sessions_expires_at_idx").on(table.expiresAt),
  ],
);

export const adminAccounts = pgTable(
  "admin_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    email: varchar("email", { length: 254 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("admin_accounts_email_unique").on(table.email)],
);

export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    adminAccountId: uuid("admin_account_id")
      .notNull()
      .references(() => adminAccounts.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("admin_sessions_token_hash_unique").on(table.tokenHash),
    index("admin_sessions_account_id_idx").on(table.adminAccountId),
    index("admin_sessions_expires_at_idx").on(table.expiresAt),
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
    createdByPartnerAccountId: uuid("created_by_partner_account_id").references(
      () => partnerAccounts.id,
      { onDelete: "set null" },
    ),
    isPublished: boolean("is_published").notNull().default(false),
    isVerified: boolean("is_verified").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    reviewStatus: varchar("review_status", { length: 20 })
      .notNull()
      .default("approved"),
    ...timestamps,
  },
  (table) => [
    index("doctors_published_name_idx").on(table.isPublished, table.name),
    check(
      "doctors_experience_years_nonnegative",
      sql`${table.experienceYears} >= 0`,
    ),
    check(
      "doctors_review_status_valid",
      sql`${table.reviewStatus} in ('pending', 'approved', 'rejected')`,
    ),
  ],
);

export const doctorAccounts = pgTable(
  "doctor_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    doctorId: uuid("doctor_id").references(() => doctors.id, {
      onDelete: "cascade",
    }),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    email: varchar("email", { length: 254 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("doctor_accounts_doctor_id_unique").on(table.doctorId),
    uniqueIndex("doctor_accounts_email_unique").on(table.email),
    check(
      "doctor_accounts_status_valid",
      sql`${table.status} in ('pending', 'approved', 'rejected')`,
    ),
  ],
);

export const doctorSessions = pgTable(
  "doctor_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    doctorAccountId: uuid("doctor_account_id")
      .notNull()
      .references(() => doctorAccounts.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("doctor_sessions_token_hash_unique").on(table.tokenHash),
    index("doctor_sessions_account_id_idx").on(table.doctorAccountId),
    index("doctor_sessions_expires_at_idx").on(table.expiresAt),
  ],
);

export const diagnosticCentreServices = pgTable(
  "diagnostic_centre_services",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    centreId: uuid("centre_id")
      .notNull()
      .references(() => diagnosticCentres.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 160 }).notNull(),
    description: varchar("description", { length: 500 }),
    pricePaise: integer("price_paise"),
    imageUrl: text("image_url"),
    isActive: boolean("is_active").notNull().default(false),
    reviewStatus: varchar("review_status", { length: 20 })
      .notNull()
      .default("pending"),
    ...timestamps,
  },
  (table) => [
    index("diagnostic_centre_services_centre_active_idx").on(
      table.centreId,
      table.isActive,
    ),
    check(
      "diagnostic_centre_services_price_nonnegative",
      sql`${table.pricePaise} >= 0`,
    ),
    check(
      "diagnostic_centre_services_review_status_valid",
      sql`${table.reviewStatus} in ('pending', 'approved', 'rejected')`,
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
