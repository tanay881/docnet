"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LocationIndicator } from "@/components/location-indicator";
import { ResponsiveNavigation } from "@/components/responsive-navigation";
import {
  loadPatientSession,
  signOutPatient,
  uploadPatientImage,
  type PatientAccount,
} from "@/services/auth";
import {
  cancelPatientAppointment,
  loadPatientAppointments,
  type PatientAppointment as PatientAppointmentData,
} from "@/services/appointments";
import ChatWorkspace from "@/features/chat/chat-workspace";
import { loadChatCount, type ChatContactType } from "@/services/chat";

function appointmentDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

function appointmentTime(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function appointmentFee(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

type PatientDashboardSection =
  | "overview"
  | "upcoming"
  | "history"
  | "account"
  | "chats";

function isUpcomingAppointment(
  appointment: PatientAppointmentData,
  now: number,
): boolean {
  return (
    (appointment.status === "pending" || appointment.status === "confirmed") &&
    new Date(appointment.startsAt).getTime() > now
  );
}

function PatientAppointmentCard({
  appointment,
  cancelling,
  onCancel,
  now,
}: {
  appointment: PatientAppointmentData;
  cancelling: boolean;
  onCancel: (appointmentId: string) => void;
  now: number;
}) {
  const isUpcoming = isUpcomingAppointment(appointment, now);
  return (
    <article className="patient-appointment-card">
      <div className="patient-appointment-heading">
        <div>
          <span className={`patient-appointment-status ${appointment.status}`}>
            {appointment.status === "pending"
              ? "Waiting for centre"
              : appointment.status === "confirmed"
                ? "Confirmed"
                : appointment.status === "rejected"
                  ? "Not accepted"
                  : "Cancelled"}
          </span>
          <h3>{appointment.doctorName}</h3>
        </div>
        <strong>{appointmentFee(appointment.consultationFeePaise)}</strong>
      </div>
      <p>
        {appointment.centreName} · {appointment.centreAddress}
      </p>
      <p>
        {appointmentDate(appointment.startsAt)} ·{" "}
        {appointmentTime(appointment.startsAt)}
      </p>
      <p>
        {appointment.consultationMode === "in_clinic" ? "At centre" : "Online"}{" "}
        · {appointment.slotDurationMinutes} minutes
      </p>
      {appointment.canCancel && isUpcoming && (
        <button
          className="button button-small button-outline"
          disabled={cancelling}
          onClick={() => onCancel(appointment.id)}
          type="button"
        >
          {cancelling ? "Cancelling…" : "Cancel request"}
        </button>
      )}
    </article>
  );
}

export default function PatientProfile() {
  const router = useRouter();
  const [patient, setPatient] = useState<PatientAccount | null>(null);
  const [section, setSection] = useState<PatientDashboardSection>("overview");
  const [chatType, setChatType] = useState<ChatContactType>("doctors");
  const [chatCount, setChatCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [appointmentState, setAppointmentState] = useState<{
    patientId: string;
    appointments: PatientAppointmentData[];
    now: string;
    error: string;
  } | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const patientId = patient?.id ?? null;

  useEffect(() => {
    let active = true;
    loadPatientSession()
      .then((account) => {
        if (active) setPatient(account);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load your profile.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!patientId) return;
    let active = true;
    loadPatientAppointments()
      .then(({ appointments: records, now }) => {
        if (active) {
          setAppointmentState({
            patientId,
            appointments: records,
            now,
            error: "",
          });
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setAppointmentState({
            patientId,
            appointments: [],
            now: new Date().toISOString(),
            error:
              cause instanceof Error
                ? cause.message
                : "Could not load your appointment history.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [patientId]);

  useEffect(() => {
    if (!patientId) return;
    let active = true;
    const refresh = () => {
      void loadChatCount("patient")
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
  }, [patientId]);

  useEffect(
    () => () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    },
    [imagePreviewUrl],
  );

  const currentAppointmentState =
    appointmentState?.patientId === patientId ? appointmentState : null;
  const appointments = currentAppointmentState?.appointments ?? [];
  const appointmentsLoading = Boolean(patientId && !currentAppointmentState);
  const appointmentsUnavailable = Boolean(currentAppointmentState?.error);

  const handleSignOut = useCallback(async () => {
    setError("");
    try {
      await signOutPatient();
      setPatient(null);
      router.replace("/");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign out.",
      );
    }
  }, [router]);

  const handleCancelAppointment = async (appointmentId: string) => {
    setCancellingId(appointmentId);
    setError("");
    try {
      await cancelPatientAppointment(appointmentId);
      setAppointmentState((current) =>
        current?.patientId === patientId
          ? {
              ...current,
              appointments: current.appointments.map((appointment) =>
                appointment.id === appointmentId
                  ? { ...appointment, status: "cancelled", canCancel: false }
                  : appointment,
              ),
            }
          : current,
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not cancel this appointment.",
      );
    } finally {
      setCancellingId(null);
    }
  };

  const handlePatientImageUpload = async () => {
    if (!imageFile) return;
    setUploadingImage(true);
    setError("");
    try {
      const imageUrl = await uploadPatientImage(imageFile);
      setPatient((current) =>
        current ? { ...current, imageUrl } : current,
      );
      setImageFile(null);
      setImagePreviewUrl(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not upload your photo.",
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handlePatientImageSelection = (file: File | undefined) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setImageFile(null);
      setImagePreviewUrl(null);
      setError("Choose a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImageFile(null);
      setImagePreviewUrl(null);
      setError("Images must be 5 MB or smaller.");
      return;
    }
    setError("");
    setImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
  };

  const snapshotNow = currentAppointmentState
    ? new Date(currentAppointmentState.now).getTime()
    : 0;
  const appointmentOrder = [...appointments].sort((first, second) => {
    const firstUpcoming = isUpcomingAppointment(first, snapshotNow);
    const secondUpcoming = isUpcomingAppointment(second, snapshotNow);
    if (firstUpcoming !== secondUpcoming) return firstUpcoming ? -1 : 1;
    return firstUpcoming
      ? first.startsAt.localeCompare(second.startsAt)
      : second.startsAt.localeCompare(first.startsAt);
  });
  const upcomingAppointments = appointmentOrder.filter((appointment) =>
    isUpcomingAppointment(appointment, snapshotNow),
  );
  const historyAppointments = appointmentOrder.filter(
    (appointment) => !isUpcomingAppointment(appointment, snapshotNow),
  );
  const pendingCount = upcomingAppointments.filter(
    (appointment) => appointment.status === "pending",
  ).length;
  const confirmedCount = upcomingAppointments.filter(
    (appointment) => appointment.status === "confirmed",
  ).length;

  return (
    <main className="account-page">
      {patient ? (
        <header className="patient-dashboard-header">
          <Link className="brand" href="/" aria-label="DocNet home">
            <span className="brand-mark" aria-hidden="true">
              <span />
              <span />
            </span>
            <span>
              doc<span>net</span>
            </span>
          </Link>
          <div className="patient-dashboard-account">
            <span>{patient.fullName}</span>
            <button
              className="sign-in account-signout"
              onClick={() => void handleSignOut()}
              type="button"
            >
              Log out
            </button>
          </div>
        </header>
      ) : (
        <header className="site-header">
          <div className="header-inner">
            <div className="header-brand-location">
              <Link className="brand" href="/" aria-label="DocNet home">
                <span className="brand-mark" aria-hidden="true">
                  <span />
                  <span />
                </span>
                <span>
                  doc<span>net</span>
                </span>
              </Link>
              <LocationIndicator />
            </div>
            <ResponsiveNavigation>
              <Link href="/doctors">Find a doctor</Link>
              <Link href="/centres">Diagnostic centres</Link>
            </ResponsiveNavigation>
          </div>
        </header>
      )}

      {loading ? (
        <section className="patient-profile-content">
          <p className="profile-status" role="status">
            Loading your profile…
          </p>
        </section>
      ) : error && !patient ? (
        <section className="patient-profile-content">
          <section className="profile-status profile-error" role="alert">
            <h1>Profile unavailable</h1>
            <p>{error}</p>
          </section>
        </section>
      ) : patient ? (
        <div className="patient-dashboard-content">
          <div className="patient-dashboard-layout">
            <aside className="patient-dashboard-sidebar">
              <p className="partner-sidebar-label">WORKSPACE</p>
              <nav aria-label="Patient dashboard sections">
                <button
                  aria-pressed={section === "overview"}
                  onClick={() => setSection("overview")}
                  type="button"
                >
                  Overview
                </button>
                <details
                  className="dashboard-association-subnav"
                  open={section === "upcoming" || section === "history"}
                >
                  <summary>Appointments</summary>
                  <div className="dashboard-association-subnav-links">
                    <button
                      aria-pressed={section === "upcoming"}
                      onClick={() => setSection("upcoming")}
                      type="button"
                    >
                      Upcoming
                      <span>
                        {appointmentsLoading || appointmentsUnavailable
                          ? "—"
                          : upcomingAppointments.length}
                      </span>
                    </button>
                    <button
                      aria-pressed={section === "history"}
                      onClick={() => setSection("history")}
                      type="button"
                    >
                      History
                      <span>
                        {appointmentsLoading || appointmentsUnavailable
                          ? "—"
                          : historyAppointments.length}
                      </span>
                    </button>
                  </div>
                </details>
                <details
                  className="dashboard-association-subnav"
                  open={section === "account"}
                >
                  <summary>Account</summary>
                  <div className="dashboard-association-subnav-links">
                    <button
                      aria-pressed={section === "account"}
                      onClick={() => setSection("account")}
                      type="button"
                    >
                      Personal details
                    </button>
                  </div>
                </details>
                <details
                  className="dashboard-association-subnav"
                  open={section === "chats"}
                >
                  <summary>
                    Chats
                    <span className="chat-navigation-count">
                      {chatCount ?? "—"}
                    </span>
                  </summary>
                  <div className="dashboard-association-subnav-links">
                    <button
                      aria-pressed={section === "chats" && chatType === "doctors"}
                      onClick={() => {
                        setChatType("doctors");
                        setSection("chats");
                      }}
                      type="button"
                    >
                      Doctors
                    </button>
                    <button
                      aria-pressed={section === "chats" && chatType === "centres"}
                      onClick={() => {
                        setChatType("centres");
                        setSection("chats");
                      }}
                      type="button"
                    >
                      Centres
                    </button>
                  </div>
                </details>
              </nav>
            </aside>

            <div className="patient-dashboard-main">
              <div className="patient-dashboard-heading">
                <div>
                  <p className="section-kicker">YOUR DOCNET ACCOUNT</p>
                  <h1>
                    {section === "overview"
                      ? "Patient dashboard"
                      : section === "upcoming"
                        ? "Upcoming appointments"
                        : section === "history"
                          ? "Appointment history"
                          : section === "account"
                            ? "Personal details"
                            : "Chats"}
                  </h1>
                  <p>
                    {section === "overview"
                      ? `Welcome back, ${patient.fullName}. Review your appointments and account details.`
                      : section === "upcoming"
                        ? "Requests and confirmed visits scheduled for the future."
                        : section === "history"
                          ? "Your past, cancelled, and declined appointment requests."
                          : section === "account"
                            ? "Your account information and contact verification status."
                            : "Private conversations with doctors and diagnostic centres linked to your appointments."}
                  </p>
                </div>
                <Link className="button button-small" href="/doctors">
                  Find a doctor
                </Link>
              </div>

              {error && (
                <p className="account-error" role="alert">
                  {error}
                </p>
              )}
              {currentAppointmentState?.error && (
                <p className="account-error" role="alert">
                  {currentAppointmentState.error}
                </p>
              )}

              {section === "overview" && (
                <div className="patient-dashboard-sections">
                  <div className="patient-dashboard-summary-grid">
                    <article className="patient-dashboard-summary-card">
                      <span>Upcoming appointments</span>
                      <strong>
                        {appointmentsLoading || appointmentsUnavailable
                          ? "—"
                          : upcomingAppointments.length}
                      </strong>
                    </article>
                    <article className="patient-dashboard-summary-card">
                      <span>Waiting for centre</span>
                      <strong>
                        {appointmentsLoading || appointmentsUnavailable
                          ? "—"
                          : pendingCount}
                      </strong>
                    </article>
                    <article className="patient-dashboard-summary-card">
                      <span>Confirmed</span>
                      <strong>
                        {appointmentsLoading || appointmentsUnavailable
                          ? "—"
                          : confirmedCount}
                      </strong>
                    </article>
                  </div>

                  <section className="patient-dashboard-panel">
                    <div className="patient-dashboard-panel-heading">
                      <div>
                        <p className="section-kicker">NEXT IN YOUR SCHEDULE</p>
                        <h2>Next appointment</h2>
                      </div>
                      <button
                        className="patient-dashboard-text-button"
                        onClick={() => setSection("upcoming")}
                        type="button"
                      >
                        View appointments
                      </button>
                    </div>
                    {appointmentsLoading ? (
                      <p className="profile-status" role="status">
                        Loading your appointments…
                      </p>
                    ) : currentAppointmentState?.error ? (
                      <p className="profile-status">
                        Appointment information is unavailable right now.
                      </p>
                    ) : upcomingAppointments[0] ? (
                      <div className="patient-appointments-list">
                        <PatientAppointmentCard
                          appointment={upcomingAppointments[0]}
                          cancelling={
                            cancellingId === upcomingAppointments[0].id
                          }
                          onCancel={(id) =>
                            void handleCancelAppointment(id)
                          }
                          now={snapshotNow}
                        />
                      </div>
                    ) : (
                      <div className="admin-empty-state">
                        <strong>No upcoming appointments</strong>
                        <span>
                          Requests you make through participating centres will
                          appear here.
                        </span>
                        <Link className="button button-small" href="/doctors">
                          Find a doctor
                        </Link>
                      </div>
                    )}
                  </section>

                  <section className="patient-dashboard-panel patient-dashboard-account-summary">
                    <div className="patient-profile-card">
                      <div className="patient-profile-avatar" aria-hidden="true">
                        {patient.imageUrl ? (
                          <Image
                            alt=""
                            height={58}
                            src={patient.imageUrl}
                            unoptimized
                            width={58}
                          />
                        ) : (
                          patient.fullName
                            .trim()
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((part) => part[0]?.toLocaleUpperCase())
                            .join("")
                        )}
                      </div>
                      <div>
                        <p className="section-kicker">ACCOUNT</p>
                        <h2>{patient.fullName}</h2>
                        <p>Patient account and contact details</p>
                      </div>
                    </div>
                    <button
                      className="button button-small button-outline"
                      onClick={() => setSection("account")}
                      type="button"
                    >
                      View personal details
                    </button>
                  </section>
                </div>
              )}

              {(section === "upcoming" || section === "history") && (
                <section className="patient-dashboard-panel">
                  <div className="patient-dashboard-panel-heading">
                    <div>
                      <p className="section-kicker">
                        {section === "upcoming"
                          ? "SCHEDULED VISITS"
                          : "PAST REQUESTS"}
                      </p>
                      <h2>
                        {section === "upcoming"
                          ? "Your upcoming appointments"
                          : "Your appointment history"}
                      </h2>
                      <p>
                        A request is confirmed only after the diagnostic centre
                        accepts it.
                      </p>
                    </div>
                  </div>
                  {appointmentsLoading ? (
                    <p className="profile-status" role="status">
                      Loading your appointments…
                    </p>
                  ) : currentAppointmentState?.error ? (
                    <p className="profile-status">
                      Appointment information is unavailable right now.
                    </p>
                  ) : (section === "upcoming"
                      ? upcomingAppointments
                      : historyAppointments
                    ).length > 0 ? (
                    <div className="patient-appointments-list">
                      {(section === "upcoming"
                        ? upcomingAppointments
                        : historyAppointments
                      ).map((appointment) => (
                        <PatientAppointmentCard
                          appointment={appointment}
                          cancelling={cancellingId === appointment.id}
                          key={appointment.id}
                          onCancel={(id) =>
                            void handleCancelAppointment(id)
                          }
                          now={snapshotNow}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="admin-empty-state">
                      <strong>
                        {section === "upcoming"
                          ? "No upcoming appointments"
                          : "No appointment history"}
                      </strong>
                      <span>
                        {section === "upcoming"
                          ? "Choose an available time with a doctor to send a request to a centre."
                          : "Completed, declined, or cancelled requests will appear here."}
                      </span>
                      {section === "upcoming" && (
                        <Link className="button button-small" href="/doctors">
                          Find a doctor
                        </Link>
                      )}
                    </div>
                  )}
                </section>
              )}

              {section === "account" && (
                <section className="patient-dashboard-panel">
                  <div className="patient-profile-identity">
                    <div className="patient-profile-avatar" aria-hidden="true">
                      {imagePreviewUrl || patient.imageUrl ? (
                        <Image
                          alt=""
                          height={58}
                          src={imagePreviewUrl ?? patient.imageUrl ?? ""}
                          unoptimized
                          width={58}
                        />
                      ) : (
                        patient.fullName
                          .trim()
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((part) => part[0]?.toLocaleUpperCase())
                          .join("")
                      )}
                    </div>
                    <div>
                      <h2>{patient.fullName}</h2>
                      <p>DocNet patient</p>
                    </div>
                  </div>
                  <div className="patient-profile-photo-editor">
                    <div className="patient-profile-photo-copy">
                      <strong>Profile photo</strong>
                      <span>
                        Add a photo to personalize your DocNet account.
                      </span>
                    </div>
                    <div className="patient-profile-photo-actions">
                      <input
                        accept="image/jpeg,image/png,image/webp"
                        className="patient-profile-file-input"
                        disabled={uploadingImage}
                        id="patient-profile-image"
                        onChange={(event) => {
                          handlePatientImageSelection(
                            event.currentTarget.files?.[0],
                          );
                          event.currentTarget.value = "";
                        }}
                        type="file"
                      />
                      <label
                        className="button button-small button-outline patient-profile-photo-choose"
                        htmlFor="patient-profile-image"
                      >
                        Choose photo
                      </label>
                      <button
                        className="button button-small"
                        disabled={!imageFile || uploadingImage}
                        onClick={() => void handlePatientImageUpload()}
                        type="button"
                      >
                        {uploadingImage ? "Uploading…" : "Upload photo"}
                      </button>
                    </div>
                    <p className="patient-profile-photo-hint" aria-live="polite">
                      {imageFile?.name ??
                        (patient.imageUrl
                          ? "Your photo is saved to your account."
                          : "JPEG, PNG, or WebP · Maximum 5 MB")}
                    </p>
                  </div>
                  <dl className="patient-profile-details">
                    <div>
                      <dt>Full name</dt>
                      <dd>{patient.fullName}</dd>
                    </div>
                    <div>
                      <dt>Email address</dt>
                      <dd>
                        {patient.email ?? "Not provided"}
                        {patient.email && (
                          <span
                            className={`patient-verification ${patient.emailVerified ? "verified" : ""}`}
                          >
                            {patient.emailVerified
                              ? "Verified"
                              : "Not verified"}
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Mobile number</dt>
                      <dd>
                        {patient.phone ?? "Not provided"}
                        {patient.phone && (
                          <span
                            className={`patient-verification ${patient.phoneVerified ? "verified" : ""}`}
                          >
                            {patient.phoneVerified
                              ? "Verified"
                              : "Not verified"}
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </section>
              )}

              {section === "chats" && (
                <ChatWorkspace
                  contactType={chatType}
                  key={chatType}
                  role="patient"
                />
              )}
            </div>
          </div>
        </div>
      ) : (
        <section className="patient-profile-content">
          <section className="profile-status">
            <p className="section-kicker">YOUR DOCNET ACCOUNT</p>
            <h1>Sign in to view your profile</h1>
            <p>
              Create an account or log in to see your patient profile details.
            </p>
            <Link className="button" href="/signup">
              Sign up or log in
            </Link>
          </section>
        </section>
      )}
    </main>
  );
}
