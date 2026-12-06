"use client";

import Link from "next/link";
import {
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  decideDoctorPartnerRequest,
  loadDoctorPartnerRequests,
  requestDoctorPartner,
  searchDoctorPartners,
  type DoctorPartnerAssociation,
  type DoctorPartnerCentre,
} from "@/services/doctor";

function priceFromPaise(value: number | null): string {
  return value === null
    ? "Not set"
    : `₹${(value / 100).toFixed(2).replace(/\.00$/, "")}`;
}

function associationLabel(association: DoctorPartnerAssociation): string {
  if (
    association.associationStatus === "active" &&
    association.proposalStatus === "pending_doctor_approval"
  ) {
    return "Updated terms awaiting your approval";
  }
  switch (association.associationStatus) {
    case "pending_partner_review":
      return "Request awaiting centre review";
    case "pending_doctor_approval":
      return "Centre proposal awaiting your approval";
    case "active":
      return "Active";
    case "rejected":
      return "Rejected";
    case "cancelled":
      return "Cancelled";
    default:
      return association.associationStatus;
  }
}

function termsSummary(
  fee: number | null,
  availableDays: string[],
  startTime: string | null,
  endTime: string | null,
  duration: number | null,
  mode: string | null,
) {
  return (
    <>
      <span>
        Fee {priceFromPaise(fee)}
        {availableDays.length ? ` · ${availableDays.join(", ")}` : ""}
        {startTime && endTime ? ` · ${startTime}–${endTime}` : ""}
        {duration ? ` · ${duration}-minute slots` : ""}
        {mode ? ` · ${mode === "in_clinic" ? "In clinic" : "Online"}` : ""}
      </span>
    </>
  );
}

function DoctorAssociationCard({
  association,
  children,
}: {
  association: DoctorPartnerAssociation;
  children?: ReactNode;
}) {
  const proposalPending =
    association.associationStatus === "pending_doctor_approval" ||
    association.proposalStatus === "pending_doctor_approval";

  return (
    <article className="doctor-association-request">
      <div className="doctor-association-request-header">
        <div>
          <h4>{association.centreName}</h4>
          <p>
            {association.address} · {association.locationName},{" "}
            {association.city}
          </p>
        </div>
        <span
          className={`partner-status${association.associationStatus === "active" ? " active" : ""}`}
        >
          {associationLabel(association)}
        </span>
      </div>
      {association.message && (
        <p className="doctor-association-message">
          Message: {association.message}
        </p>
      )}
      {association.associationStatus === "active" && (
        <div className="doctor-approved-terms">
          <strong>Current approved terms</strong>
          {termsSummary(
            association.consultationFeePaise,
            association.availableDays,
            association.startTime,
            association.endTime,
            association.slotDurationMinutes,
            association.consultationMode,
          )}
        </div>
      )}
      {proposalPending && (
        <div className="doctor-proposed-terms">
          <strong>Proposed terms</strong>
          {termsSummary(
            association.proposedFeePaise,
            association.proposedAvailableDays,
            association.proposedStartTime,
            association.proposedEndTime,
            association.proposedSlotDurationMinutes,
            association.proposedConsultationMode,
          )}
          {association.proposedMessage && (
            <span>Message: {association.proposedMessage}</span>
          )}
        </div>
      )}
      {children}
    </article>
  );
}

export type DoctorAssociationView = "active" | "search" | "incoming" | "sent";

export default function DoctorCentreAssociations({
  view = "active",
}: {
  view?: DoctorAssociationView;
}) {
  const [query, setQuery] = useState("");
  const [centres, setCentres] = useState<DoctorPartnerCentre[]>([]);
  const [associations, setAssociations] = useState<DoctorPartnerAssociation[]>(
    [],
  );
  const [selectedCentre, setSelectedCentre] =
    useState<DoctorPartnerCentre | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refreshAssociations = async () => {
    const updated = await loadDoctorPartnerRequests();
    setAssociations(updated);
  };

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      const centreSearch =
        view === "search"
          ? searchDoctorPartners({
              query: query.trim(),
              offset: 0,
              limit: 20,
            })
          : Promise.resolve(null);
      Promise.all([centreSearch, loadDoctorPartnerRequests()])
        .then(([searchResult, requestResult]) => {
          if (!active) return;
          if (searchResult) {
            setCentres(searchResult.data);
            setHasMore(searchResult.pagination.hasMore);
          }
          setAssociations(requestResult);
        })
        .catch((cause: unknown) => {
          if (active) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load diagnostic centre associations.",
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
  }, [query, notice, view]);

  const loadMore = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await searchDoctorPartners({
        query: query.trim(),
        offset: centres.length,
        limit: 20,
      });
      setCentres((current) => {
        const existingIds = new Set(current.map((centre) => centre.id));
        return [
          ...current,
          ...response.data.filter((centre) => !existingIds.has(centre.id)),
        ];
      });
      setHasMore(response.pagination.hasMore);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load more centres.",
      );
    } finally {
      setBusy(false);
    }
  };

  const submitRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCentre) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await requestDoctorPartner(selectedCentre.id, message);
      setSelectedCentre(null);
      setMessage("");
      setNotice(`Your request was sent to ${selectedCentre.name}.`);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not send your request.",
      );
    } finally {
      setBusy(false);
    }
  };

  const decide = async (
    association: DoctorPartnerAssociation,
    decision: "approve" | "reject",
  ) => {
    if (
      decision === "reject" &&
      !window.confirm(
        `Reject the proposal from ${association.centreName}?`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await decideDoctorPartnerRequest(association.centreId, decision, "");
      await refreshAssociations();
      setNotice(
        decision === "approve"
          ? `Terms for ${association.centreName} are approved.`
          : `The proposal from ${association.centreName} was rejected.`,
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update the association.",
      );
    } finally {
      setBusy(false);
    }
  };

  const associationByCentre = new Map(
    associations.map((association) => [
      association.centreId,
      association,
    ]),
  );
  const awaitingApproval = associations.filter(
    (association) =>
      association.associationStatus === "pending_doctor_approval" ||
      (association.associationStatus === "active" &&
        association.proposalStatus === "pending_doctor_approval"),
  );
  const sentRequests = associations.filter(
    (association) =>
      association.initiatedBy === "doctor" &&
      ["pending_partner_review", "rejected", "cancelled"].includes(
        association.associationStatus,
      ),
  );
  const activeAssociations = associations.filter(
    (association) => association.associationStatus === "active",
  );

  const sectionContent = {
    active: {
      title: "My centres",
      description: "Centres currently connected to your doctor profile.",
      empty: "You do not have any active centre associations yet.",
    },
    search: {
      title: "Search and send a request",
      description:
        "Find participating diagnostic centres and request a connection.",
      empty: "No approved diagnostic centres match your search.",
    },
    incoming: {
      title: "Incoming requests",
      description:
        "Review centre invitations and proposed changes to active terms.",
      empty: "You have no centre proposals awaiting your approval.",
    },
    sent: {
      title: "Sent requests",
      description: "Track requests you sent to diagnostic centres.",
      empty: "You have not sent any centre connection requests.",
    },
  }[view];

  return (
    <section
      className="doctor-associations-panel"
      aria-labelledby="doctor-centre-associations"
    >
      <div className="doctor-panel-heading">
        <div>
          <p className="section-kicker">CENTRE CONNECTIONS</p>
          <h2 id="doctor-centre-associations">{sectionContent.title}</h2>
          <p>{sectionContent.description}</p>
        </div>
      </div>
      {notice && (
        <p className="partner-form-message success" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="partner-form-message error" role="alert">
          {error}
        </p>
      )}

      {view === "search" ? (
        <>
          <div className="doctor-centre-search">
            <label>
              Search diagnostic centres
              <input
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Centre name, area, or city"
                value={query}
              />
            </label>
          </div>
          {loading ? (
            <p className="partner-loading" role="status">
              Searching approved centres…
            </p>
          ) : centres.length ? (
            <div className="doctor-centre-list">
              {centres.map((centre) => {
                const association = associationByCentre.get(centre.id) ?? null;
                const canRequest =
                  !association ||
                  association.associationStatus === "rejected" ||
                  association.associationStatus === "cancelled";
                return (
                  <article className="doctor-centre-row" key={centre.id}>
                    <div>
                      <h3>
                        <Link
                          href={`/centres/${encodeURIComponent(centre.id)}`}
                        >
                          {centre.name}
                        </Link>
                      </h3>
                      <p>
                        {centre.address} · {centre.locationName}, {centre.city}
                      </p>
                    </div>
                    {canRequest ? (
                      <button
                        className="button button-small"
                        onClick={() => {
                          setSelectedCentre(centre);
                          setMessage("");
                        }}
                        type="button"
                      >
                        {association ? "Request again" : "Send request"}
                      </button>
                    ) : (
                      <span
                        className={`partner-status${association.associationStatus === "active" ? " active" : ""}`}
                      >
                        {associationLabel(association)}
                      </span>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="partner-empty">
              {error
                ? "Diagnostic centre search is unavailable."
                : sectionContent.empty}
            </p>
          )}
          {!loading && hasMore && (
            <button
              className="button button-outline button-small doctor-centre-load-more"
              disabled={busy}
              onClick={() => void loadMore()}
              type="button"
            >
              {busy ? "Loading…" : "Load more centres"}
            </button>
          )}
          {selectedCentre && (
            <form
              className="doctor-centre-request-form"
              onSubmit={submitRequest}
            >
              <div className="doctor-association-form-heading">
                <div>
                  <p className="section-kicker">CONNECTION REQUEST</p>
                  <h3>Request {selectedCentre.name}</h3>
                </div>
                <button
                  className="partner-text-button"
                  onClick={() => setSelectedCentre(null)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
              <label>
                Message to the centre (optional)
                <textarea
                  maxLength={500}
                  onChange={(event) => setMessage(event.target.value)}
                  rows={3}
                  value={message}
                />
              </label>
              <div className="partner-form-actions">
                <button
                  className="button button-small"
                  disabled={busy}
                  type="submit"
                >
                  {busy ? "Sending…" : "Send connection request"}
                </button>
              </div>
            </form>
          )}
        </>
      ) : loading ? (
        <p className="partner-loading" role="status">
          Loading centre associations…
        </p>
      ) : view === "incoming" ? (
        awaitingApproval.length ? (
          <div className="doctor-centre-list">
            {awaitingApproval.map((association) => (
              <DoctorAssociationCard
                association={association}
                key={association.centreId}
              >
                <div className="partner-list-actions doctor-association-actions">
                  <button
                    className="button button-small"
                    disabled={busy}
                    onClick={() => void decide(association, "approve")}
                    type="button"
                  >
                    Approve terms
                  </button>
                  <button
                    className="partner-text-button danger"
                    disabled={busy}
                    onClick={() => void decide(association, "reject")}
                    type="button"
                  >
                    Reject proposal
                  </button>
                </div>
              </DoctorAssociationCard>
            ))}
          </div>
        ) : (
          <p className="partner-empty">{sectionContent.empty}</p>
        )
      ) : view === "sent" ? (
        sentRequests.length ? (
          <div className="doctor-centre-list">
            {sentRequests.map((association) => (
              <DoctorAssociationCard
                association={association}
                key={association.centreId}
              />
            ))}
          </div>
        ) : (
          <p className="partner-empty">{sectionContent.empty}</p>
        )
      ) : activeAssociations.length ? (
        <div className="doctor-centre-list">
          {activeAssociations.map((association) => (
            <DoctorAssociationCard
              association={association}
              key={association.centreId}
            />
          ))}
        </div>
      ) : (
        <p className="partner-empty">{sectionContent.empty}</p>
      )}
    </section>
  );
}
