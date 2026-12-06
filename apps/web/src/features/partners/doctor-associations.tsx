"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  loadPartnerDoctorRequests,
  proposePartnerDoctorTerms,
  rejectPartnerDoctorRequest,
  searchPartnerDoctors,
  sendPartnerDoctorRequest,
  type AssociationProposalInput,
  type PartnerDoctorAssociation,
  type PartnerDoctorSearchResult,
} from "@/services/partner";

const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

type ViewMode = "search" | "incoming" | "sent";

type TermsDraft = {
  fee: string;
  availableDays: string[];
  startTime: string;
  endTime: string;
  slotDurationMinutes: string;
  consultationMode: "in_clinic" | "online";
  message: string;
};

const emptyTerms: TermsDraft = {
  fee: "",
  availableDays: [],
  startTime: "09:00",
  endTime: "17:00",
  slotDurationMinutes: "15",
  consultationMode: "in_clinic",
  message: "",
};

function priceFromPaise(value: number | null): string {
  return value === null ? "Not set" : `₹${(value / 100).toFixed(2).replace(/\.00$/, "")}`;
}

function statusLabel(status: string, proposalStatus?: string | null): string {
  if (proposalStatus === "pending_doctor_approval") {
    return "Updated terms awaiting doctor approval";
  }
  switch (status) {
    case "pending_partner_review":
      return "Awaiting partner review";
    case "pending_doctor_approval":
      return "Awaiting doctor approval";
    case "active":
      return "Active";
    case "rejected":
      return "Rejected";
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
}

function DoctorTermsForm({
  onSubmit,
  submitLabel,
  busy,
  initialMessage = "",
}: {
  onSubmit: (proposal: AssociationProposalInput) => Promise<void>;
  submitLabel: string;
  busy: boolean;
  initialMessage?: string;
}) {
  const [terms, setTerms] = useState<TermsDraft>({
    ...emptyTerms,
    message: initialMessage,
  });
  const [formError, setFormError] = useState("");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");
    const fee = Number(terms.fee);
    const slotDurationMinutes = Number(terms.slotDurationMinutes);
    if (!Number.isFinite(fee) || fee < 0 || fee > 5_000_000) {
      setFormError("Enter a valid consultation fee.");
      return;
    }
    if (!terms.availableDays.length) {
      setFormError("Choose at least one available day.");
      return;
    }
    if (terms.startTime >= terms.endTime) {
      setFormError("End time must be later than start time.");
      return;
    }
    if (!Number.isInteger(slotDurationMinutes) || slotDurationMinutes < 5) {
      setFormError("Slot duration must be at least 5 minutes.");
      return;
    }
    const [startHour, startMinute] = terms.startTime.split(":").map(Number);
    const [endHour, endMinute] = terms.endTime.split(":").map(Number);
    const availableMinutes =
      endHour! * 60 + endMinute! - (startHour! * 60 + startMinute!);
    if (slotDurationMinutes > availableMinutes || slotDurationMinutes > 240) {
      setFormError("Slot duration must fit within the available time window.");
      return;
    }
    try {
      await onSubmit({
        consultationFeePaise: Math.round(fee * 100),
        availableDays: terms.availableDays,
        startTime: terms.startTime,
        endTime: terms.endTime,
        slotDurationMinutes,
        consultationMode: terms.consultationMode,
        message: terms.message.trim() || null,
      });
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not send this proposal.",
      );
    }
  };

  return (
    <form className="partner-form partner-association-form" onSubmit={handleSubmit}>
      <div className="partner-form-grid">
        <label>
          Consultation fee (₹)
          <input
            min="0"
            onChange={(event) =>
              setTerms({ ...terms, fee: event.target.value })
            }
            required
            step="0.01"
            type="number"
            value={terms.fee}
          />
        </label>
        <label>
          Slot duration
          <select
            onChange={(event) =>
              setTerms({
                ...terms,
                slotDurationMinutes: event.target.value,
              })
            }
            value={terms.slotDurationMinutes}
          >
            {[10, 15, 20, 30, 45, 60].map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} minutes
              </option>
            ))}
          </select>
        </label>
        <label>
          Start time
          <input
            onChange={(event) =>
              setTerms({ ...terms, startTime: event.target.value })
            }
            required
            type="time"
            value={terms.startTime}
          />
        </label>
        <label>
          End time
          <input
            onChange={(event) =>
              setTerms({ ...terms, endTime: event.target.value })
            }
            required
            type="time"
            value={terms.endTime}
          />
        </label>
        <label>
          Consultation mode
          <select
            onChange={(event) =>
              setTerms({
                ...terms,
                consultationMode: event.target.value as TermsDraft["consultationMode"],
              })
            }
            value={terms.consultationMode}
          >
            <option value="in_clinic">In clinic</option>
            <option value="online">Online</option>
          </select>
        </label>
        <label className="partner-form-full">
          Message to the doctor (optional)
          <textarea
            maxLength={500}
            onChange={(event) =>
              setTerms({ ...terms, message: event.target.value })
            }
            rows={2}
            value={terms.message}
          />
        </label>
      </div>
      <fieldset className="partner-availability-days">
        <legend>Available days</legend>
        <div>
          {days.map((day) => (
            <label key={day}>
              <input
                checked={terms.availableDays.includes(day)}
                onChange={(event) =>
                  setTerms({
                    ...terms,
                    availableDays: event.target.checked
                      ? [...terms.availableDays, day]
                      : terms.availableDays.filter((selected) => selected !== day),
                  })
                }
                type="checkbox"
                value={day}
              />
              {day.slice(0, 3)}
            </label>
          ))}
        </div>
      </fieldset>
      {formError && (
        <p className="partner-form-message error" role="alert">
          {formError}
        </p>
      )}
      <div className="partner-form-actions">
        <button className="button button-small" disabled={busy} type="submit">
          {busy ? "Sending…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

function DoctorSummary({
  doctor,
  children,
}: {
  doctor: {
    doctorId: string;
    name: string;
    qualification: string | null;
    experienceYears: number | null;
    imageUrl: string | null;
    specialties: Array<{ id: string; name: string }>;
  };
  children?: ReactNode;
}) {
  return (
    <div className="partner-association-doctor">
      {doctor.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" src={doctor.imageUrl} />
      ) : (
        <div aria-hidden="true">{doctor.name.slice(0, 1)}</div>
      )}
      <section>
        <strong>{doctor.name}</strong>
        <span>
          {doctor.specialties.map(({ name }) => name).join(", ") ||
            "Speciality not listed"}
          {doctor.qualification ? ` · ${doctor.qualification}` : ""}
          {doctor.experienceYears !== null
            ? ` · ${doctor.experienceYears} years' experience`
            : ""}
        </span>
        {children}
      </section>
    </div>
  );
}

export default function PartnerDoctorAssociations({
  mode,
  initialQuery = "",
}: {
  mode: ViewMode;
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [specialty, setSpecialty] = useState("");
  const [results, setResults] = useState<PartnerDoctorSearchResult[]>([]);
  const [incoming, setIncoming] = useState<PartnerDoctorAssociation[]>([]);
  const [sent, setSent] = useState<PartnerDoctorAssociation[]>([]);
  const [selected, setSelected] = useState<PartnerDoctorSearchResult | null>(
    null,
  );
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (mode === "search") {
      let active = true;
      const timer = window.setTimeout(() => {
        setLoading(true);
        setError("");
        searchPartnerDoctors({
          query: query.trim(),
          specialty: specialty.trim(),
          offset: 0,
          limit: 20,
        })
          .then((response) => {
            if (!active) return;
            setResults(response.data);
            setHasMore(response.pagination.hasMore);
          })
          .catch((cause: unknown) => {
            if (active) {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not search doctors.",
              );
            }
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      }, 250);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }

    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      loadPartnerDoctorRequests()
        .then((response) => {
          if (!active) return;
          setIncoming(response.incoming);
          setSent(response.sent);
        })
        .catch((cause: unknown) => {
          if (active) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load doctor requests.",
            );
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [mode, query, specialty, notice]);

  const loadMore = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await searchPartnerDoctors({
        query: query.trim(),
        specialty: specialty.trim(),
        offset: results.length,
        limit: 20,
      });
      setResults((current) => [...current, ...response.data]);
      setHasMore(response.pagination.hasMore);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load more doctors.",
      );
    } finally {
      setBusy(false);
    }
  };

  const submitProposal = async (
    doctorId: string,
    proposal: AssociationProposalInput,
    existingAssociation = false,
  ) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (existingAssociation) {
        await proposePartnerDoctorTerms(doctorId, proposal);
      } else {
        await sendPartnerDoctorRequest(doctorId, proposal);
      }
      setSelected(null);
      setReviewing(null);
      setNotice("Your terms were sent to the doctor for approval.");
      if (mode === "search") {
        const response = await searchPartnerDoctors({
          query: query.trim(),
          specialty: specialty.trim(),
          offset: 0,
          limit: 20,
        });
        setResults(response.data);
        setHasMore(response.pagination.hasMore);
      }
    } catch (cause) {
      throw cause;
    } finally {
      setBusy(false);
    }
  };

  const rejectRequest = async (request: PartnerDoctorAssociation) => {
    if (!window.confirm(`Reject ${request.name}'s request to join this centre?`)) {
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await rejectPartnerDoctorRequest(request.doctorId, "");
      setNotice(`${request.name}'s request was rejected.`);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not reject the request.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (mode === "search") {
    return (
      <section className="partner-panel" aria-labelledby="partner-find-doctors">
        <div className="partner-panel-heading">
          <div>
            <p className="section-kicker">DOCTOR NETWORK</p>
            <h2 id="partner-find-doctors">Find a DocNet doctor</h2>
            <p>Search approved doctor profiles and send association terms for their approval.</p>
          </div>
        </div>
        {notice && <p className="partner-form-message success" role="status">{notice}</p>}
        {error && <p className="partner-form-message error" role="alert">{error}</p>}
        <div className="partner-doctor-search">
          <label>
            Doctor name or qualification
            <input
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search doctors"
              value={query}
            />
          </label>
          <label>
            Speciality
            <input
              onChange={(event) => setSpecialty(event.target.value)}
              placeholder="Optional speciality"
              value={specialty}
            />
          </label>
        </div>
        {loading ? (
          <p className="partner-loading" role="status">Searching approved doctors…</p>
        ) : results.length ? (
          <>
            <div className="partner-list">
              {results.map((doctor) => {
                const association = doctor.associationStatus;
                const canRequest =
                  association === null ||
                  association === "rejected" ||
                  association === "cancelled";
                const canProposeTerms = association === "active";
                return (
                  <article className="partner-list-row" key={doctor.id}>
                    <DoctorSummary
                      doctor={{
                        doctorId: doctor.id,
                        name: doctor.name,
                        qualification: doctor.qualification,
                        experienceYears: doctor.experienceYears,
                        imageUrl: doctor.imageUrl,
                        specialties: doctor.specialties,
                      }}
                    >
                      <button
                        className="partner-text-button"
                        onClick={() =>
                          setExpanded(expanded === doctor.id ? null : doctor.id)
                        }
                        type="button"
                      >
                        {expanded === doctor.id ? "Hide profile" : "View profile"}
                      </button>
                      {expanded === doctor.id && (
                        <p className="partner-association-profile">
                          {doctor.qualification || "Qualifications not provided"}
                          {doctor.experienceYears !== null
                            ? ` · ${doctor.experienceYears} years of experience`
                            : ""}
                        </p>
                      )}
                    </DoctorSummary>
                    <div className="partner-list-actions">
                      {canRequest || canProposeTerms ? (
                        <button
                          className="button button-small"
                          onClick={() => setSelected(doctor)}
                          type="button"
                        >
                          {canProposeTerms ? "Propose updated terms" : "Send request"}
                        </button>
                      ) : (
                        <span className={`partner-status${association === "active" ? " active" : ""}`}>
                          {statusLabel(association)}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
            {hasMore && (
              <button
                className="button button-outline button-small"
                disabled={busy}
                onClick={() => void loadMore()}
                type="button"
              >
                {busy ? "Loading…" : "Load more doctors"}
              </button>
            )}
          </>
        ) : (
          <p className="partner-empty">
            {error ? "Doctor search is unavailable." : "No approved doctors match your search."}
          </p>
        )}
        {selected && (
          <div className="partner-association-request">
            <div className="partner-panel-heading">
              <div>
                <p className="section-kicker">ASSOCIATION TERMS</p>
                <h3>Propose terms for {selected.name}</h3>
              </div>
              <button
                className="partner-text-button"
                onClick={() => setSelected(null)}
                type="button"
              >
                Cancel
              </button>
            </div>
            <DoctorTermsForm
              busy={busy}
              onSubmit={(proposal) =>
                submitProposal(
                  selected.id,
                  proposal,
                  selected.associationStatus === "active",
                )
              }
              submitLabel={
                selected.associationStatus === "active"
                  ? "Submit updated terms"
                  : "Send request to doctor"
              }
            />
          </div>
        )}
      </section>
    );
  }

  if (mode === "incoming") {
    return (
      <section className="partner-panel" aria-labelledby="partner-incoming-requests">
        <div className="partner-panel-heading">
          <div>
            <p className="section-kicker">DOCTOR REQUESTS</p>
            <h2 id="partner-incoming-requests">Incoming requests</h2>
            <p>Review the doctor profile, then propose fee and schedule terms.</p>
          </div>
          <span>{incoming.length} awaiting review</span>
        </div>
        {notice && <p className="partner-form-message success" role="status">{notice}</p>}
        {error && <p className="partner-form-message error" role="alert">{error}</p>}
        {loading ? (
          <p className="partner-loading" role="status">Loading doctor requests…</p>
        ) : incoming.length ? (
          <div className="partner-list">
            {incoming.map((request) => (
              <article className="partner-request-card" key={request.doctorId}>
                <div className="partner-panel-heading">
                  <DoctorSummary
                    doctor={{
                      doctorId: request.doctorId,
                      name: request.name,
                      qualification: request.qualification,
                      experienceYears: request.experienceYears,
                      imageUrl: request.imageUrl,
                      specialties: request.specialties,
                    }}
                  />
                  <span className="partner-status">{statusLabel(request.associationStatus)}</span>
                </div>
                <p className="partner-request-meta">
                  Request received {new Date(request.createdAt).toLocaleDateString()}
                </p>
                {request.message && (
                  <p className="partner-request-message">“{request.message}”</p>
                )}
                <div className="partner-list-actions">
                  <button
                    className="button button-small"
                    onClick={() =>
                      setReviewing(
                        reviewing === request.doctorId ? null : request.doctorId,
                      )
                    }
                    type="button"
                  >
                    {reviewing === request.doctorId ? "Close review" : "Review request"}
                  </button>
                  <button
                    className="partner-text-button danger"
                    disabled={busy}
                    onClick={() => void rejectRequest(request)}
                    type="button"
                  >
                    Reject
                  </button>
                </div>
                {reviewing === request.doctorId && (
                  <DoctorTermsForm
                    busy={busy}
                    initialMessage={request.message ?? ""}
                    onSubmit={(proposal) =>
                      submitProposal(request.doctorId, proposal, true)
                    }
                    submitLabel="Send proposal to doctor"
                  />
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="partner-empty">No doctors are waiting for your review.</p>
        )}
      </section>
    );
  }

  return (
    <section className="partner-panel" aria-labelledby="partner-sent-requests">
      <div className="partner-panel-heading">
        <div>
          <p className="section-kicker">DOCTOR NETWORK</p>
          <h2 id="partner-sent-requests">Sent requests</h2>
          <p>Track invitations and changes that are waiting for doctor approval.</p>
        </div>
        <span>{sent.length} requests</span>
      </div>
      {notice && <p className="partner-form-message success" role="status">{notice}</p>}
      {error && <p className="partner-form-message error" role="alert">{error}</p>}
      {loading ? (
        <p className="partner-loading" role="status">Loading sent requests…</p>
      ) : sent.length ? (
        <div className="partner-list">
          {sent.map((request) => (
            <article className="partner-list-row" key={request.doctorId}>
              <DoctorSummary
                doctor={{
                  doctorId: request.doctorId,
                  name: request.name,
                  qualification: request.qualification,
                  experienceYears: request.experienceYears,
                  imageUrl: request.imageUrl,
                  specialties: request.specialties,
                }}
              />
              <div className="partner-request-terms">
                <span>
                  {priceFromPaise(
                    request.proposedFeePaise ?? request.consultationFeePaise,
                  )}
                  {" · "}
                  {(request.proposedAvailableDays.length
                    ? request.proposedAvailableDays
                    : request.availableDays
                  ).join(", ") || "Schedule not configured"}
                  {request.proposedStartTime || request.startTime
                    ? ` · ${request.proposedStartTime ?? request.startTime}–${request.proposedEndTime ?? request.endTime}`
                    : ""}
                </span>
                {request.proposedMessage && (
                  <span>Message: {request.proposedMessage}</span>
                )}
              </div>
              <span className={`partner-status${request.associationStatus === "active" ? " active" : ""}`}>
                {statusLabel(request.associationStatus, request.proposalStatus)}
              </span>
            </article>
          ))}
        </div>
      ) : (
        <p className="partner-empty">No sent requests yet.</p>
      )}
      <p className="partner-dashboard-note">
        A doctor becomes available to patients only after approving the proposed terms.
      </p>
    </section>
  );
}
