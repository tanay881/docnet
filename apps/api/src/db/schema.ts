import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const centreOpeningDays = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type CentreOpeningHours = Record<
  (typeof centreOpeningDays)[number],
  | { status: "unknown" }
  | { status: "closed" }
  | { status: "open"; opensAt: string; closesAt: string }
>;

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
    openingHours: jsonb("opening_hours")
      .$type<CentreOpeningHours>()
      .notNull()
      .default(
        sql`'{"monday":{"status":"unknown"},"tuesday":{"status":"unknown"},"wednesday":{"status":"unknown"},"thursday":{"status":"unknown"},"friday":{"status":"unknown"},"saturday":{"status":"unknown"},"sunday":{"status":"unknown"}}'::jsonb`,
      ),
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
    associationStatus: varchar("association_status", { length: 32 })
      .notNull()
      .default("pending_partner_review"),
    initiatedBy: varchar("initiated_by", { length: 10 })
      .notNull()
      .default("partner"),
    availableDays: text("available_days")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    startTime: varchar("start_time", { length: 5 }),
    endTime: varchar("end_time", { length: 5 }),
    slotDurationMinutes: integer("slot_duration_minutes"),
    consultationMode: varchar("consultation_mode", { length: 20 }),
    message: varchar("message", { length: 500 }),
    proposalStatus: varchar("proposal_status", { length: 32 }),
    proposedFeePaise: integer("proposed_fee_paise"),
    proposedAvailableDays: text("proposed_available_days")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    proposedStartTime: varchar("proposed_start_time", { length: 5 }),
    proposedEndTime: varchar("proposed_end_time", { length: 5 }),
    proposedSlotDurationMinutes: integer("proposed_slot_duration_minutes"),
    proposedConsultationMode: varchar("proposed_consultation_mode", {
      length: 20,
    }),
    proposedMessage: varchar("proposed_message", { length: 500 }),
    partnerReviewedAt: timestamp("partner_reviewed_at", {
      withTimezone: true,
    }),
    doctorApprovedAt: timestamp("doctor_approved_at", {
      withTimezone: true,
    }),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    rejectionReason: varchar("rejection_reason", { length: 500 }),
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
    check(
      "doctor_centres_association_status_valid",
      sql`${table.associationStatus} in ('pending_partner_review', 'pending_doctor_approval', 'active', 'rejected', 'cancelled')`,
    ),
    check(
      "doctor_centres_initiated_by_valid",
      sql`${table.initiatedBy} in ('doctor', 'partner')`,
    ),
    check(
      "doctor_centres_slot_duration_valid",
      sql`${table.slotDurationMinutes} is null or ${table.slotDurationMinutes} between 5 and 240`,
    ),
    check(
      "doctor_centres_consultation_mode_valid",
      sql`${table.consultationMode} is null or ${table.consultationMode} in ('in_clinic', 'online')`,
    ),
    check(
      "doctor_centres_proposal_status_valid",
      sql`${table.proposalStatus} is null or ${table.proposalStatus} = 'pending_doctor_approval'`,
    ),
    check(
      "doctor_centres_proposed_fee_nonnegative",
      sql`${table.proposedFeePaise} is null or ${table.proposedFeePaise} >= 0`,
    ),
    check(
      "doctor_centres_proposed_slot_duration_valid",
      sql`${table.proposedSlotDurationMinutes} is null or ${table.proposedSlotDurationMinutes} between 5 and 240`,
    ),
    check(
      "doctor_centres_proposed_consultation_mode_valid",
      sql`${table.proposedConsultationMode} is null or ${table.proposedConsultationMode} in ('in_clinic', 'online')`,
    ),
    check(
      "doctor_centres_active_terms_valid",
      sql`${table.associationStatus} <> 'active' or (
        ${table.consultationFeePaise} is not null
        and cardinality(${table.availableDays}) > 0
        and ${table.startTime} is not null
        and ${table.endTime} is not null
        and ${table.slotDurationMinutes} is not null
        and ${table.consultationMode} is not null
        and ${table.doctorApprovedAt} is not null
      )`,
    ),
  ],
);

export const patients = pgTable(
  "patients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    imageUrl: text("image_url"),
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

export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "restrict" }),
    doctorId: uuid("doctor_id")
      .notNull()
      .references(() => doctors.id, { onDelete: "restrict" }),
    centreId: uuid("centre_id")
      .notNull()
      .references(() => diagnosticCentres.id, { onDelete: "restrict" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    consultationFeePaise: integer("consultation_fee_paise").notNull(),
    slotDurationMinutes: integer("slot_duration_minutes").notNull(),
    consultationMode: varchar("consultation_mode", { length: 20 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("appointments_patient_created_idx").on(
      table.patientId,
      table.createdAt,
    ),
    index("appointments_centre_schedule_idx").on(
      table.centreId,
      table.startsAt,
    ),
    index("appointments_doctor_schedule_idx").on(
      table.doctorId,
      table.startsAt,
    ),
    uniqueIndex("appointments_doctor_start_active_unique")
      .on(table.doctorId, table.startsAt)
      .where(sql`${table.status} in ('pending', 'confirmed')`),
    check(
      "appointments_status_valid",
      sql`${table.status} in ('pending', 'confirmed', 'rejected', 'cancelled')`,
    ),
    check(
      "appointments_time_order_valid",
      sql`${table.startsAt} < ${table.endsAt}`,
    ),
    check(
      "appointments_fee_nonnegative",
      sql`${table.consultationFeePaise} >= 0`,
    ),
    check(
      "appointments_slot_duration_valid",
      sql`${table.slotDurationMinutes} between 5 and 240`,
    ),
    check(
      "appointments_consultation_mode_valid",
      sql`${table.consultationMode} in ('in_clinic', 'online')`,
    ),
  ],
);

export const chatConversations = pgTable(
  "chat_conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: varchar("type", { length: 24 }).notNull(),
    doctorId: uuid("doctor_id").references(() => doctors.id, {
      onDelete: "cascade",
    }),
    patientId: uuid("patient_id").references(() => patients.id, {
      onDelete: "cascade",
    }),
    centreId: uuid("centre_id").references(() => diagnosticCentres.id, {
      onDelete: "cascade",
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("chat_conversations_doctor_patient_unique")
      .on(table.doctorId, table.patientId)
      .where(sql`${table.type} = 'doctor_patient'`),
    uniqueIndex("chat_conversations_doctor_centre_unique")
      .on(table.doctorId, table.centreId)
      .where(sql`${table.type} = 'doctor_centre'`),
    uniqueIndex("chat_conversations_centre_patient_unique")
      .on(table.centreId, table.patientId)
      .where(sql`${table.type} = 'centre_patient'`),
    check(
      "chat_conversations_participants_valid",
      sql`(${table.type} = 'doctor_patient' and ${table.doctorId} is not null and ${table.patientId} is not null and ${table.centreId} is null)
        or (${table.type} = 'doctor_centre' and ${table.doctorId} is not null and ${table.centreId} is not null and ${table.patientId} is null)
        or (${table.type} = 'centre_patient' and ${table.centreId} is not null and ${table.patientId} is not null and ${table.doctorId} is null)`,
    ),
  ],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    senderRole: varchar("sender_role", { length: 12 }).notNull(),
    senderPatientId: uuid("sender_patient_id").references(() => patients.id, {
      onDelete: "cascade",
    }),
    senderDoctorAccountId: uuid("sender_doctor_account_id").references(
      () => doctorAccounts.id,
      { onDelete: "cascade" },
    ),
    senderPartnerAccountId: uuid("sender_partner_account_id").references(
      () => partnerAccounts.id,
      { onDelete: "cascade" },
    ),
    message: varchar("message", { length: 4000 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("chat_messages_conversation_created_idx").on(
      table.conversationId,
      table.createdAt,
    ),
    check(
      "chat_messages_sender_valid",
      sql`(${table.senderRole} = 'patient' and ${table.senderPatientId} is not null and ${table.senderDoctorAccountId} is null and ${table.senderPartnerAccountId} is null)
        or (${table.senderRole} = 'doctor' and ${table.senderDoctorAccountId} is not null and ${table.senderPatientId} is null and ${table.senderPartnerAccountId} is null)
        or (${table.senderRole} = 'partner' and ${table.senderPartnerAccountId} is not null and ${table.senderPatientId} is null and ${table.senderDoctorAccountId} is null)`,
    ),
    check("chat_messages_text_not_empty", sql`length(trim(${table.message})) > 0`),
  ],
);

export const chatReadStates = pgTable(
  "chat_read_states",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    participantRole: varchar("participant_role", { length: 12 }).notNull(),
    patientId: uuid("patient_id").references(() => patients.id, {
      onDelete: "cascade",
    }),
    doctorAccountId: uuid("doctor_account_id").references(
      () => doctorAccounts.id,
      { onDelete: "cascade" },
    ),
    partnerAccountId: uuid("partner_account_id").references(
      () => partnerAccounts.id,
      { onDelete: "cascade" },
    ),
    lastReadAt: timestamp("last_read_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.conversationId, table.participantRole],
    }),
    check(
      "chat_read_states_participant_valid",
      sql`(${table.participantRole} = 'patient' and ${table.patientId} is not null and ${table.doctorAccountId} is null and ${table.partnerAccountId} is null)
        or (${table.participantRole} = 'doctor' and ${table.doctorAccountId} is not null and ${table.patientId} is null and ${table.partnerAccountId} is null)
        or (${table.participantRole} = 'partner' and ${table.partnerAccountId} is not null and ${table.patientId} is null and ${table.doctorAccountId} is null)`,
    ),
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
