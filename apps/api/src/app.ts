import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAdminRoutes } from "./modules/admin/routes.js";
import { registerAppointmentRoutes } from "./modules/appointments/routes.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { registerChatRoutes } from "./modules/chat/routes.js";
import { registerDoctorRoutes } from "./modules/doctors/routes.js";
import { registerPartnerRoutes } from "./modules/partners/routes.js";
import { loadConfig, type ApiConfig } from "./config/config.js";
import {
  createConfiguredDatabase,
  type createDatabase,
} from "./db/client.js";
import {
  getDiagnosticCentre,
  getDoctor,
  listDiagnosticCentres,
  listLocations,
  listSpecialties,
  searchDoctors,
} from "./modules/directory/queries.js";

type DatabaseResources = ReturnType<typeof createDatabase>;

const doctorSearchSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    q: { type: "string", maxLength: 120 },
    specialty: { type: "string", pattern: "^[a-z0-9-]{1,140}$" },
    location: { type: "string", pattern: "^[a-z0-9-]{1,140}$" },
    random: { type: "boolean" },
    limit: { type: "integer", minimum: 1, maximum: 50 },
    offset: { type: "integer", minimum: 0, maximum: 1000000 },
  },
} as const;

const centreSearchSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    limit: { type: "integer", minimum: 1, maximum: 50 },
    offset: { type: "integer", minimum: 0, maximum: 1000000 },
  },
} as const;

export function createApp(
  config: ApiConfig = loadConfig(),
  database: DatabaseResources = createConfiguredDatabase(config),
): FastifyInstance {
  const app = Fastify({
    logger: true,
  });

  app.register(cors, {
    origin: config.webOrigins,
    credentials: true,
  });
  app.register(rateLimit, { global: false });
  app.register(multipart, {
    limits: {
      fileSize: 5 * 1024 * 1024,
      files: 1,
      parts: 2,
    },
  });

  app.get("/api/health", async () => ({
    status: "ok",
    service: "docnet-api",
  }));

  app.get("/api/ready", async (_request, reply) => {
    try {
      await database.pool.query("select 1");
      return { status: "ready", database: "connected" };
    } catch (error) {
      app.log.error(error, "Database readiness check failed.");
      return reply.code(503).send({
        status: "not_ready",
        database: "unavailable",
      });
    }
  });

  app.get<{
    Params: { doctorId: string };
  }>(
    "/api/doctors/:doctorId",
    {
      schema: {
        params: {
          type: "object",
          additionalProperties: false,
          required: ["doctorId"],
          properties: {
            doctorId: { type: "string", format: "uuid" },
          },
        },
      },
    },
    async (request, reply) => {
      const doctor = await getDoctor(database.db, request.params.doctorId);
      if (!doctor) {
        return reply.code(404).send({ error: "Doctor profile not found." });
      }
      return doctor;
    },
  );

  app.get<{
    Querystring: {
      q?: string;
      specialty?: string;
      location?: string;
      random?: boolean;
      limit?: number;
      offset?: number;
    };
  }>(
    "/api/doctors",
    {
      schema: {
        querystring: doctorSearchSchema,
      },
    },
    async (request) =>
      searchDoctors(database.db, {
        q: request.query.q?.trim() || undefined,
        specialty: request.query.specialty,
        location: request.query.location,
        random: request.query.random,
        limit: request.query.limit ?? 20,
        offset: request.query.offset ?? 0,
      }),
  );

  app.get("/api/specialties", async () =>
    listSpecialties(database.db),
  );

  app.get("/api/locations", async () => listLocations(database.db));

  app.get<{
    Querystring: { limit?: number; offset?: number };
  }>(
    "/api/diagnostic-centres",
    { schema: { querystring: centreSearchSchema } },
    async (request) =>
      listDiagnosticCentres(database.db, {
        limit: request.query.limit ?? 20,
        offset: request.query.offset ?? 0,
      }),
  );

  app.get<{ Params: { centreId: string } }>(
    "/api/diagnostic-centres/:centreId",
    {
      schema: {
        params: {
          type: "object",
          additionalProperties: false,
          required: ["centreId"],
          properties: {
            centreId: { type: "string", format: "uuid" },
          },
        },
      },
    },
    async (request, reply) => {
      const centre = await getDiagnosticCentre(
        database.db,
        request.params.centreId,
      );
      if (!centre) {
        return reply.code(404).send({ error: "Diagnostic centre not found." });
      }
      return centre;
    },
  );

  registerAuthRoutes(app, config, database);
  registerAppointmentRoutes(app, config, database);
  registerChatRoutes(app, config, database);
  registerDoctorRoutes(app, config, database);
  registerPartnerRoutes(app, config, database);
  registerAdminRoutes(app, config, database);
  app.addHook("onClose", async () => {
    await database.pool.end();
  });

  return app;
}
