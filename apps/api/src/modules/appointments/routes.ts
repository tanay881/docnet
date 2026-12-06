import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  and,
  eq,
  gt,
  inArray,
  lt,
  sql,
} from "drizzle-orm";
import type { ApiConfig } from "../../config/config.js";
import type { createDatabase } from "../../db/client.js";
import {
  appointments,
  diagnosticCentres,
  doctorCentres,
  doctors,
  partnerAccounts,
  partnerSessions,
  patients,
} from "../../db/schema.js";
import {
  getPatientForSession,
  hashSessionToken,
} from "../auth/service.js";
import { validateAssociationProposal } from "../associations/validation.js";
import {
  bookingHorizonDays,
  dateKeyWithinBookingHorizon,
  generateAppointmentSlots,
  getDateKeyInIndia,
  getLocalDateTimeInIndia,
  type AppointmentSchedule,
} from "./schedule.js";

type DatabaseResources = ReturnType<typeof createDatabase>;

const patientSessionCookie = "docnet_patient_session";
const partnerSessionCookie = "docnet_partner_session";

const availabilitySchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    required: ["doctorId", "centreId", "date"],
    properties: {
      doctorId: { type: "string", format: "uuid" },
      centreId: { type: "string", format: "uuid" },
      date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    },
  },
} as const;

const createAppointmentSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["doctorId", "centreId", "startsAt"],
    properties: {
      doctorId: { type: "string", format: "uuid" },
      centreId: { type: "string", format: "uuid" },
      startsAt: { type: "string", format: "date-time" },
    },
  },
} as const;

const appointmentIdSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["appointmentId"],
    properties: { appointmentId: { type: "string", format: "uuid" } },
  },
} as const;

const decisionSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["decision"],
    properties: { decision: { type: "string", enum: ["confirm", "reject"] } },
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
    if (!origin || !config.webOrigins.includes(origin)) {
      return reply.code(403).send({ error: "Untrusted request origin." });
    }
  };
}

async function getPatient(
  request: FastifyRequest,
  reply: FastifyReply,
  database: DatabaseResources,
) {
  const token = request.cookies[patientSessionCookie];
  if (!token) {
    reply.code(401).send({ error: "Sign in to manage appointments." });
    return null;
  }
  const patient = await getPatientForSession(database.db, token);
  if (!patient) {
    reply.code(401).send({ error: "Your session has expired." });
    return null;
  }
  return patient;
}

async function getPartner(
  request: FastifyRequest,
  reply: FastifyReply,
  database: DatabaseResources,
) {
  const token = request.cookies[partnerSessionCookie];
  if (!token) {
    reply.code(401).send({ error: "Sign in to manage centre appointments." });
    return null;
  }
  const [partner] = await database.db
    .select({
      id: partnerAccounts.id,
      centreId: partnerAccounts.centreId,
      status: partnerAccounts.status,
    })
    .from(partnerSessions)
    .innerJoin(
      partnerAccounts,
      eq(partnerSessions.partnerAccountId, partnerAccounts.id),
    )
    .where(
      and(
        eq(partnerSessions.tokenHash, hashSessionToken(token)),
        gt(partnerSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!partner) {
    reply.code(401).send({ error: "Your session has expired." });
    return null;
  }
  if (partner.status !== "approved") {
    reply.code(403).send({
      error: "Your centre account is waiting for DocNet approval.",
    });
    return null;
  }
  return partner;
}

function validateSchedule(schedule: {
  availableDays: string[];
  startTime: string | null;
  endTime: string | null;
  slotDurationMinutes: number | null;
  consultationFeePaise: number | null;
  consultationMode: string | null;
}): AppointmentSchedule & {
  consultationFeePaise: number;
  consultationMode: "in_clinic" | "online";
} {
  if (
    schedule.startTime === null ||
    schedule.endTime === null ||
    schedule.slotDurationMinutes === null ||
    schedule.consultationFeePaise === null ||
    (schedule.consultationMode !== "in_clinic" &&
      schedule.consultationMode !== "online")
  ) {
    throw new Error("The approved doctor schedule is incomplete.");
  }

  const error = validateAssociationProposal({
    consultationFeePaise: schedule.consultationFeePaise,
    availableDays: schedule.availableDays,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    slotDurationMinutes: schedule.slotDurationMinutes,
    consultationMode: schedule.consultationMode,
    message: null,
  });
  if (error) {
    throw new Error(`The approved doctor schedule is invalid: ${error}`);
  }
  return {
    availableDays: schedule.availableDays,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    slotDurationMinutes: schedule.slotDurationMinutes,
    consultationFeePaise: schedule.consultationFeePaise,
    consultationMode: schedule.consultationMode,
  };
}

function getAvailabilityFilters(
  doctorId: string,
  centreId: string,
) {
  return and(
    eq(doctorCentres.doctorId, doctorId),
    eq(doctorCentres.centreId, centreId),
    eq(doctorCentres.associationStatus, "active"),
    eq(doctorCentres.isActive, true),
    eq(doctors.isPublished, true),
    eq(diagnosticCentres.isActive, true),
    eq(diagnosticCentres.reviewStatus, "approved"),
  );
}

export function registerAppointmentRoutes(
  app: FastifyInstance,
  config: ApiConfig,
  database: DatabaseResources,
): void {
  const requireOrigin = requireTrustedOrigin(config);

  app.get<{
    Querystring: { doctorId: string; centreId: string; date: string };
  }>(
    "/api/appointments/availability",
    {
      schema: availabilitySchema,
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      reply.header("cache-control", "private, no-store");
      if (!dateKeyWithinBookingHorizon(request.query.date)) {
        return reply.code(400).send({
          error: `Choose a date from today through the next ${bookingHorizonDays} days.`,
        });
      }

      const [row] = await database.db
        .select({
          availableDays: doctorCentres.availableDays,
          startTime: doctorCentres.startTime,
          endTime: doctorCentres.endTime,
          slotDurationMinutes: doctorCentres.slotDurationMinutes,
          consultationFeePaise: doctorCentres.consultationFeePaise,
          consultationMode: doctorCentres.consultationMode,
        })
        .from(doctorCentres)
        .innerJoin(doctors, eq(doctorCentres.doctorId, doctors.id))
        .innerJoin(
          diagnosticCentres,
          eq(doctorCentres.centreId, diagnosticCentres.id),
        )
        .where(
          getAvailabilityFilters(request.query.doctorId, request.query.centreId),
        )
        .limit(1);

      if (!row) {
        return reply.code(404).send({
          error: "This doctor is not currently bookable through that centre.",
        });
      }

      const schedule = validateSchedule(row);
      const slots = generateAppointmentSlots(schedule, request.query.date);
      if (slots.length === 0) {
        return {
          date: request.query.date,
          slots: [],
          consultationFeePaise: schedule.consultationFeePaise,
          slotDurationMinutes: schedule.slotDurationMinutes,
          consultationMode: schedule.consultationMode,
        };
      }

      const firstSlot = slots[0];
      const lastSlot = slots.at(-1);
      if (!firstSlot || !lastSlot) {
        throw new Error("Appointment availability returned an invalid slot list.");
      }
      const occupied = await database.db
        .select({
          startsAt: appointments.startsAt,
          endsAt: appointments.endsAt,
        })
        .from(appointments)
        .where(
          and(
            eq(appointments.doctorId, request.query.doctorId),
            inArray(appointments.status, ["pending", "confirmed"]),
            lt(appointments.startsAt, new Date(lastSlot.endsAt)),
            gt(appointments.endsAt, new Date(firstSlot.startsAt)),
          ),
        );
      const slotsAvailable = slots.filter(
        (slot) =>
          !occupied.some(
            (appointment) =>
              appointment.startsAt < new Date(slot.endsAt) &&
              appointment.endsAt > new Date(slot.startsAt),
          ),
      );

      return {
        date: request.query.date,
        slots: slotsAvailable,
        consultationFeePaise: schedule.consultationFeePaise,
        slotDurationMinutes: schedule.slotDurationMinutes,
        consultationMode: schedule.consultationMode,
      };
    },
  );

  app.post<{
    Body: { doctorId: string; centreId: string; startsAt: string };
  }>(
    "/api/appointments",
    {
      schema: createAppointmentSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
    },
    async (request, reply) => {
      const patient = await getPatient(request, reply, database);
      if (!patient) return;

      const requestedStart = new Date(request.body.startsAt);
      const { dateKey } = getLocalDateTimeInIndia(requestedStart);
      if (!dateKeyWithinBookingHorizon(dateKey)) {
        return reply.code(400).send({
          error: `Choose a date from today through the next ${bookingHorizonDays} days.`,
        });
      }

      try {
        const result = await database.db.transaction(async (tx) => {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${request.body.doctorId}, 0))`,
          );
          await tx.execute(sql`
            select 1
            from doctor_centres
            where doctor_id = ${request.body.doctorId}
              and centre_id = ${request.body.centreId}
            for share
          `);

          const [row] = await tx
            .select({
              availableDays: doctorCentres.availableDays,
              startTime: doctorCentres.startTime,
              endTime: doctorCentres.endTime,
              slotDurationMinutes: doctorCentres.slotDurationMinutes,
              consultationFeePaise: doctorCentres.consultationFeePaise,
              consultationMode: doctorCentres.consultationMode,
            })
            .from(doctorCentres)
            .innerJoin(doctors, eq(doctorCentres.doctorId, doctors.id))
            .innerJoin(
              diagnosticCentres,
              eq(doctorCentres.centreId, diagnosticCentres.id),
            )
            .where(
              getAvailabilityFilters(
                request.body.doctorId,
                request.body.centreId,
              ),
            )
            .limit(1);
          if (!row) return { status: "unavailable" as const };

          const schedule = validateSchedule(row);
          const slot = generateAppointmentSlots(schedule, dateKey).find(
            (candidate) =>
              new Date(candidate.startsAt).getTime() ===
              requestedStart.getTime(),
          );
          if (!slot) return { status: "invalid_slot" as const };

          const [conflict] = await tx
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.doctorId, request.body.doctorId),
                inArray(appointments.status, ["pending", "confirmed"]),
                lt(appointments.startsAt, new Date(slot.endsAt)),
                gt(appointments.endsAt, new Date(slot.startsAt)),
              ),
            )
            .limit(1);
          if (conflict) return { status: "taken" as const };

          const [appointment] = await tx
            .insert(appointments)
            .values({
              patientId: patient.id,
              doctorId: request.body.doctorId,
              centreId: request.body.centreId,
              startsAt: new Date(slot.startsAt),
              endsAt: new Date(slot.endsAt),
              consultationFeePaise: schedule.consultationFeePaise,
              slotDurationMinutes: schedule.slotDurationMinutes,
              consultationMode: schedule.consultationMode,
            })
            .returning({
              id: appointments.id,
              startsAt: appointments.startsAt,
              status: appointments.status,
            });
          if (!appointment) {
            throw new Error("Appointment request was not saved.");
          }
          return { status: "created" as const, appointment };
        });

        if (result.status === "unavailable") {
          return reply.code(404).send({
            error: "This doctor is not currently bookable through that centre.",
          });
        }
        if (result.status === "invalid_slot") {
          return reply.code(400).send({
            error: "Choose an available appointment time from the schedule.",
          });
        }
        if (result.status === "taken") {
          return reply.code(409).send({
            error: "That time was just requested. Choose another available time.",
          });
        }
        return reply.code(201).send({
          appointment: result.appointment,
          message: "Your request is waiting for the centre to confirm.",
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          return reply.code(409).send({
            error: "That time was just requested. Choose another available time.",
          });
        }
        throw error;
      }
    },
  );

  app.get("/api/appointments", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const patient = await getPatient(request, reply, database);
    if (!patient) return;
    const now = new Date();
    const data = await database.db
      .select({
        id: appointments.id,
        startsAt: appointments.startsAt,
        endsAt: appointments.endsAt,
        consultationFeePaise: appointments.consultationFeePaise,
        slotDurationMinutes: appointments.slotDurationMinutes,
        consultationMode: appointments.consultationMode,
        status: appointments.status,
        createdAt: appointments.createdAt,
        doctorId: doctors.id,
        doctorName: doctors.name,
        centreId: diagnosticCentres.id,
        centreName: diagnosticCentres.name,
        centreAddress: diagnosticCentres.address,
      })
      .from(appointments)
      .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
      .innerJoin(
        diagnosticCentres,
        eq(appointments.centreId, diagnosticCentres.id),
      )
      .where(eq(appointments.patientId, patient.id))
      .orderBy(sql`${appointments.startsAt} desc`)
      .limit(100);
    return {
      appointments: data.map((appointment) => ({
        ...appointment,
        canCancel:
          (appointment.status === "pending" ||
            appointment.status === "confirmed") &&
          appointment.startsAt > now,
      })),
      now: now.toISOString(),
    };
  });

  app.post<{ Params: { appointmentId: string } }>(
    "/api/appointments/:appointmentId/cancel",
    {
      schema: { params: appointmentIdSchema.params },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const patient = await getPatient(request, reply, database);
      if (!patient) return;
      const [appointment] = await database.db
        .update(appointments)
        .set({ status: "cancelled", cancelledAt: new Date() })
        .where(
          and(
            eq(appointments.id, request.params.appointmentId),
            eq(appointments.patientId, patient.id),
            inArray(appointments.status, ["pending", "confirmed"]),
            gt(appointments.startsAt, new Date()),
          ),
        )
        .returning({ id: appointments.id });
      if (!appointment) {
        return reply.code(404).send({
          error: "This upcoming appointment cannot be cancelled.",
        });
      }
      return { status: "cancelled" };
    },
  );

  app.get("/api/partner/bookings", async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const partner = await getPartner(request, reply, database);
    if (!partner) return;
    const data = await database.db
      .select({
        id: appointments.id,
        startsAt: appointments.startsAt,
        endsAt: appointments.endsAt,
        consultationFeePaise: appointments.consultationFeePaise,
        slotDurationMinutes: appointments.slotDurationMinutes,
        consultationMode: appointments.consultationMode,
        status: appointments.status,
        createdAt: appointments.createdAt,
        doctorId: doctors.id,
        doctorName: doctors.name,
        patientName: patients.fullName,
        patientEmail: patients.email,
        patientPhone: patients.phoneE164,
      })
      .from(appointments)
      .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .where(
        and(
          eq(appointments.centreId, partner.centreId),
          inArray(appointments.status, ["pending", "confirmed", "cancelled"]),
        ),
      )
      .orderBy(sql`${appointments.startsAt} asc`)
      .limit(100);
    return { bookings: data };
  });

  app.patch<{
    Params: { appointmentId: string };
    Body: { decision: "confirm" | "reject" };
  }>(
    "/api/partner/bookings/:appointmentId",
    {
      schema: {
        ...appointmentIdSchema,
        ...decisionSchema,
      },
      preHandler: requireOrigin,
    },
    async (request, reply) => {
      const partner = await getPartner(request, reply, database);
      if (!partner) return;
      const now = new Date();
      const [appointment] = await database.db
        .update(appointments)
        .set({
          status: request.body.decision === "confirm" ? "confirmed" : "rejected",
          reviewedAt: new Date(),
        })
        .where(
          and(
            eq(appointments.id, request.params.appointmentId),
            eq(appointments.centreId, partner.centreId),
            eq(appointments.status, "pending"),
            ...(request.body.decision === "confirm"
              ? [gt(appointments.startsAt, now)]
              : []),
          ),
        )
        .returning({ id: appointments.id });
      if (!appointment) {
        if (request.body.decision === "confirm") {
          const [expiredRequest] = await database.db
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.id, request.params.appointmentId),
                eq(appointments.centreId, partner.centreId),
                eq(appointments.status, "pending"),
                lt(appointments.startsAt, now),
              ),
            )
            .limit(1);
          if (expiredRequest) {
            return reply.code(409).send({
              error: "This appointment time has passed and cannot be confirmed.",
            });
          }
        }
        return reply.code(404).send({
          error: "This pending appointment was not found for your centre.",
        });
      }
      return {
        status: request.body.decision === "confirm" ? "confirmed" : "rejected",
      };
    },
  );
}
