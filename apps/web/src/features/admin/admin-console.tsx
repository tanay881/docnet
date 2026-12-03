"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  AdminRequestError,
  decideAdminReview,
  loadAdminReviews,
  loadAdminSession,
  signInAdmin,
  signOutAdmin,
  type AdminAccount,
  type AdminReviewQueues,
  type CentreReview,
  type DoctorReview,
  type PartnerAccessReview,
  type ReviewQueueName,
  type ServiceReview,
} from "@/lib/admin";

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

export default function AdminConsole() {
  const [account, setAccount] = useState<AdminAccount | null>(null);
  const [queues, setQueues] = useState<AdminReviewQueues | null>(null);
  const [activeQueue, setActiveQueue] =
    useState<ReviewQueueName>("partners");
  const [checkingSession, setCheckingSession] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    loadAdminSession()
      .then(async ({ account: currentAccount }) => {
        const currentQueues = await loadAdminReviews();
        setAccount(currentAccount);
        setQueues(currentQueues);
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
      const currentQueues = await loadAdminReviews();
      setAccount(signedInAccount);
      setQueues(currentQueues);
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
    setQueues(await loadAdminReviews());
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
      ) : account && queues ? (
        <div className="admin-workspace">
          <aside className="admin-sidebar">
            <div className="admin-sidebar-heading">
              <span className="admin-sidebar-kicker">WORKSPACE</span>
              <p>Review queue</p>
            </div>
            <nav aria-label="Review queues" className="admin-sidebar-nav">
              {(Object.keys(queueLabels) as ReviewQueueName[]).map((queue) => (
                <button
                  aria-current={activeQueue === queue ? "page" : undefined}
                  key={queue}
                  onClick={() => setActiveQueue(queue)}
                  type="button"
                >
                  <span>{queueLabels[queue]}</span>
                  <span className="admin-sidebar-count">
                    {queues[queue].length}
                  </span>
                </button>
              ))}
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
                  <h1>{queueLabels[activeQueue]}</h1>
                  <p className="admin-description">
                    {queueDescriptions[activeQueue]}
                  </p>
                </div>
                <div className="admin-pending-summary">
                  <span className="admin-pending-dot" />
                  <span>{queueCount} awaiting review</span>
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
                  <h2>Submissions</h2>
                  <p>Verify details before approving or rejecting.</p>
                </div>
                <span>{queueCount} total</span>
              </div>
              {queueCount > 0 ? (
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
