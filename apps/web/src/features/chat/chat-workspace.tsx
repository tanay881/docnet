"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  chatEventsUrl,
  loadChatContacts,
  loadChatMessages,
  markChatRead,
  openChatConversation,
  sendChatMessage,
  type ChatContact,
  type ChatContactType,
  type ChatMessage,
  type ChatRole,
} from "@/services/chat";

type ActiveConversation = {
  contact: ChatContact;
  id: string;
};

const categoryLabels: Record<ChatContactType, string> = {
  doctors: "doctors",
  centres: "centres",
  patients: "patients",
};

function chatHeading(role: ChatRole, type: ChatContactType): string {
  if (role === "doctor") {
    return type === "centres" ? "Chat with centres" : "Chat with patients";
  }
  if (role === "partner") {
    return type === "doctors" ? "Chat with doctors" : "Chat with patients";
  }
  return type === "doctors" ? "Chat with doctors" : "Chat with centres";
}

function messageTime(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    day: "numeric",
    month: "short",
  }).format(new Date(value));
}

export default function ChatWorkspace({
  role,
  contactType,
}: {
  role: ChatRole;
  contactType: ChatContactType;
}) {
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [hasMoreContacts, setHasMoreContacts] = useState(false);
  const [active, setActive] = useState<ActiveConversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loadingContacts, setLoadingContacts] = useState(true);
  const [loadingConversationId, setLoadingConversationId] = useState<string | null>(
    null,
  );
  const [openingContactId, setOpeningContactId] = useState<string | null>(null);
  const [loadingMoreContacts, setLoadingMoreContacts] = useState(false);
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState(false);
  const [error, setError] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeConversationIdRef = useRef<string | null>(null);

  useEffect(() => {
    let activeRequest = true;
    loadChatContacts(role, contactType)
      .then((result) => {
        if (activeRequest) {
          setContacts(result.contacts);
          setHasMoreContacts(result.pagination.hasMore);
        }
      })
      .catch((cause: unknown) => {
        if (activeRequest) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load eligible chat contacts.",
          );
        }
      })
      .finally(() => {
        if (activeRequest) setLoadingContacts(false);
      });
    return () => {
      activeRequest = false;
    };
  }, [contactType, role]);

  const refreshMessages = useCallback(async () => {
    if (!active) return;
    const conversationId = active.id;
    const result = await loadChatMessages(role, conversationId);
    if (activeConversationIdRef.current === conversationId) {
      setMessages(result.messages);
      await markChatRead(role, conversationId);
    }
  }, [active, role]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    const initialLoad = window.setTimeout(() => {
      void refreshMessages()
        .catch((cause: unknown) => {
          if (current) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load messages.",
            );
          }
        })
        .finally(() => {
          if (current) {
            setLoadingConversationId((currentId) =>
              currentId === active.id ? null : currentId,
            );
          }
        });
    }, 0);

    const source = new EventSource(chatEventsUrl(role, active.id));
    source.addEventListener("open", () => {
      if (current) setLive(true);
    });
    source.addEventListener("message", () => {
      if (!current || document.visibilityState !== "visible") return;
      void refreshMessages().catch((cause: unknown) => {
        if (current) {
          setError(
            cause instanceof Error ? cause.message : "Could not refresh messages.",
          );
        }
      });
    });
    const refreshWhenVisible = () => {
      if (!current || document.visibilityState !== "visible") return;
      void refreshMessages().catch((cause: unknown) => {
        if (current) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not refresh messages.",
          );
        }
      });
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    source.addEventListener("revoked", () => {
      if (current) {
        setLive(false);
        setError(
          "This chat is no longer available because its linked relationship has ended.",
        );
      }
      source.close();
    });
    source.addEventListener("error", () => {
      if (current) setLive(false);
    });
    return () => {
      current = false;
      window.clearTimeout(initialLoad);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      source.close();
    };
  }, [active, refreshMessages, role]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const selectContact = async (contact: ChatContact) => {
    setOpeningContactId(contact.id);
    setError("");
    setLive(false);
    try {
      const { conversationId } = await openChatConversation(
        role,
        contactType,
        contact.id,
      );
      activeConversationIdRef.current = conversationId;
      setMessages([]);
      setLoadingConversationId(conversationId);
      setActive({ contact, id: conversationId });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not open this conversation.",
      );
    } finally {
      setOpeningContactId(null);
    }
  };

  const loadMoreContacts = async () => {
    setLoadingMoreContacts(true);
    setError("");
    try {
      const result = await loadChatContacts(role, contactType, contacts.length);
      setContacts((current) => {
        const existingIds = new Set(current.map((contact) => contact.id));
        return [
          ...current,
          ...result.contacts.filter((contact) => !existingIds.has(contact.id)),
        ];
      });
      setHasMoreContacts(result.pagination.hasMore);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load more chat contacts.",
      );
    } finally {
      setLoadingMoreContacts(false);
    }
  };

  const submitMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!active || !draft.trim()) return;
    setSending(true);
    setError("");
    try {
      await sendChatMessage(role, active.id, draft.trim());
      setDraft("");
      await refreshMessages();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not send this message.",
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="chat-workspace" aria-labelledby="chat-workspace-title">
      <header className="chat-workspace-heading">
        <div>
          <p className="section-kicker">PRIVATE MESSAGES</p>
          <h2 id="chat-workspace-title">{chatHeading(role, contactType)}</h2>
          <p>
            Chat is available only with people connected through your
            appointments or active centre associations.
          </p>
        </div>
        <span className={`chat-live-status${live ? " connected" : ""}`}>
          <span aria-hidden="true" />
          {live ? "Live updates on" : "Live updates reconnecting"}
        </span>
      </header>

      {error && (
        <p className="partner-form-message error" role="alert">
          {error}
        </p>
      )}

      <div className="chat-workspace-layout">
        <aside className="chat-contact-panel" aria-label={`${categoryLabels[contactType]} to chat with`}>
          <h3>{contactType === "patients" ? "Patients" : contactType === "centres" ? "Centres" : "Doctors"}</h3>
          {loadingContacts ? (
            <p className="partner-loading" role="status">Loading contacts…</p>
          ) : contacts.length ? (
            <div className="chat-contact-list">
              {contacts.map((contact) => (
                <button
                  aria-pressed={active?.contact.id === contact.id}
                  className="chat-contact"
                  disabled={openingContactId !== null || sending}
                  key={contact.id}
                  onClick={() => void selectContact(contact)}
                  type="button"
                >
                  <span className="chat-contact-avatar" aria-hidden="true">
                    {contact.name
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toLocaleUpperCase())
                      .join("")}
                  </span>
                  <span className="chat-contact-copy">
                    <strong>{contact.name}</strong>
                    <small>{contact.subtitle}</small>
                  </span>
                  {openingContactId === contact.id && (
                    <span className="chat-contact-opening">…</span>
                  )}
                </button>
              ))}
              {hasMoreContacts && (
                <button
                  className="chat-load-more"
                  disabled={loadingMoreContacts}
                  onClick={() => void loadMoreContacts()}
                  type="button"
                >
                  {loadingMoreContacts ? "Loading…" : "Load more"}
                </button>
              )}
            </div>
          ) : (
            <p className="chat-empty-contacts">
              No linked {categoryLabels[contactType]} are available to chat
              with yet.
            </p>
          )}
        </aside>

        <div className="chat-thread-panel">
          {active ? (
            <>
              <header className="chat-thread-heading">
                <div>
                  <h3>{active.contact.name}</h3>
                  <p>{active.contact.subtitle}</p>
                </div>
                <span className={`chat-thread-connection${live ? " connected" : ""}`}>
                  {live ? "Connected" : "Reconnecting"}
                </span>
              </header>
              <div className="chat-message-list" aria-live="polite">
                {loadingConversationId === active.id && !messages.length ? (
                  <p className="partner-loading" role="status">Loading messages…</p>
                ) : messages.length ? (
                  messages.map((message) => (
                    <article
                      className={`chat-message${message.senderRole === role ? " mine" : ""}`}
                      key={message.id}
                    >
                      <div className="chat-message-meta">
                        <strong>{message.senderRole === role ? "You" : message.senderName}</strong>
                        <time dateTime={message.createdAt}>
                          {messageTime(message.createdAt)}
                        </time>
                      </div>
                      <p>{message.message}</p>
                    </article>
                  ))
                ) : (
                  <p className="chat-thread-empty">
                    This conversation is ready. Send a message to get started.
                  </p>
                )}
                <div ref={messagesEndRef} />
              </div>
              <form className="chat-compose-form" onSubmit={submitMessage}>
                <label className="visually-hidden" htmlFor="chat-message">
                  Write a message
                </label>
                <textarea
                  id="chat-message"
                  maxLength={4000}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="Write a message…"
                  required
                  rows={2}
                  value={draft}
                />
                <button
                  className="button button-small"
                  disabled={sending || !draft.trim()}
                  type="submit"
                >
                  {sending ? "Sending…" : "Send"}
                </button>
              </form>
            </>
          ) : (
            <div className="chat-no-selection">
              <span className="chat-no-selection-icon" aria-hidden="true">↗</span>
              <h3>Choose a conversation</h3>
              <p>Select a linked {categoryLabels[contactType].slice(0, -1)} to start or continue a private chat.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
