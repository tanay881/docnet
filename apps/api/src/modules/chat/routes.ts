import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  FastifyBaseLogger,
} from "fastify";
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { Pool, PoolClient, Notification } from "pg";
import type { ApiConfig } from "../../config/config.js";
import type { createDatabase } from "../../db/client.js";
import {
  appointments,
  chatConversations,
  chatMessages,
  chatReadStates,
  doctorAccounts,
  doctorCentres,
  doctorSessions,
  doctors,
  diagnosticCentres,
  partnerAccounts,
  partnerSessions,
  patients,
} from "../../db/schema.js";
import { getPatientForSession, hashSessionToken } from "../auth/service.js";

type DatabaseResources = ReturnType<typeof createDatabase>;
type ChatRole = "patient" | "doctor" | "partner";
type ContactType = "doctors" | "centres" | "patients";
type ConversationType =
  | "doctor_patient"
  | "doctor_centre"
  | "centre_patient";
type ChatParticipant =
  | { role: "patient"; id: string }
  | { role: "doctor"; accountId: string; doctorId: string }
  | { role: "partner"; accountId: string; centreId: string };
type ChatContact = {
  id: string;
  name: string;
  subtitle: string;
};

const roleCookieNames: Record<ChatRole, string> = {
  patient: "docnet_patient_session",
  doctor: "docnet_doctor_session",
  partner: "docnet_partner_session",
};

const chatContactsQuerySchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    required: ["type"],
    properties: {
      type: { type: "string", enum: ["doctors", "centres", "patients"] },
      limit: { type: "integer", minimum: 1, maximum: 100 },
      offset: { type: "integer", minimum: 0, maximum: 1000000 },
    },
  },
} as const;

const chatConversationParamsSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["role"],
    properties: {
      role: { type: "string", enum: ["patient", "doctor", "partner"] },
    },
  },
} as const;

const chatConversationIdParamsSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["role", "conversationId"],
    properties: {
      role: { type: "string", enum: ["patient", "doctor", "partner"] },
      conversationId: { type: "string", format: "uuid" },
    },
  },
} as const;

const openConversationSchema = {
  ...chatConversationParamsSchema,
  body: {
    type: "object",
    additionalProperties: false,
    required: ["type", "counterpartId"],
    properties: {
      type: { type: "string", enum: ["doctors", "centres", "patients"] },
      counterpartId: { type: "string", format: "uuid" },
    },
  },
} as const;

const sendMessageSchema = {
  ...chatConversationIdParamsSchema,
  body: {
    type: "object",
    additionalProperties: false,
    required: ["message"],
    properties: {
      message: { type: "string", minLength: 1, maxLength: 4000 },
    },
  },
} as const;

const markReadSchema = {
  ...chatConversationIdParamsSchema,
  body: {
    type: "object",
    additionalProperties: false,
  },
} as const;

const trustedOrigin = (config: ApiConfig) =>
  async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void | FastifyReply> => {
    if (!request.headers.origin || !config.webOrigins.includes(request.headers.origin)) {
      return reply.code(403).send({ error: "Untrusted request origin." });
    }
  };

class ChatEventBroker {
  private readonly subscribers = new Map<string, Set<() => void>>();
  private client: PoolClient | null = null;
  private releaseClient: ((destroy?: boolean) => void) | null = null;
  private connecting: Promise<void> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelayMs = 1000;
  private closed = false;

  constructor(
    private readonly pool: Pool,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async subscribe(
    conversationId: string,
    listener: () => void,
  ): Promise<() => void> {
    const listeners = this.subscribers.get(conversationId) ?? new Set();
    listeners.add(listener);
    this.subscribers.set(conversationId, listeners);
    try {
      await this.ensureListening();
    } catch (error) {
      this.unsubscribe(conversationId, listener);
      throw error;
    }
    return () => this.unsubscribe(conversationId, listener);
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.releaseClient?.();
    this.releaseClient = null;
    this.client = null;
  }

  private unsubscribe(conversationId: string, listener: () => void): void {
    const listeners = this.subscribers.get(conversationId);
    listeners?.delete(listener);
    if (listeners?.size === 0) this.subscribers.delete(conversationId);
  }

  private async ensureListening(): Promise<void> {
    if (this.client) return;
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      const client = await this.pool.connect();
      this.client = client;
      let released = false;
      const releaseClient = (destroy = false) => {
        if (released) return;
        released = true;
        client.release(destroy);
      };
      this.releaseClient = releaseClient;
      client.on("notification", (notification: Notification) => {
        const conversationId = notification.payload;
        if (notification.channel !== "docnet_chat" || !conversationId) return;
        for (const listener of this.subscribers.get(conversationId) ?? []) {
          listener();
        }
      });
      client.on("error", (error: Error) => {
        this.logger.error(error, "Chat event listener lost its database connection.");
        if (this.client === client) this.client = null;
        if (this.releaseClient === releaseClient) this.releaseClient = null;
        releaseClient(true);
        this.scheduleReconnect();
      });

      try {
        await client.query("LISTEN docnet_chat");
        this.retryDelayMs = 1000;
      } catch (error) {
        if (this.client === client) this.client = null;
        if (this.releaseClient === releaseClient) this.releaseClient = null;
        releaseClient(true);
        throw error;
      }
    })();

    try {
      await this.connecting;
    } finally {
      this.connecting = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.retryTimer || this.subscribers.size === 0) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.ensureListening().catch((error: unknown) => {
        this.logger.error(error, "Could not restore live chat updates.");
        this.retryDelayMs = Math.min(this.retryDelayMs * 2, 30_000);
        this.scheduleReconnect();
      });
    }, this.retryDelayMs);
  }
}

function resolveConversationType(
  role: ChatRole,
  contactType: ContactType,
): ConversationType | null {
  if (
    (role === "doctor" && contactType === "patients") ||
    (role === "patient" && contactType === "doctors")
  ) {
    return "doctor_patient";
  }
  if (
    (role === "doctor" && contactType === "centres") ||
    (role === "partner" && contactType === "doctors")
  ) {
    return "doctor_centre";
  }
  if (
    (role === "partner" && contactType === "patients") ||
    (role === "patient" && contactType === "centres")
  ) {
    return "centre_patient";
  }
  return null;
}

async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply,
  role: ChatRole,
  database: DatabaseResources,
): Promise<ChatParticipant | null> {
  const token = request.cookies[roleCookieNames[role]];
  if (!token) {
    reply.code(401).send({ error: "Sign in to use chat." });
    return null;
  }
  const tokenHash = hashSessionToken(token);

  if (role === "patient") {
    const patient = await getPatientForSession(database.db, token);
    if (!patient) {
      reply.code(401).send({ error: "Your session has expired." });
      return null;
    }
    return { role, id: patient.id };
  }

  if (role === "doctor") {
    const [doctor] = await database.db
      .select({
        accountId: doctorAccounts.id,
        doctorId: doctorAccounts.doctorId,
      })
      .from(doctorSessions)
      .innerJoin(
        doctorAccounts,
        eq(doctorSessions.doctorAccountId, doctorAccounts.id),
      )
      .innerJoin(doctors, eq(doctorAccounts.doctorId, doctors.id))
      .where(
        and(
          eq(doctorSessions.tokenHash, tokenHash),
          gt(doctorSessions.expiresAt, new Date()),
          eq(doctorAccounts.status, "approved"),
          eq(doctors.reviewStatus, "approved"),
        ),
      )
      .limit(1);
    if (!doctor || !doctor.doctorId) {
      reply.code(401).send({ error: "Your approved doctor session is required." });
      return null;
    }
    return { role, accountId: doctor.accountId, doctorId: doctor.doctorId };
  }

  const [partner] = await database.db
    .select({
      accountId: partnerAccounts.id,
      centreId: partnerAccounts.centreId,
    })
    .from(partnerSessions)
    .innerJoin(
      partnerAccounts,
      eq(partnerSessions.partnerAccountId, partnerAccounts.id),
    )
    .where(
      and(
        eq(partnerSessions.tokenHash, tokenHash),
        gt(partnerSessions.expiresAt, new Date()),
        eq(partnerAccounts.status, "approved"),
      ),
    )
    .limit(1);
  if (!partner) {
    reply.code(401).send({ error: "Your approved centre session is required." });
    return null;
  }
  return { role, accountId: partner.accountId, centreId: partner.centreId };
}

async function relationshipExists(
  database: DatabaseResources,
  type: ConversationType,
  doctorId: string | null,
  patientId: string | null,
  centreId: string | null,
): Promise<boolean> {
  if (type === "doctor_patient" && doctorId && patientId) {
    const [appointment] = await database.db
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.doctorId, doctorId),
          eq(appointments.patientId, patientId),
        ),
      )
      .limit(1);
    return Boolean(appointment);
  }
  if (type === "doctor_centre" && doctorId && centreId) {
    const [association] = await database.db
      .select({ doctorId: doctorCentres.doctorId })
      .from(doctorCentres)
      .where(
        and(
          eq(doctorCentres.doctorId, doctorId),
          eq(doctorCentres.centreId, centreId),
          eq(doctorCentres.associationStatus, "active"),
          eq(doctorCentres.isActive, true),
        ),
      )
      .limit(1);
    return Boolean(association);
  }
  if (type === "centre_patient" && centreId && patientId) {
    const [appointment] = await database.db
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.centreId, centreId),
          eq(appointments.patientId, patientId),
        ),
      )
      .limit(1);
    return Boolean(appointment);
  }
  return false;
}

async function getConversationForParticipant(
  database: DatabaseResources,
  conversationId: string,
  participant: ChatParticipant,
) {
  const [conversation] = await database.db
    .select()
    .from(chatConversations)
    .where(eq(chatConversations.id, conversationId))
    .limit(1);
  if (!conversation) return null;

  const participantMatches =
    (participant.role === "patient" &&
      conversation.patientId === participant.id) ||
    (participant.role === "doctor" &&
      conversation.doctorId === participant.doctorId) ||
    (participant.role === "partner" &&
      conversation.centreId === participant.centreId);
  if (
    !participantMatches ||
    !(await relationshipExists(
      database,
      conversation.type as ConversationType,
      conversation.doctorId,
      conversation.patientId,
      conversation.centreId,
    ))
  ) {
    return null;
  }
  return conversation;
}

async function loadContacts(
  database: DatabaseResources,
  participant: ChatParticipant,
  type: ContactType,
  limit: number,
  offset: number,
): Promise<ChatContact[]> {
  if (participant.role === "doctor" && type === "centres") {
    return database.db
      .select({
        id: diagnosticCentres.id,
        name: diagnosticCentres.name,
        subtitle: diagnosticCentres.address,
      })
      .from(doctorCentres)
      .innerJoin(
        diagnosticCentres,
        eq(doctorCentres.centreId, diagnosticCentres.id),
      )
      .where(
        and(
          eq(doctorCentres.doctorId, participant.doctorId),
          eq(doctorCentres.associationStatus, "active"),
          eq(doctorCentres.isActive, true),
        ),
      )
      .orderBy(asc(diagnosticCentres.name))
      .limit(limit)
      .offset(offset);
  }
  if (participant.role === "doctor" && type === "patients") {
    return database.db
      .selectDistinct({
        id: patients.id,
        name: patients.fullName,
        subtitle: sql<string>`'Patient'`,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .where(eq(appointments.doctorId, participant.doctorId))
      .orderBy(asc(patients.fullName))
      .limit(limit)
      .offset(offset);
  }
  if (participant.role === "partner" && type === "doctors") {
    return database.db
      .select({
        id: doctors.id,
        name: doctors.name,
        subtitle: sql<string>`'Connected doctor'`,
      })
      .from(doctorCentres)
      .innerJoin(doctors, eq(doctorCentres.doctorId, doctors.id))
      .where(
        and(
          eq(doctorCentres.centreId, participant.centreId),
          eq(doctorCentres.associationStatus, "active"),
          eq(doctorCentres.isActive, true),
        ),
      )
      .orderBy(asc(doctors.name))
      .limit(limit)
      .offset(offset);
  }
  if (participant.role === "partner" && type === "patients") {
    return database.db
      .selectDistinct({
        id: patients.id,
        name: patients.fullName,
        subtitle: sql<string>`'Patient'`,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .where(eq(appointments.centreId, participant.centreId))
      .orderBy(asc(patients.fullName))
      .limit(limit)
      .offset(offset);
  }
  if (participant.role === "patient" && type === "doctors") {
    return database.db
      .selectDistinct({
        id: doctors.id,
        name: doctors.name,
        subtitle: sql<string>`'Doctor'`,
      })
      .from(appointments)
      .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
      .where(eq(appointments.patientId, participant.id))
      .orderBy(asc(doctors.name))
      .limit(limit)
      .offset(offset);
  }
  if (participant.role === "patient" && type === "centres") {
    return database.db
      .selectDistinct({
        id: diagnosticCentres.id,
        name: diagnosticCentres.name,
        subtitle: diagnosticCentres.address,
      })
      .from(appointments)
      .innerJoin(
        diagnosticCentres,
        eq(appointments.centreId, diagnosticCentres.id),
      )
      .where(eq(appointments.patientId, participant.id))
      .orderBy(asc(diagnosticCentres.name))
      .limit(limit)
      .offset(offset);
  }
  return [];
}

async function loadUnreadMessageCount(
  database: DatabaseResources,
  participant: ChatParticipant,
): Promise<number> {
  const readStateFilters = [
    eq(chatReadStates.conversationId, chatConversations.id),
    eq(chatReadStates.participantRole, participant.role),
  ];
  const conversationFilters = [];
  let validRelationships;

  if (participant.role === "doctor") {
    readStateFilters.push(
      eq(chatReadStates.doctorAccountId, participant.accountId),
    );
    conversationFilters.push(eq(chatConversations.doctorId, participant.doctorId));
    validRelationships = or(
      and(
        eq(chatConversations.type, "doctor_patient"),
        exists(
          database.db
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.doctorId, participant.doctorId),
                eq(appointments.patientId, chatConversations.patientId),
              ),
            ),
        ),
      ),
      and(
        eq(chatConversations.type, "doctor_centre"),
        exists(
          database.db
            .select({ id: doctorCentres.doctorId })
            .from(doctorCentres)
            .where(
              and(
                eq(doctorCentres.doctorId, participant.doctorId),
                eq(doctorCentres.centreId, chatConversations.centreId),
                eq(doctorCentres.associationStatus, "active"),
                eq(doctorCentres.isActive, true),
              ),
            ),
        ),
      ),
    );
  } else if (participant.role === "partner") {
    readStateFilters.push(
      eq(chatReadStates.partnerAccountId, participant.accountId),
    );
    conversationFilters.push(eq(chatConversations.centreId, participant.centreId));
    validRelationships = or(
      and(
        eq(chatConversations.type, "doctor_centre"),
        exists(
          database.db
            .select({ id: doctorCentres.doctorId })
            .from(doctorCentres)
            .where(
              and(
                eq(doctorCentres.doctorId, chatConversations.doctorId),
                eq(doctorCentres.centreId, participant.centreId),
                eq(doctorCentres.associationStatus, "active"),
                eq(doctorCentres.isActive, true),
              ),
            ),
        ),
      ),
      and(
        eq(chatConversations.type, "centre_patient"),
        exists(
          database.db
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.centreId, participant.centreId),
                eq(appointments.patientId, chatConversations.patientId),
              ),
            ),
        ),
      ),
    );
  } else {
    readStateFilters.push(eq(chatReadStates.patientId, participant.id));
    conversationFilters.push(eq(chatConversations.patientId, participant.id));
    validRelationships = or(
      and(
        eq(chatConversations.type, "doctor_patient"),
        exists(
          database.db
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.doctorId, chatConversations.doctorId),
                eq(appointments.patientId, participant.id),
              ),
            ),
        ),
      ),
      and(
        eq(chatConversations.type, "centre_patient"),
        exists(
          database.db
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.centreId, chatConversations.centreId),
                eq(appointments.patientId, participant.id),
              ),
            ),
        ),
      ),
    );
  }

  const [result] = await database.db
    .select({ total: count() })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatMessages.conversationId, chatConversations.id),
    )
    .leftJoin(chatReadStates, and(...readStateFilters))
    .where(
      and(
        ...conversationFilters,
        validRelationships,
        ne(chatMessages.senderRole, participant.role),
        or(
          isNull(chatReadStates.lastReadAt),
          gt(chatMessages.createdAt, chatReadStates.lastReadAt),
        ),
      ),
    );
  return result?.total ?? 0;
}

async function markConversationRead(
  database: DatabaseResources,
  conversationId: string,
  participant: ChatParticipant,
): Promise<void> {
  await database.db
    .insert(chatReadStates)
    .values({
      conversationId,
      participantRole: participant.role,
      patientId: participant.role === "patient" ? participant.id : null,
      doctorAccountId:
        participant.role === "doctor" ? participant.accountId : null,
      partnerAccountId:
        participant.role === "partner" ? participant.accountId : null,
      lastReadAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [
        chatReadStates.conversationId,
        chatReadStates.participantRole,
      ],
      set: {
        patientId: participant.role === "patient" ? participant.id : null,
        doctorAccountId:
          participant.role === "doctor" ? participant.accountId : null,
        partnerAccountId:
          participant.role === "partner" ? participant.accountId : null,
        lastReadAt: new Date(),
      },
    });
}

async function openConversation(
  database: DatabaseResources,
  participant: ChatParticipant,
  contactType: ContactType,
  counterpartId: string,
) {
  const type = resolveConversationType(participant.role, contactType);
  if (!type) return null;

  const doctorId =
    type === "doctor_patient"
      ? participant.role === "doctor"
        ? participant.doctorId
        : counterpartId
      : type === "doctor_centre"
        ? participant.role === "doctor"
          ? participant.doctorId
          : counterpartId
        : null;
  const patientId =
    type === "doctor_patient"
      ? participant.role === "patient"
        ? participant.id
        : counterpartId
      : type === "centre_patient"
        ? participant.role === "patient"
          ? participant.id
          : counterpartId
        : null;
  const centreId =
    type === "doctor_centre"
      ? participant.role === "partner"
        ? participant.centreId
        : counterpartId
      : type === "centre_patient"
        ? participant.role === "partner"
          ? participant.centreId
          : counterpartId
        : null;

  if (
    !(await relationshipExists(
      database,
      type,
      doctorId,
      patientId,
      centreId,
    ))
  ) {
    return null;
  }

  await database.db
    .insert(chatConversations)
    .values({ type, doctorId, patientId, centreId })
    .onConflictDoNothing();
  const filters = [eq(chatConversations.type, type)];
  if (doctorId) filters.push(eq(chatConversations.doctorId, doctorId));
  if (patientId) filters.push(eq(chatConversations.patientId, patientId));
  if (centreId) filters.push(eq(chatConversations.centreId, centreId));
  const [conversation] = await database.db
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(and(...filters))
    .limit(1);
  return conversation ?? null;
}

function isChatRole(value: string): value is ChatRole {
  return value === "patient" || value === "doctor" || value === "partner";
}

function trustedParticipant(
  request: FastifyRequest<{ Params: { role: string } }>,
  reply: FastifyReply,
  database: DatabaseResources,
) {
  if (!isChatRole(request.params.role)) {
    reply.code(400).send({ error: "Invalid chat account type." });
    return Promise.resolve(null);
  }
  return authenticate(request, reply, request.params.role, database);
}

export function registerChatRoutes(
  app: FastifyInstance,
  config: ApiConfig,
  database: DatabaseResources,
): void {
  const requireOrigin = trustedOrigin(config);
  const events = new ChatEventBroker(database.pool, app.log);
  app.addHook("onClose", async () => events.close());

  app.get<{ Params: { role: string } }>(
    "/api/chat/:role/count",
    {
      schema: chatConversationParamsSchema,
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const participant = await trustedParticipant(request, reply, database);
      if (!participant) return;
      return { count: await loadUnreadMessageCount(database, participant) };
    },
  );

  app.get<{
    Params: { role: string };
    Querystring: { type: ContactType; limit?: number; offset?: number };
  }>(
    "/api/chat/:role/contacts",
    {
      schema: {
        ...chatConversationParamsSchema,
        ...chatContactsQuerySchema,
      },
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const participant = await trustedParticipant(request, reply, database);
      if (!participant) return;
      if (!resolveConversationType(participant.role, request.query.type)) {
        return reply.code(400).send({ error: "This chat category is not available for your account." });
      }
      const limit = request.query.limit ?? 50;
      const offset = request.query.offset ?? 0;
      const contacts = await loadContacts(
        database,
        participant,
        request.query.type,
        limit + 1,
        offset,
      );
      return {
        contacts: contacts.slice(0, limit),
        pagination: { limit, offset, hasMore: contacts.length > limit },
      };
    },
  );

  app.post<{
    Params: { role: string };
    Body: { type: ContactType; counterpartId: string };
  }>(
    "/api/chat/:role/conversations",
    {
      schema: openConversationSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const participant = await trustedParticipant(request, reply, database);
      if (!participant) return;
      const conversation = await openConversation(
        database,
        participant,
        request.body.type,
        request.body.counterpartId,
      );
      if (!conversation) {
        return reply.code(403).send({
          error: "Chat is available only for an active linked relationship.",
        });
      }
      return { conversationId: conversation.id };
    },
  );

  app.get<{
    Params: { role: string; conversationId: string };
  }>(
    "/api/chat/:role/conversations/:conversationId/messages",
    { schema: chatConversationIdParamsSchema },
    async (request, reply) => {
      const participant = await trustedParticipant(request, reply, database);
      if (!participant) return;
      const conversation = await getConversationForParticipant(
        database,
        request.params.conversationId,
        participant,
      );
      if (!conversation) {
        return reply.code(404).send({ error: "Chat not found." });
      }
      const messages = await database.db
        .select({
          id: chatMessages.id,
          senderRole: chatMessages.senderRole,
          senderName: sql<string>`coalesce(${patients.fullName}, ${doctorAccounts.fullName}, ${partnerAccounts.fullName})`,
          message: chatMessages.message,
          createdAt: chatMessages.createdAt,
        })
        .from(chatMessages)
        .leftJoin(patients, eq(chatMessages.senderPatientId, patients.id))
        .leftJoin(
          doctorAccounts,
          eq(chatMessages.senderDoctorAccountId, doctorAccounts.id),
        )
        .leftJoin(
          partnerAccounts,
          eq(chatMessages.senderPartnerAccountId, partnerAccounts.id),
        )
        .where(eq(chatMessages.conversationId, conversation.id))
        .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
        .limit(100);
      return { messages: messages.reverse() };
    },
  );

  app.post<{
    Params: { role: string; conversationId: string };
    Body: Record<string, never>;
  }>(
    "/api/chat/:role/conversations/:conversationId/read",
    {
      schema: markReadSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const participant = await trustedParticipant(request, reply, database);
      if (!participant) return;
      const conversation = await getConversationForParticipant(
        database,
        request.params.conversationId,
        participant,
      );
      if (!conversation) {
        return reply.code(404).send({ error: "Chat not found." });
      }
      await markConversationRead(database, conversation.id, participant);
      return { read: true };
    },
  );

  app.post<{
    Params: { role: string; conversationId: string };
    Body: { message: string };
  }>(
    "/api/chat/:role/conversations/:conversationId/messages",
    {
      schema: sendMessageSchema,
      preHandler: requireOrigin,
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const participant = await trustedParticipant(request, reply, database);
      if (!participant) return;
      const conversation = await getConversationForParticipant(
        database,
        request.params.conversationId,
        participant,
      );
      if (!conversation) {
        return reply.code(404).send({ error: "Chat not found." });
      }
      const message = request.body.message.trim();
      if (!message) {
        return reply.code(400).send({ error: "Write a message before sending." });
      }

      await database.db.transaction(async (tx) => {
        await tx.insert(chatMessages).values({
          conversationId: conversation.id,
          senderRole: participant.role,
          senderPatientId:
            participant.role === "patient" ? participant.id : null,
          senderDoctorAccountId:
            participant.role === "doctor" ? participant.accountId : null,
          senderPartnerAccountId:
            participant.role === "partner" ? participant.accountId : null,
          message,
        });
        await tx.execute(
          sql`select pg_notify('docnet_chat', ${conversation.id})`,
        );
      });
      return reply.code(201).send({ sent: true });
    },
  );

  app.get<{
    Params: { role: string; conversationId: string };
  }>(
    "/api/chat/:role/conversations/:conversationId/events",
    {
      schema: chatConversationIdParamsSchema,
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const participant = await trustedParticipant(request, reply, database);
      if (!participant) return;
      const conversation = await getConversationForParticipant(
        database,
        request.params.conversationId,
        participant,
      );
      if (!conversation) {
        return reply.code(404).send({ error: "Chat not found." });
      }
      let unsubscribe: (() => void) | null = null;
      let ready = false;
      let queuedEvent = false;
      let revoked = false;
      let closed = false;
      let checkingRelationship = false;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      const cleanup = () => {
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        unsubscribe?.();
        unsubscribe = null;
      };
      const writeEvent = () => {
        if (!ready) {
          queuedEvent = true;
          return;
        }
        if (!closed && !reply.raw.destroyed) {
          reply.raw.write("event: message\ndata: {}\n\n");
        }
      };
      const endAsRevoked = () => {
        revoked = true;
        if (!ready) return;
        if (!closed && !reply.raw.destroyed) {
          reply.raw.write("event: revoked\ndata: {}\n\n");
        }
        cleanup();
        if (!reply.raw.destroyed) reply.raw.end();
      };
      try {
        unsubscribe = await events.subscribe(conversation.id, () => {
          if (checkingRelationship || closed) return;
          checkingRelationship = true;
          void getConversationForParticipant(
            database,
            conversation.id,
            participant,
          )
            .then((stillAuthorized) => {
              if (!stillAuthorized) {
                endAsRevoked();
                return;
              }
              writeEvent();
            })
            .catch((error: unknown) => {
              app.log.error(error, "Could not revalidate a live chat participant.");
              cleanup();
              if (!reply.raw.destroyed) reply.raw.end();
            })
            .finally(() => {
              checkingRelationship = false;
            });
        });
      } catch (error) {
        app.log.error(error, "Could not start live chat updates.");
        return reply.code(503).send({ error: "Live chat updates are temporarily unavailable." });
      }

      reply.hijack();
      reply.raw.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      reply.raw.write(": connected\n\n");

      ready = true;
      if (revoked) {
        endAsRevoked();
        return;
      }
      if (queuedEvent) writeEvent();
      heartbeat = setInterval(() => {
        reply.raw.write(": keep-alive\n\n");
      }, 25_000);
      reply.raw.once("close", cleanup);
    },
  );
}
