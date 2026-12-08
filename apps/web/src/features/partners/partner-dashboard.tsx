"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  loadPartnerDashboard,
  loadPartnerDoctorRequests,
  loadPartnerSession,
  PartnerRequestError,
  removePartnerDoctor,
  removePartnerService,
  signOutPartner,
  updatePartnerCentre,
  updatePartnerService,
  uploadPartnerImage,
  createPartnerService,
  type PartnerAccount,
  type PartnerDashboard as PartnerDashboardData,
  type PartnerDoctor,
  type PartnerDoctorAssociation,
  type PartnerService,
} from "@/services/partner";
import {
  centreOpeningDays,
  type CentreOpeningHours,
} from "@/services/directory";
import PartnerBookings from "@/features/partners/partner-bookings";
import PartnerDoctorAssociations from "@/features/partners/doctor-associations";
import ChatWorkspace from "@/features/chat/chat-workspace";
import { loadChatCount } from "@/services/chat";

const defaultCentreOpeningHours: CentreOpeningHours = {
  monday: { status: "unknown" },
  tuesday: { status: "unknown" },
  wednesday: { status: "unknown" },
  thursday: { status: "unknown" },
  friday: { status: "unknown" },
  saturday: { status: "unknown" },
  sunday: { status: "unknown" },
};

type CentreOpeningDay = keyof CentreOpeningHours;
type CentreOpeningStatus = CentreOpeningHours[CentreOpeningDay]["status"];

type ServiceForm = {
  name: string;
  description: string;
  price: string;
  imageUrl: string;
  imageFile: File | null;
};

const emptyService: ServiceForm = {
  name: "",
  description: "",
  price: "",
  imageUrl: "",
  imageFile: null,
};

function priceToPaise(value: string): number | null {
  if (!value.trim()) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 20_000_000) {
    throw new Error("Enter a valid non-negative price.");
  }
  return Math.round(amount * 100);
}

function priceFromPaise(value: number | null): string {
  return value === null ? "" : (value / 100).toFixed(2).replace(/\.00$/, "");
}

function ImagePreview({ src, label }: { src: string; label: string }) {
  if (!src) return null;
  return (
    <div
      className="partner-image-preview"
      role="img"
      aria-label={label}
      style={{ backgroundImage: `url("${src}")` }}
    />
  );
}

function PartnerBrand() {
  return (
    <Link className="brand" href="/" aria-label="DocNet home">
      <span className="brand-mark" aria-hidden="true">
        <span />
        <span />
      </span>
      <span>
        doc<span>net</span>
      </span>
    </Link>
  );
}

type DashboardSection =
  | "overview"
  | "centre"
  | "doctors"
  | "find-doctors"
  | "incoming-requests"
  | "sent-requests"
  | "bookings"
  | "chat-doctors"
  | "chat-patients"
  | "services";

export default function PartnerDashboard({
  section = "overview",
  initialDoctorQuery = "",
}: {
  section?: DashboardSection;
  initialDoctorQuery?: string;
}) {
  const router = useRouter();
  const [partner, setPartner] = useState<PartnerAccount | null>(null);
  const [dashboard, setDashboard] = useState<PartnerDashboardData | null>(null);
  const [incomingDoctorRequests, setIncomingDoctorRequests] = useState<
    PartnerDoctorAssociation[] | null
  >(null);
  const [incomingRequestsError, setIncomingRequestsError] = useState("");
  const [chatCount, setChatCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [centreName, setCentreName] = useState("");
  const [centreAddress, setCentreAddress] = useState("");
  const [centreOpeningHours, setCentreOpeningHours] =
    useState<CentreOpeningHours>(defaultCentreOpeningHours);
  const [centrePhones, setCentrePhones] = useState("");
  const [centreImageUrl, setCentreImageUrl] = useState("");
  const [centreImageFile, setCentreImageFile] = useState<File | null>(null);
  const [serviceForm, setServiceForm] = useState<ServiceForm>(emptyService);
  const [editingService, setEditingService] = useState<PartnerService | null>(
    null,
  );

  const refresh = useCallback(async () => {
    const result = await loadPartnerDashboard();
    setDashboard(result);
    if (result.centre) {
      setCentreName(result.centre.name);
      setCentreAddress(result.centre.address);
      setCentreOpeningHours(result.centre.openingHours);
      setCentrePhones(result.centre.phoneNumbers.join(", "));
      setCentreImageUrl(result.centre.imageUrl ?? "");
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadPartnerSession()
      .then(async ({ account }) => {
        if (!active) return;
        setPartner(account);
        if (account.status === "approved") {
          const result = await loadPartnerDashboard();
          if (!active) return;
          setDashboard(result);
          if (result.centre) {
            setCentreName(result.centre.name);
            setCentreAddress(result.centre.address);
            setCentreOpeningHours(result.centre.openingHours);
            setCentrePhones(result.centre.phoneNumbers.join(", "));
            setCentreImageUrl(result.centre.imageUrl ?? "");
          }
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        if (cause instanceof PartnerRequestError && cause.status === 401) {
          router.replace("/partner");
          return;
        }
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load the partner dashboard.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (partner?.status !== "approved") return;
    let active = true;
    const refresh = () => {
      void loadChatCount("partner")
        .then((count) => {
          if (active) setChatCount(count);
        })
        .catch((cause: unknown) => {
          if (active) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load your unread message count.",
            );
          }
        });
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 15_000);
    window.addEventListener("docnet:chat-count-changed", refresh);
    refresh();
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("docnet:chat-count-changed", refresh);
    };
  }, [partner?.status]);

  useEffect(() => {
    if (section !== "overview" || partner?.status !== "approved") return;
    let active = true;
    loadPartnerDoctorRequests()
      .then(({ incoming }) => {
        if (active) {
          setIncomingDoctorRequests(incoming);
          setIncomingRequestsError("");
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setIncomingDoctorRequests(null);
          setIncomingRequestsError(
            cause instanceof Error
              ? cause.message
              : "Could not load incoming doctor requests.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [partner?.status, section]);

  const handleLogout = async () => {
    setError("");
    try {
      await signOutPartner();
      router.replace("/partner");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign out.",
      );
    }
  };

  const updateCentreOpeningStatus = (
    day: CentreOpeningDay,
    status: CentreOpeningStatus,
  ) => {
    setCentreOpeningHours((current) => ({
      ...current,
      [day]:
        status === "open"
          ? { status, opensAt: "09:00", closesAt: "17:00" }
          : { status },
    }));
  };

  const updateCentreOpeningTime = (
    day: CentreOpeningDay,
    field: "opensAt" | "closesAt",
    value: string,
  ) => {
    setCentreOpeningHours((current) => {
      const currentDay = current[day];
      if (currentDay.status !== "open") return current;
      return {
        ...current,
        [day]: { ...currentDay, [field]: value },
      };
    });
  };

  const handleCentreSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const imageUrl = centreImageFile
        ? await uploadPartnerImage(centreImageFile)
        : centreImageUrl.trim() || null;
      await updatePartnerCentre({
        name: centreName,
        address: centreAddress,
        openingHours: centreOpeningHours,
        phoneNumbers: centrePhones
          .split(",")
          .map((phone) => phone.trim())
          .filter(Boolean),
        imageUrl,
      });
      setCentreImageUrl(imageUrl ?? "");
      setCentreImageFile(null);
      setDashboard((current) =>
        current?.centre
          ? {
              ...current,
              centre: {
                ...current.centre,
                name: centreName.trim(),
                address: centreAddress.trim(),
                openingHours: centreOpeningHours,
                phoneNumbers: centrePhones
                  .split(",")
                  .map((phone) => phone.trim())
                  .filter(Boolean),
                imageUrl,
                isActive: false,
              },
            }
          : current,
      );
      setNotice("Centre changes saved and submitted for DocNet review.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save centre details.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDoctorRemove = async (doctor: PartnerDoctor) => {
    if (!window.confirm(`Remove ${doctor.name} from this centre?`)) return;
    setError("");
    setNotice("");
    try {
      await removePartnerDoctor(doctor.id);
      setNotice("Doctor removed from this centre.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not remove doctor.",
      );
    }
  };

  const handleServiceSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const imageUrl = serviceForm.imageFile
        ? await uploadPartnerImage(serviceForm.imageFile)
        : serviceForm.imageUrl.trim() || null;
      const input = {
        name: serviceForm.name,
        description: serviceForm.description.trim() || null,
        pricePaise: priceToPaise(serviceForm.price),
        imageUrl,
      };
      if (editingService) {
        await updatePartnerService(editingService.id, input);
        setNotice("Service changes submitted for DocNet review.");
      } else {
        await createPartnerService(input);
        setNotice("Service listing submitted for DocNet review.");
      }
      setServiceForm(emptyService);
      setEditingService(null);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save service listing.",
      );
    } finally {
      setBusy(false);
    }
  };

  const editService = (service: PartnerService) => {
    setEditingService(service);
    setServiceForm({
      name: service.name,
      description: service.description ?? "",
      price: priceFromPaise(service.pricePaise),
      imageUrl: service.imageUrl ?? "",
      imageFile: null,
    });
    document.getElementById("partner-service-form")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const handleServiceRemove = async (service: PartnerService) => {
    if (!window.confirm(`Remove ${service.name} from this centre?`)) return;
    setError("");
    setNotice("");
    try {
      await removePartnerService(service.id);
      setNotice("Service removed.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not remove service.",
      );
    }
  };

  const handleImageChange = (
    event: ChangeEvent<HTMLInputElement>,
    setFile: (file: File | null) => void,
  ) => {
    const file = event.target.files?.[0] ?? null;
    setError("");
    if (file && file.size > 5 * 1024 * 1024) {
      setError("Images must be 5 MB or smaller.");
      event.target.value = "";
      setFile(null);
      return;
    }
    setFile(file);
  };

  if (loading) {
    return (
      <main className="partner-page">
        <p className="partner-loading" role="status">
          Loading partner dashboard…
        </p>
      </main>
    );
  }

  if (partner?.status === "pending" || partner?.status === "rejected") {
    return (
      <main className="partner-page">
        <header className="partner-dashboard-header">
          <PartnerBrand />
          <button
            className="sign-in account-signout"
            onClick={() => void handleLogout()}
            type="button"
          >
            Sign out
          </button>
        </header>
        <section className="partner-pending-card">
          <span className="partner-review-icon" aria-hidden="true">
            {partner.status === "pending" ? "…" : "!"}
          </span>
          <p className="section-kicker">PARTNER ACCESS</p>
          <h1>
            {partner.status === "pending"
              ? "Your request is under review."
              : "Partner access was not approved."}
          </h1>
          <p>
            {partner.status === "pending"
              ? `DocNet is reviewing access for ${partner.centreName}. Your dashboard will unlock after approval.`
              : `Contact DocNet support if you believe access for ${partner.centreName} was rejected by mistake.`}
          </p>
          {error && <p className="partner-form-message error">{error}</p>}
          <Link className="text-link" href="/">
            Return to DocNet
          </Link>
        </section>
      </main>
    );
  }

  if (!dashboard?.centre) {
    return (
      <main className="partner-page">
        <p className="partner-form-message error" role="alert">
          {error || "Your centre details are unavailable."}
        </p>
        <Link href="/partner">Return to partner sign in</Link>
      </main>
    );
  }

  const pendingCount =
    Number(!dashboard.centre.isActive) +
    dashboard.doctors.filter((doctor) => !doctor.isPublished || !doctor.centreActive)
      .length +
    dashboard.services.filter((service) => !service.isActive).length;

  return (
    <main className="partner-page">
      <header className="partner-dashboard-header">
        <PartnerBrand />
        <div className="partner-dashboard-account">
          <span>{dashboard.centre.name}</span>
          <button
            className="sign-in account-signout"
            onClick={() => void handleLogout()}
            type="button"
          >
            Sign out
          </button>
        </div>
      </header>

      <div className="partner-dashboard-content">
        <div className="partner-dashboard-layout">
          <aside className="partner-dashboard-sidebar">
            <p className="partner-sidebar-label">WORKSPACE</p>
            <nav aria-label="Partner dashboard sections">
              <Link
                aria-current={section === "overview" ? "page" : undefined}
                href="/partner/dashboard"
              >
                Overview
              </Link>
              <Link
                aria-current={section === "centre" ? "page" : undefined}
                href="/partner/dashboard/centre"
              >
                Centre profile
              </Link>
              <details
                className="dashboard-association-subnav"
                open={
                  section === "find-doctors" ||
                  section === "incoming-requests" ||
                  section === "sent-requests" ||
                  section === "doctors"
                }
              >
                <summary>Doctor associations</summary>
                <div className="dashboard-association-subnav-links">
                  <Link
                    aria-current={
                      section === "find-doctors" ? "page" : undefined
                    }
                    href="/partner/dashboard/doctors/find"
                  >
                    Find doctors
                  </Link>
                  <Link
                    aria-current={
                      section === "incoming-requests" ? "page" : undefined
                    }
                    href="/partner/dashboard/doctors/requests"
                  >
                    Incoming requests
                  </Link>
                  <Link
                    aria-current={
                      section === "sent-requests" ? "page" : undefined
                    }
                    href="/partner/dashboard/doctors/sent"
                  >
                    Sent requests
                  </Link>
                  <Link
                    aria-current={section === "doctors" ? "page" : undefined}
                    href="/partner/dashboard/doctors"
                  >
                    Active doctors <span>{dashboard.doctors.length}</span>
                  </Link>
                </div>
              </details>
              <Link
                aria-current={section === "bookings" ? "page" : undefined}
                href="/partner/dashboard/bookings"
              >
                Appointments
              </Link>
              <details
                className="dashboard-association-subnav"
                open={section === "chat-doctors" || section === "chat-patients"}
              >
                <summary>
                  Chats
                  <span className="chat-navigation-count">
                    {chatCount ?? "—"}
                  </span>
                </summary>
                <div className="dashboard-association-subnav-links">
                  <Link
                    aria-current={section === "chat-doctors" ? "page" : undefined}
                    href="/partner/dashboard/chats/doctors"
                  >
                    Doctors
                  </Link>
                  <Link
                    aria-current={section === "chat-patients" ? "page" : undefined}
                    href="/partner/dashboard/chats/patients"
                  >
                    Patients
                  </Link>
                </div>
              </details>
              <Link
                aria-current={section === "services" ? "page" : undefined}
                href="/partner/dashboard/services"
              >
                Diagnostic services <span>{dashboard.services.length}</span>
              </Link>
            </nav>
          </aside>

          <div className="partner-dashboard-main">
        <div className="partner-dashboard-heading">
          <div>
            <p className="section-kicker">CENTRE MANAGEMENT</p>
            <h1>
              {section === "overview"
                ? "Centre dashboard"
                : section === "centre"
                  ? "Centre profile"
                  : section === "bookings"
                    ? "Appointments"
                    : section === "services"
                      ? "Diagnostic services"
                      : section === "doctors"
                        ? "Active doctors"
                        : section === "incoming-requests"
                          ? "Incoming doctor requests"
                          : section === "sent-requests"
                            ? "Sent doctor requests"
                            : "Find doctors"}
            </h1>
            <p>
              Manage the information patients see for {dashboard.centre.name}.
            </p>
          </div>
          <Link
            className="button button-small"
            href={`/centres/${dashboard.centre.id}`}
            target="_blank"
          >
            View public profile ↗
          </Link>
        </div>

        <div className="partner-review-banner" role="note">
          <strong>{pendingCount} item{pendingCount === 1 ? "" : "s"} pending review</strong>
          <span>
            Centre and service changes await DocNet review. Doctor associations
            become visible to patients only after both parties approve the terms.
          </span>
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

        <div className="partner-dashboard-workspace">
          <div className="partner-dashboard-sections">
        {section === "overview" && (
          <div className="partner-dashboard-overview">
            <div className="dashboard-summary-grid">
              <article className="dashboard-summary-card">
                <span>Active doctors</span>
                <strong>{dashboard.doctors.length}</strong>
              </article>
              <article className="dashboard-summary-card">
                <span>Available diagnostic services</span>
                <strong>
                  {dashboard.services.filter((service) => service.isActive).length}
                </strong>
              </article>
              <article className="dashboard-summary-card">
                <span>Incoming doctor requests</span>
                <strong>
                  {incomingDoctorRequests === null
                    ? "—"
                    : incomingDoctorRequests.length}
                </strong>
              </article>
            </div>
            {incomingRequestsError && (
              <p className="partner-form-message error" role="alert">
                {incomingRequestsError}
              </p>
            )}
            <section className="partner-panel partner-dashboard-overview-panel">
              <div className="partner-panel-heading">
                <div>
                  <p className="section-kicker">CENTRE PROFILE</p>
                  <h2>{dashboard.centre.name}</h2>
                </div>
                <span
                  className={`partner-status${dashboard.centre.isActive ? " active" : ""}`}
                >
                  {dashboard.centre.isActive ? "Published" : "Not published"}
                </span>
              </div>
              <p>
                Manage your centre details, doctor partnerships, appointments,
                and diagnostic services from this dashboard.
              </p>
              <div className="partner-dashboard-overview-actions">
                <Link
                  className="button button-small"
                  href="/partner/dashboard/centre"
                >
                  Manage centre profile
                </Link>
                <Link
                  className="button button-small button-outline"
                  href="/partner/dashboard/bookings"
                >
                  Review appointments
                </Link>
              </div>
            </section>
          </div>
        )}
        {section === "centre" && (
        <section className="partner-panel" id="partner-centre-profile">
          <div className="partner-panel-heading">
            <div>
              <p className="section-kicker">CENTRE INFORMATION</p>
              <h2>Company profile</h2>
            </div>
            <span className={`partner-status ${dashboard.centre.isActive ? "active" : ""}`}>
              {dashboard.centre.isActive ? "Published" : "Pending review"}
            </span>
          </div>
          <form className="partner-form partner-form-grid" onSubmit={handleCentreSave}>
            <label>
              Centre name
              <input
                maxLength={180}
                minLength={2}
                onChange={(event) => setCentreName(event.target.value)}
                required
                value={centreName}
              />
            </label>
            <label>
              Area and city
              <input
                disabled
                value={`${dashboard.centre.locationName}, ${dashboard.centre.city}, ${dashboard.centre.state}`}
              />
            </label>
            <label className="partner-form-full">
              Centre address
              <textarea
                maxLength={300}
                minLength={5}
                onChange={(event) => setCentreAddress(event.target.value)}
                required
                rows={2}
                value={centreAddress}
              />
            </label>
            <label className="partner-form-full">
              Phone numbers
              <input
                onChange={(event) => setCentrePhones(event.target.value)}
                placeholder="Comma-separated contact numbers"
                value={centrePhones}
              />
              <small>Enter up to five contact numbers, separated by commas.</small>
            </label>
            <fieldset className="partner-opening-hours partner-form-full">
              <legend>Weekly opening hours</legend>
              <p>
                Set the centre&apos;s public hours. Choose “Not provided” if
                you are unsure.
              </p>
              <div className="partner-opening-hours-grid">
                {centreOpeningDays.map((day) => {
                  const schedule = centreOpeningHours[day];
                  const dayLabel = `${day[0]?.toUpperCase() ?? ""}${day.slice(1)}`;
                  return (
                    <div className="partner-opening-hours-row" key={day}>
                      <strong>{dayLabel}</strong>
                      <select
                        aria-label={`${dayLabel} opening status`}
                        onChange={(event) => {
                          const status = event.currentTarget.value;
                          if (
                            status === "unknown" ||
                            status === "closed" ||
                            status === "open"
                          ) {
                            updateCentreOpeningStatus(day, status);
                          }
                        }}
                        value={schedule.status}
                      >
                        <option value="unknown">Not provided</option>
                        <option value="open">Open</option>
                        <option value="closed">Closed</option>
                      </select>
                      {schedule.status === "open" && (
                        <div className="partner-opening-hours-times">
                          <label>
                            Opens
                            <input
                              aria-label={`${dayLabel} opens at`}
                              onChange={(event) =>
                                updateCentreOpeningTime(
                                  day,
                                  "opensAt",
                                  event.currentTarget.value,
                                )
                              }
                              required
                              type="time"
                              value={schedule.opensAt}
                            />
                          </label>
                          <label>
                            Closes
                            <input
                              aria-label={`${dayLabel} closes at`}
                              onChange={(event) =>
                                updateCentreOpeningTime(
                                  day,
                                  "closesAt",
                                  event.currentTarget.value,
                                )
                              }
                              required
                              type="time"
                              value={schedule.closesAt}
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </fieldset>
            <label className="partner-form-full">
              Centre photo
              <input
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) =>
                  handleImageChange(event, setCentreImageFile)
                }
                type="file"
              />
              <small>JPEG, PNG, or WebP. Maximum 5 MB.</small>
            </label>
            <ImagePreview
              src={centreImageUrl}
              label={`Photo of ${dashboard.centre.name}`}
            />
            {centreImageFile && (
              <span className="partner-selected-file">
                Selected: {centreImageFile.name}
              </span>
            )}
            <div className="partner-form-actions partner-form-full">
              <button className="button button-small" disabled={busy}>
                {busy ? "Saving…" : "Save centre details"}
              </button>
            </div>
          </form>
        </section>
        )}

        {section === "doctors" && (
        <section className="partner-panel" id="partner-doctors">
          <div className="partner-panel-heading">
            <div>
              <p className="section-kicker">ACTIVE ASSOCIATIONS</p>
              <h2>Doctors connected to your centre</h2>
            </div>
            <div className="partner-panel-heading-actions">
              <span>{dashboard.doctors.length} active</span>
            </div>
          </div>
          {dashboard.doctors.length ? (
            <div className="partner-list">
              {dashboard.doctors.map((doctor) => (
                <article className="partner-list-row" key={doctor.id}>
                  <div className="partner-list-avatar" aria-hidden="true">
                    {doctor.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("")}
                  </div>
                  <div className="partner-list-main">
                    <strong>{doctor.name}</strong>
                    <span>
                      {doctor.specialties.map((specialty) => specialty.name).join(", ")}
                      {doctor.availableDays.join(", ")}
                      {doctor.startTime && doctor.endTime
                        ? ` · ${doctor.startTime}–${doctor.endTime}`
                        : ""}
                      {doctor.consultationFeePaise === null
                        ? " · Fee not provided"
                        : ` · ₹${priceFromPaise(doctor.consultationFeePaise)}`}
                      {doctor.consultationMode
                        ? ` · ${doctor.consultationMode === "in_clinic" ? "In clinic" : "Online"}`
                        : ""}
                    </span>
                  </div>
                  <span
                    className={`partner-status ${doctor.isPublished && doctor.centreActive ? "active" : ""}`}
                  >
                    {doctor.associationStatus === "active" &&
                    doctor.isPublished &&
                    doctor.centreActive
                      ? "Active"
                      : "Unavailable"}
                  </span>
                  <div className="partner-list-actions">
                    <Link
                      className="partner-text-button"
                      href={`/partner/dashboard/doctors/find?q=${encodeURIComponent(doctor.name)}`}
                    >
                      Propose terms
                    </Link>
                    <button
                      className="partner-text-button danger"
                      onClick={() => void handleDoctorRemove(doctor)}
                      type="button"
                    >
                      Disconnect
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="partner-empty">No doctors are linked to this centre yet.</p>
          )}
        </section>
        )}

        {section === "find-doctors" && (
          <PartnerDoctorAssociations
            key={initialDoctorQuery}
            initialQuery={initialDoctorQuery}
            mode="search"
          />
        )}
        {section === "incoming-requests" && (
          <PartnerDoctorAssociations mode="incoming" />
        )}
        {section === "sent-requests" && (
          <PartnerDoctorAssociations mode="sent" />
        )}

        {section === "bookings" && <PartnerBookings />}

        {section === "chat-doctors" && (
          <ChatWorkspace contactType="doctors" key="doctors" role="partner" />
        )}
        {section === "chat-patients" && (
          <ChatWorkspace contactType="patients" key="patients" role="partner" />
        )}

        {section === "services" && (
        <section className="partner-panel" id="partner-services">
          <div className="partner-panel-heading">
            <div>
              <p className="section-kicker">TESTS AND TREATMENTS</p>
              <h2>Diagnostic services</h2>
            </div>
            <span>{dashboard.services.length} listed</span>
          </div>
          {dashboard.services.length ? (
            <div className="partner-list">
              {dashboard.services.map((service) => (
                <article className="partner-list-row" key={service.id}>
                  <div className="partner-list-avatar" aria-hidden="true">+</div>
                  <div className="partner-list-main">
                    <strong>{service.name}</strong>
                    <span>
                      {service.description || "No description"}
                      {service.pricePaise === null
                        ? " · Price not provided"
                        : ` · ₹${priceFromPaise(service.pricePaise)}`}
                    </span>
                  </div>
                  <span className={`partner-status ${service.isActive ? "active" : ""}`}>
                    {service.isActive ? "Published" : "Pending review"}
                  </span>
                  <div className="partner-list-actions">
                    <button
                      className="partner-text-button"
                      onClick={() => editService(service)}
                      type="button"
                    >
                      Edit
                    </button>
                    <button
                      className="partner-text-button danger"
                      onClick={() => void handleServiceRemove(service)}
                      type="button"
                    >
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="partner-empty">
              No services are listed for this centre yet.
            </p>
          )}
          <form
            className="partner-form partner-form-grid partner-editor"
            id="partner-service-form"
            onSubmit={handleServiceSubmit}
          >
            <div className="partner-editor-heading partner-form-full">
              <h3>{editingService ? "Edit service" : "Add a service"}</h3>
              {editingService && (
                <button
                  className="partner-text-button"
                  onClick={() => {
                    setEditingService(null);
                    setServiceForm(emptyService);
                  }}
                  type="button"
                >
                  Cancel edit
                </button>
              )}
            </div>
            <label className="partner-form-full">
              Test or service name
              <input
                maxLength={160}
                minLength={2}
                onChange={(event) =>
                  setServiceForm({ ...serviceForm, name: event.target.value })
                }
                required
                value={serviceForm.name}
              />
            </label>
            <label className="partner-form-full">
              Description
              <textarea
                maxLength={500}
                onChange={(event) =>
                  setServiceForm({
                    ...serviceForm,
                    description: event.target.value,
                  })
                }
                rows={2}
                value={serviceForm.description}
              />
            </label>
            <label>
              Price (₹)
              <input
                min={0}
                onChange={(event) =>
                  setServiceForm({ ...serviceForm, price: event.target.value })
                }
                step="0.01"
                type="number"
                value={serviceForm.price}
              />
            </label>
            <label>
              Service image
              <input
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) =>
                  handleImageChange(event, (imageFile) =>
                    setServiceForm({ ...serviceForm, imageFile }),
                  )
                }
                type="file"
              />
            </label>
            <ImagePreview
              src={serviceForm.imageUrl}
              label={`Image for ${serviceForm.name || "service"}`}
            />
            {serviceForm.imageFile && (
              <span className="partner-selected-file">
                Selected: {serviceForm.imageFile.name}
              </span>
            )}
            <div className="partner-form-actions partner-form-full">
              <button className="button button-small" disabled={busy}>
                {busy
                  ? "Saving…"
                  : editingService
                    ? "Save service changes"
                    : "Add service for review"}
              </button>
            </div>
          </form>
        </section>
        )}

        <p className="partner-dashboard-note">
          Doctors maintain their own profiles. Your proposed fees and schedules
          require doctor approval before they can be shown to patients. DocNet
          reviews centre and diagnostic service listings before publication.
        </p>
          </div>
        </div>
          </div>
        </div>
      </div>
    </main>
  );
}
