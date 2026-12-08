export type ChatRole = "patient" | "doctor" | "partner";
export type ChatContactType = "doctors" | "centres" | "patients";

export type ChatContact = {
  id: string;
  name: string;
  subtitle: string;
};

export type ChatMessage = {
  id: string;
  senderRole: ChatRole;
  senderName: string;
  message: string;
  createdAt: string;
};

async function requestChat<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? (options.body ? "POST" : "GET"),
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  let result: { error?: string };
  try {
    result = (await response.json()) as { error?: string };
  } catch {
    throw new Error("The chat service returned an unreadable response.");
  }
  if (!response.ok) {
    throw new Error(result.error ?? `Chat request failed (${response.status}).`);
  }
  return result as T;
}

export async function loadChatCount(role: ChatRole): Promise<number> {
  const result = await requestChat<{ count: number }>(`/api/chat/${role}/count`);
  return result.count;
}

function chatPath(
  role: ChatRole,
  contactType: ChatContactType,
  offset: number,
): string {
  const query = new URLSearchParams({
    type: contactType,
    limit: "50",
    offset: String(offset),
  });
  return `/api/chat/${role}/contacts?${query.toString()}`;
}

export async function loadChatContacts(
  role: ChatRole,
  contactType: ChatContactType,
  offset = 0,
) {
  return requestChat<{
    contacts: ChatContact[];
    pagination: { limit: number; offset: number; hasMore: boolean };
  }>(
    chatPath(role, contactType, offset),
  );
}

export function openChatConversation(
  role: ChatRole,
  contactType: ChatContactType,
  counterpartId: string,
) {
  return requestChat<{ conversationId: string }>(
    `/api/chat/${role}/conversations`,
    {
      body: { type: contactType, counterpartId },
    },
  );
}

export async function loadChatMessages(
  role: ChatRole,
  conversationId: string,
) {
  return requestChat<{ messages: ChatMessage[] }>(
    `/api/chat/${role}/conversations/${encodeURIComponent(conversationId)}/messages`,
  );
}

export async function markChatRead(
  role: ChatRole,
  conversationId: string,
): Promise<void> {
  await requestChat<{ read: boolean }>(
    `/api/chat/${role}/conversations/${encodeURIComponent(conversationId)}/read`,
    { body: {} },
  );
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("docnet:chat-count-changed"));
  }
}

export function sendChatMessage(
  role: ChatRole,
  conversationId: string,
  message: string,
) {
  return requestChat<{ sent: boolean }>(
    `/api/chat/${role}/conversations/${encodeURIComponent(conversationId)}/messages`,
    { body: { message } },
  );
}

export function chatEventsUrl(
  role: ChatRole,
  conversationId: string,
): string {
  return `/api/chat/${role}/conversations/${encodeURIComponent(conversationId)}/events`;
}
