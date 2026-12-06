"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  AdminRequestError,
  decideAdminReview,
  loadAdminDirectory,
  loadAdminReviews,
  loadAdminSession,
  signInAdmin,
  signOutAdmin,
  type AdminAccount,
  type AdminCentreDirectoryEntry,
  type AdminDirectory,
  type AdminDoctorDirectoryEntry,
  type AdminDirectoryServiceEntry,
  type AdminReviewQueues,
  type CentreReview,
  type DoctorReview,
  type PartnerAccessReview,
  type ReviewQueueName,
  type ServiceReview,
} from "@/services/admin";

const queueLabels: Record<ReviewQueueName, string> = {
  partners: "Partner access",
  centres: "Centres",
  doctors: "Doctors",
  services: "Services",
};

const queueDescriptions: Record<ReviewQueueName, string> = {
  partners: "Review requests from diagnostic centre partners.",
  centres: "Review centre details and changes before they go public.",
  doctors: "Review doctor profiles and credentials before publication.",
  services: "Review diagnostic services and pricing submitted by centres.",
};

function displayDate(value: string) {
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function displayPrice(value: number | null) {
  return value === null
    ? "Not provided"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
      }).format(value / 100);
}

function ReviewCard({
  title,
  children,
  date,
  itemKey,
  busy,
  onDecision,
}: {
  title: string;
  children: ReactNode;
  date: string;
  itemKey: string;
  busy: boolean;
  onDecision: (decision: "approved" | "rejected") => void;
}) {
  return (
    <article className="admin-review-card">
      <div className="admin-review-card-main">
        <p className="admin-review-date">Submitted {displayDate(date)}</p>
        <h3>{title}</h3>
        <div className="admin-review-details">{children}</div>
      </div>
      <div className="admin-review-actions">
        <button
          className="button button-small admin-approve"
          disabled={busy}
          onClick={() => onDecision("approved")}
          type="button"
        >
          Approve
        </button>
        <button
          className="button button-small admin-reject"
          disabled={busy}
          onClick={() => onDecision("rejected")}
          type="button"
        >
          Reject
        </button>
      </div>
      <span className="admin-review-key">{itemKey}</span>
    </article>
  );
}

function PartnerReview({ item }: { item: PartnerAccessReview }) {
  return (
    <>
      <p>{item.fullName} · {item.email}</p>
      <p>
        {item.centreName} · {item.location}, {item.city}
      </p>
    </>
  );
}

function CentreReviewDetails({ item }: { item: CentreReview }) {
  return (
    <>
      <p>{item.address}</p>
      <p>
        {item.location}, {item.city}, {item.state}
        {item.phoneNumbers.length > 0
          ? ` · ${item.phoneNumbers.join(", ")}`
          : ""}
      </p>
      {item.imageUrl && (
        <a href={item.imageUrl} rel="noreferrer" target="_blank">
          View submitted centre photo
        </a>
      )}
    </>
  );
}

function DoctorReviewDetails({ item }: { item: DoctorReview }) {
  return (
    <>
      <p>
        {[...item.specialties, item.qualification]
          .filter(Boolean)
          .join(" · ") || "Speciality or qualifications not provided"}
      </p>
      {item.experienceYears !== null && (
        <p>Experience: {item.experienceYears} years</p>
      )}
      {item.partnerName && <p>Submitted by {item.partnerName}</p>}
      {item.doctorAccountEmail && (
        <p>
          Doctor account: {item.doctorAccountName} · {item.doctorAccountEmail}
        </p>
      )}
      {item.centres.map((centre) => (
        <p key={`${centre.name}-${centre.location}`}>
          {centre.name} · {centre.location}, {centre.city}
          {" · "}Fee: {displayPrice(centre.consultationFeePaise)}
          {centre.timings ? ` · ${centre.timings}` : ""}
        </p>
      ))}
      {item.imageUrl && (
        <a href={item.imageUrl} rel="noreferrer" target="_blank">
          View submitted doctor photo
        </a>
      )}
    </>
  );
}

function ServiceReviewDetails({ item }: { item: ServiceReview }) {
  return (
    <>
      <p>{item.description || "No description provided"}</p>
      <p>
        {item.centreName} · {item.location}, {item.city}
        {" · "}Price: {displayPrice(item.pricePaise)}
      </p>
      {item.imageUrl && (
        <a href={item.imageUrl} rel="noreferrer" target="_blank">
          View submitted service photo
        </a>
      )}
    </>
  );
}

function associationLabel(status: string) {
  switch (status) {
    case "pending_partner_review":
      return "Awaiting centre review";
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

function associationSchedule(item: {
  consultationFeePaise: number | null;
  timings: string | null;
  availableDays: string[];
  startTime: string | null;
  endTime: string | null;
  slotDurationMinutes: number | null;
  consultationMode: string | null;
}) {
  const schedule = [
    item.availableDays.length ? item.availableDays.join(", ") : null,
    item.startTime && item.endTime
      ? `${item.startTime}–${item.endTime}`
      : item.timings,
    item.slotDurationMinutes
      ? `${item.slotDurationMinutes}-minute slots`
      : null,
    item.consultationMode
      ? item.consultationMode === "in_clinic"
        ? "In clinic"
        : "Online"
      : null,
  ].filter(Boolean);

  return `Fee ${displayPrice(item.consultationFeePaise)}${
    schedule.length ? ` · ${schedule.join(" · ")}` : " · Schedule not provided"
  }`;
}

function DoctorDirectoryCard({ item }: { item: AdminDoctorDirectoryEntry }) {
  return (
    <details className="admin-directory-card">
      <summary className="admin-directory-card-summary">
        <div className="admin-directory-identity">
          <h3>{item.name}</h3>
          <span>
            {item.specialties.join(", ") || "Speciality not provided"}
            {item.qualification ? ` · ${item.qualification}` : ""}
          </span>
        </div>
        <div className="admin-directory-metrics">
          <span>
            <strong>Active centres</strong>
            {item.activeCentreCount}
          </span>
          <span>
            <strong>Total associations</strong>
            {item.totalCentreCount}
          </span>
          <span>
            <strong>Bookings</strong>
            Not tracked
          </span>
        </div>
        <span className={`admin-directory-status ${item.reviewStatus}`}>
          {item.reviewStatus}
        </span>
      </summary>
      <div className="admin-directory-card-details">
        <div className="admin-directory-profile-grid">
          <div>
            <span>Qualification</span>
            <strong>{item.qualification || "Not provided"}</strong>
          </div>
          <div>
            <span>Experience</span>
            <strong>
              {item.experienceYears === null
                ? "Not provided"
                : `${item.experienceYears} years`}
            </strong>
          </div>
          <div>
            <span>Doctor account</span>
            <strong>
              {item.accountName
                ? `${item.accountName}${item.accountEmail ? ` · ${item.accountEmail}` : ""}`
                : "No account linked"}
            </strong>
          </div>
          <div>
            <span>Publication</span>
            <strong>
              {item.isPublished ? "Published" : "Not published"}
              {item.isVerified ? " · Verified" : ""}
              {item.isDemo ? " · Demo record" : ""}
            </strong>
          </div>
        </div>
        <div className="admin-directory-associations">
          <h4>Centre associations ({item.centres.length})</h4>
          {item.centres.length ? (
            item.centres.map((centre) => (
              <div
                className="admin-directory-association"
                key={`${item.id}-${centre.id}`}
              >
                <div>
                  <strong>{centre.name}</strong>
                  <span>
                    {centre.location}, {centre.city}
                  </span>
                </div>
                <span>{associationSchedule(centre)}</span>
                <span
                  className={`admin-directory-status ${centre.associationStatus}`}
                >
                  {associationLabel(centre.associationStatus)}
                </span>
              </div>
            ))
          ) : (
            <p>No centre associations.</p>
          )}
        </div>
      </div>
    </details>
  );
}

function CentreDirectoryCard({ item }: { item: AdminCentreDirectoryEntry }) {
  return (
    <details className="admin-directory-card">
      <summary className="admin-directory-card-summary">
        <div className="admin-directory-identity">
          <h3>{item.name}</h3>
          <span>
            {item.location}, {item.city}, {item.state}
          </span>
        </div>
        <div className="admin-directory-metrics">
          <span>
            <strong>Active doctors</strong>
            {item.activeDoctorCount}
          </span>
          <span>
            <strong>Active services</strong>
            {item.activeServiceCount}
          </span>
          <span>
            <strong>Bookings</strong>
            Not tracked
          </span>
        </div>
        <span
          className={`admin-directory-status ${item.isActive ? "active" : item.reviewStatus}`}
        >
          {item.isActive ? "Active" : item.reviewStatus}
        </span>
      </summary>
      <div className="admin-directory-card-details">
        <div className="admin-directory-profile-grid">
          <div>
            <span>Address</span>
            <strong>{item.address}</strong>
          </div>
          <div>
            <span>Contact numbers</span>
            <strong>
              {item.phoneNumbers.length
                ? item.phoneNumbers.join(", ")
                : "Not provided"}
            </strong>
          </div>
          <div>
            <span>Centre status</span>
            <strong>
              {item.isActive ? "Active and published" : item.reviewStatus}
              {item.isDemo ? " · Demo record" : ""}
            </strong>
          </div>
        </div>
        <div className="admin-directory-associations">
          <h4>Partner accounts ({item.partners.length})</h4>
          {item.partners.length ? (
            item.partners.map((partner) => (
              <div
                className="admin-directory-association"
                key={`${item.id}-${partner.email}`}
              >
                <div>
                  <strong>{partner.fullName}</strong>
                  <span>{partner.email}</span>
                </div>
                <span>Centre partner account</span>
                <span className={`admin-directory-status ${partner.status}`}>
                  {partner.status}
                </span>
              </div>
            ))
          ) : (
            <p>No partner accounts.</p>
          )}
        </div>
        <div className="admin-directory-associations">
          <h4>Doctors ({item.doctors.length})</h4>
          {item.doctors.length ? (
            item.doctors.map((doctor) => (
              <div
                className="admin-directory-association"
                key={`${item.id}-${doctor.id}`}
              >
                <div>
                  <strong>{doctor.name}</strong>
                  <span>
                    {doctor.specialties.join(", ") ||
                      doctor.qualification ||
                      "Speciality not provided"}
                  </span>
                </div>
                <span>{associationSchedule(doctor)}</span>
                <span
                  className={`admin-directory-status ${doctor.associationStatus}`}
                >
                  {associationLabel(doctor.associationStatus)}
                </span>
              </div>
            ))
          ) : (
            <p>No doctor associations.</p>
          )}
        </div>
        <div className="admin-directory-associations">
          <h4>Diagnostic services ({item.services.length})</h4>
          {item.services.length ? (
            item.services.map((service) => (
              <div
                className="admin-directory-association"
                key={service.id}
              >
                <strong>{service.name}</strong>
                <span>Price {displayPrice(service.pricePaise)}</span>
                <span
                  className={`admin-directory-status ${service.isActive ? "active" : service.reviewStatus}`}
                >
                  {service.isActive ? "Active" : service.reviewStatus}
                </span>
              </div>
            ))
          ) : (
            <p>No diagnostic services.</p>
          )}
        </div>
      </div>
    </details>
  );
}

function ServiceDirectoryCard({
  item,
}: {
  item: AdminDirectoryServiceEntry;
}) {
  return (
    <details className="admin-directory-card">
      <summary className="admin-directory-card-summary">
        <div className="admin-directory-identity">
          <h3>{item.name}</h3>
          <span>
            {item.centreName} · {item.location}, {item.city}
          </span>
        </div>
        <div className="admin-directory-metrics">
          <span>
            <strong>Price</strong>
            {displayPrice(item.pricePaise)}
          </span>
        </div>
        <span
          className={`admin-directory-status ${item.isActive ? "active" : item.reviewStatus}`}
        >
          {item.isActive ? "Active" : item.reviewStatus}
        </span>
      </summary>
      <div className="admin-directory-card-details">
        <div className="admin-directory-profile-grid">
          <div>
            <span>Centre</span>
            <strong>
              {item.centreName} · {item.location}, {item.city}
            </strong>
          </div>
          <div>
            <span>Review status</span>
            <strong>{item.reviewStatus}</strong>
          </div>
          <div>
            <span>Price</span>
            <strong>{displayPrice(item.pricePaise)}</strong>
          </div>
          <div>
            <span>Description</span>
            <strong>{item.description || "Not provided"}</strong>
          </div>
        </div>
        {item.imageUrl && (
          <a
            className="admin-directory-image-link"
            href={item.imageUrl}
            rel="noreferrer"
            target="_blank"
          >
            View service photo
          </a>
        )}
      </div>
    </details>
  );
}

export default function AdminConsole() {
  const [account, setAccount] = useState<AdminAccount | null>(null);
  const [queues, setQueues] = useState<AdminReviewQueues | null>(null);
  const [directory, setDirectory] = useState<AdminDirectory | null>(null);
  const [activeQueue, setActiveQueue] =
    useState<ReviewQueueName>("partners");
  const [activeDirectory, setActiveDirectory] = useState<
    "doctors" | "centres" | "services" | null
  >(null);
  const [directoryQuery, setDirectoryQuery] = useState("");
  const [checkingSession, setCheckingSession] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    loadAdminSession()
      .then(async ({ account: currentAccount }) => {
        const [currentQueues, currentDirectory] = await Promise.all([
          loadAdminReviews(),
          loadAdminDirectory(),
        ]);
        setAccount(currentAccount);
        setQueues(currentQueues);
        setDirectory(currentDirectory);
      })
      .catch((cause: unknown) => {
        if (!(cause instanceof AdminRequestError && cause.status === 401)) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load the admin session.",
          );
        }
      })
      .finally(() => setCheckingSession(false));
  }, []);

  const handleSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { account: signedInAccount } = await signInAdmin({ email, password });
      const [currentQueues, currentDirectory] = await Promise.all([
        loadAdminReviews(),
        loadAdminDirectory(),
      ]);
      setAccount(signedInAccount);
      setQueues(currentQueues);
      setDirectory(currentDirectory);
      setPassword("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign in.",
      );
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    const [currentQueues, currentDirectory] = await Promise.all([
      loadAdminReviews(),
      loadAdminDirectory(),
    ]);
    setQueues(currentQueues);
    setDirectory(currentDirectory);
  };

  const selectQueue = (queue: ReviewQueueName) => {
    setActiveQueue(queue);
    setActiveDirectory(null);
    setDirectoryQuery("");
  };

  const selectDirectory = (
    view: "doctors" | "centres" | "services",
  ) => {
    setActiveDirectory(view);
    setDirectoryQuery("");
  };

  const handleDecision = async (
    queue: ReviewQueueName,
    id: string,
    decision: "approved" | "rejected",
  ) => {
    if (
      decision === "rejected" &&
      !window.confirm("Reject this submission? It will remain unpublished.")
    ) {
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await decideAdminReview(queue, id, decision);
      setNotice(`${queueLabels[queue]} ${decision}.`);
      try {
        await refresh();
      } catch (cause) {
        setError(
          cause instanceof Error
            ? `Decision saved, but the queue could not be refreshed: ${cause.message}`
            : "Decision saved, but the queue could not be refreshed.",
        );
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update this review.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setError("");
    try {
      await signOutAdmin();
      setAccount(null);
      setQueues(null);
      setDirectory(null);
      setActiveDirectory(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign out.",
      );
    } finally {
      setBusy(false);
    }
  };

  const renderQueue = () => {
    if (!queues) return null;
    const renderCard = (
      kind: ReviewQueueName,
      id: string,
      title: string,
      date: string,
      details: ReactNode,
    ) => (
      <ReviewCard
        busy={busy}
        date={date}
        itemKey={id}
        key={id}
        onDecision={(decision) => void handleDecision(kind, id, decision)}
        title={title}
      >
        {details}
      </ReviewCard>
    );

    switch (activeQueue) {
      case "partners":
        return queues.partners.map((item) =>
          renderCard(
            "partners",
            item.id,
            `Partner access: ${item.fullName}`,
            item.createdAt,
            <PartnerReview item={item} />,
          ),
        );
      case "centres":
        return queues.centres.map((item) =>
          renderCard(
            "centres",
            item.id,
            item.name,
            item.createdAt,
            <CentreReviewDetails item={item} />,
          ),
        );
      case "doctors":
        return queues.doctors.map((item) =>
          renderCard(
            "doctors",
            item.id,
            item.name,
            item.createdAt,
            <DoctorReviewDetails item={item} />,
          ),
        );
      case "services":
        return queues.services.map((item) =>
          renderCard(
            "services",
            item.id,
            item.name,
            item.createdAt,
            <ServiceReviewDetails item={item} />,
          ),
        );
    }
  };

  const queueCount = queues?.[activeQueue].length ?? 0;
  const totalPending = queues
    ? Object.values(queues).reduce((total, items) => total + items.length, 0)
    : 0;
  const searchTerm = directoryQuery.trim().toLocaleLowerCase();
  const filteredDoctors = (directory?.doctors ?? []).filter((doctor) =>
    [
      doctor.name,
      doctor.qualification,
      doctor.accountEmail,
      ...doctor.specialties,
    ]
      .filter((value): value is string => value !== null)
      .some((value) => value.toLocaleLowerCase().includes(searchTerm)),
  );
  const displayedDoctors = searchTerm
    ? filteredDoctors
    : filteredDoctors.slice(0, 10);
  const filteredCentres = (directory?.centres ?? []).filter((centre) =>
    [
      centre.name,
      centre.address,
      centre.location,
      centre.city,
      ...centre.partners.map((partner) => partner.fullName),
    ].some((value) => value.toLocaleLowerCase().includes(searchTerm)),
  );
  const displayedCentres = searchTerm
    ? filteredCentres
    : filteredCentres.slice(0, 5);
  const filteredServices = (directory?.services ?? []).filter((service) =>
    [
      service.name,
      service.description ?? "",
      service.centreName,
      service.location,
      service.city,
    ].some((value) => value.toLocaleLowerCase().includes(searchTerm)),
  );
  const activeTitle =
    activeDirectory === "doctors"
      ? "All doctors"
      : activeDirectory === "centres"
        ? "All centres"
        : activeDirectory === "services"
          ? "All services"
          : queueLabels[activeQueue];
  const activeDescription =
    activeDirectory === "doctors"
      ? "Review every doctor profile, associated centres, consultation fees, and availability."
      : activeDirectory === "centres"
        ? "Review centre contacts, associated doctors, schedules, and diagnostic services."
        : activeDirectory === "services"
          ? "Review diagnostic services, prices, centre details, and publication status."
          : queueDescriptions[activeQueue];
  const currentCount = activeDirectory
    ? activeDirectory === "doctors"
      ? displayedDoctors.length
      : activeDirectory === "centres"
        ? displayedCentres.length
        : filteredServices.length
    : queueCount;
  const totalCurrentCount = activeDirectory
    ? activeDirectory === "doctors"
      ? (directory?.doctors.length ?? 0)
      : activeDirectory === "centres"
        ? (directory?.centres.length ?? 0)
        : (directory?.services.length ?? 0)
    : queueCount;

  return (
    <main className="admin-page">
      <header className="partner-dashboard-header">
        <Link className="brand" href="/" aria-label="DocNet home">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
          </span>
          <span>
            doc<span>net</span>
          </span>
        </Link>
        {account && (
          <div className="partner-dashboard-account">
            <span>{account.fullName}</span>
            <button
              className="button button-small button-outline"
              disabled={busy}
              onClick={() => void handleSignOut()}
              type="button"
            >
              Sign out
            </button>
          </div>
        )}
      </header>

      {checkingSession ? (
        <p className="partner-loading" role="status">
          Checking admin access…
        </p>
      ) : account && queues && directory ? (
        <div className="admin-workspace">
          <aside className="admin-sidebar">
            <div className="admin-sidebar-heading">
              <span className="admin-sidebar-kicker">WORKSPACE</span>
              <p>Review queue</p>
            </div>
            <nav aria-label="Admin sections" className="admin-sidebar-nav">
              <details
                className="admin-sidebar-group"
                open={
                  activeDirectory === null && activeQueue === "partners"
                }
              >
                <summary>
                  <span>Partner access</span>
                </summary>
                <div className="admin-sidebar-group-links">
                  <button
                    aria-current={
                      activeDirectory === null && activeQueue === "partners"
                        ? "page"
                        : undefined
                    }
                    onClick={() => selectQueue("partners")}
                    type="button"
                  >
                    <span>Requests</span>
                    <span className="admin-sidebar-count">
                      {queues.partners.length}
                    </span>
                  </button>
                </div>
              </details>
              <details
                className="admin-sidebar-group"
                open={
                  activeDirectory === "doctors" ||
                  (activeDirectory === null && activeQueue === "doctors")
                }
              >
                <summary>
                  <span>Doctors</span>
                </summary>
                <div className="admin-sidebar-group-links">
                  <button
                    aria-current={
                      activeDirectory === null && activeQueue === "doctors"
                        ? "page"
                        : undefined
                    }
                    onClick={() => selectQueue("doctors")}
                    type="button"
                  >
                    <span>Review queue</span>
                    <span className="admin-sidebar-count">
                      {queues.doctors.length}
                    </span>
                  </button>
                  <button
                    aria-current={
                      activeDirectory === "doctors" ? "page" : undefined
                    }
                    onClick={() => selectDirectory("doctors")}
                    type="button"
                  >
                    <span>All doctors</span>
                    <span className="admin-sidebar-count">
                      {directory.doctors.length}
                    </span>
                  </button>
                </div>
              </details>
              <details
                className="admin-sidebar-group"
                open={
                  activeDirectory === "centres" ||
                  (activeDirectory === null && activeQueue === "centres")
                }
              >
                <summary>
                  <span>Centres</span>
                </summary>
                <div className="admin-sidebar-group-links">
                  <button
                    aria-current={
                      activeDirectory === null && activeQueue === "centres"
                        ? "page"
                        : undefined
                    }
                    onClick={() => selectQueue("centres")}
                    type="button"
                  >
                    <span>Review queue</span>
                    <span className="admin-sidebar-count">
                      {queues.centres.length}
                    </span>
                  </button>
                  <button
                    aria-current={
                      activeDirectory === "centres" ? "page" : undefined
                    }
                    onClick={() => selectDirectory("centres")}
                    type="button"
                  >
                    <span>All centres</span>
                    <span className="admin-sidebar-count">
                      {directory.centres.length}
                    </span>
                  </button>
                </div>
              </details>
              <details
                className="admin-sidebar-group"
                open={
                  activeDirectory === "services" ||
                  (activeDirectory === null && activeQueue === "services")
                }
              >
                <summary>
                  <span>Services</span>
                </summary>
                <div className="admin-sidebar-group-links">
                  <button
                    aria-current={
                      activeDirectory === null && activeQueue === "services"
                        ? "page"
                        : undefined
                    }
                    onClick={() => selectQueue("services")}
                    type="button"
                  >
                    <span>Review queue</span>
                    <span className="admin-sidebar-count">
                      {queues.services.length}
                    </span>
                  </button>
                  <button
                    aria-current={
                      activeDirectory === "services" ? "page" : undefined
                    }
                    onClick={() => selectDirectory("services")}
                    type="button"
                  >
                    <span>All services</span>
                    <span className="admin-sidebar-count">
                      {directory.services.length}
                    </span>
                  </button>
                </div>
              </details>
            </nav>
            <div className="admin-sidebar-summary">
              <span className="admin-sidebar-summary-dot" />
              <span>
                {totalPending} submission{totalPending === 1 ? "" : "s"} need
                review
              </span>
            </div>
          </aside>

          <section className="admin-main">
            <div className="admin-content">
              <div className="admin-content-heading">
                <div>
                  <p className="section-kicker">DOCNET SUPER ADMIN</p>
                  <h1>{activeTitle}</h1>
                  <p className="admin-description">
                    {activeDescription}
                  </p>
                </div>
                <div
                  className={`admin-pending-summary${activeDirectory ? " admin-directory-summary" : ""}`}
                >
                  {activeDirectory ? (
                    <span>{totalCurrentCount} total records</span>
                  ) : (
                    <>
                      <span className="admin-pending-dot" />
                      <span>{queueCount} awaiting review</span>
                    </>
                  )}
                </div>
              </div>
              {error && (
                <p className="partner-form-message error" role="alert">
                  {error}
                </p>
              )}
              {notice && (
                <p className="partner-form-message success" role="status">
                  {notice}
                </p>
              )}
              <div className="admin-review-section-heading">
                <div>
                  <h2>
                    {activeDirectory
                      ? `${activeTitle} directory`
                      : "Submissions"}
                  </h2>
                  <p>
                    {activeDirectory
                      ? "Expand a record to review profile and operating details."
                      : "Verify details before approving or rejecting."}
                  </p>
                </div>
                <span>
                  {activeDirectory
                    ? `${currentCount} of ${totalCurrentCount} shown`
                    : `${queueCount} total`}
                </span>
              </div>
              {activeDirectory && (
                <>
                  <label className="admin-directory-search">
                    Search {activeDirectory}
                    <input
                      onChange={(event) => setDirectoryQuery(event.target.value)}
                      placeholder={
                        activeDirectory === "doctors"
                          ? "Name, speciality, qualification, or email"
                          : activeDirectory === "centres"
                            ? "Centre name, area, city, or partner"
                            : "Service name, centre, area, or city"
                      }
                      value={directoryQuery}
                    />
                  </label>
                  <p className="admin-directory-booking-note">
                    Appointment bookings are not tracked in DocNet yet, so
                    provider booking totals are unavailable rather than shown
                    as zero.
                  </p>
                </>
              )}
              {activeDirectory ? (
                currentCount ? (
                  <div className="admin-directory-list">
                    {activeDirectory === "doctors"
                      ? displayedDoctors.map((item) => (
                          <DoctorDirectoryCard item={item} key={item.id} />
                        ))
                      : activeDirectory === "centres"
                        ? displayedCentres.map((item) => (
                            <CentreDirectoryCard item={item} key={item.id} />
                          ))
                        : filteredServices.map((item) => (
                            <ServiceDirectoryCard item={item} key={item.id} />
                          ))}
                  </div>
                ) : (
                  <div className="admin-empty-state">
                    <strong>
                      {totalCurrentCount
                        ? "No matching records"
                        : `No ${activeDirectory} found`}
                    </strong>
                    <span>
                      {totalCurrentCount
                        ? "Try a different search."
                        : "Records will appear here when they are created."}
                    </span>
                  </div>
                )
              ) : queueCount > 0 ? (
                <div className="admin-review-list">{renderQueue()}</div>
              ) : (
                <div className="admin-empty-state">
                  <span className="admin-empty-mark" aria-hidden="true">
                    ✓
                  </span>
                  <strong>All caught up</strong>
                  <span>
                    New {queueLabels[activeQueue].toLowerCase()} submissions
                    will appear here.
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <section className="admin-login-layout">
          <div>
            <p className="section-kicker">RESTRICTED ADMIN AREA</p>
            <h1>Review DocNet provider submissions.</h1>
            <p>
              Sign in with an admin account provisioned by the system operator.
              Partner and patient accounts cannot access this area.
            </p>
          </div>
          <form className="partner-access-card" onSubmit={handleSignIn}>
            <p className="section-kicker">SUPER ADMIN</p>
            <h2>Admin sign in</h2>
            {error && <p className="partner-form-message error">{error}</p>}
            <div className="partner-form">
              <label>
                Email address
                <input
                  autoComplete="username"
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  type="email"
                  value={email}
                />
              </label>
              <label>
                Password
                <input
                  autoComplete="current-password"
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type="password"
                  value={password}
                />
              </label>
              <button
                className="button button-primary partner-submit"
                disabled={busy}
                type="submit"
              >
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
}
