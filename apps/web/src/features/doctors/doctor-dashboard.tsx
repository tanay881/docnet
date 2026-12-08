"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  DoctorRequestError,
  loadDoctorPartnerRequests,
  loadDoctorProfile,
  loadDoctorSession,
  saveDoctorProfile,
  signOutDoctor,
  uploadDoctorImage,
  type DoctorAccount,
  type DoctorPartnerAssociation,
  type DoctorProfile,
} from "@/services/doctor";
import DoctorCentreAssociations, {
  type DoctorAssociationView,
} from "@/features/doctors/doctor-centre-associations";
import ChatWorkspace from "@/features/chat/chat-workspace";
import { loadChatCount } from "@/services/chat";

function reviewLabel(profile: DoctorProfile | null): string {
  if (!profile) return "Profile not submitted";
  if (profile.reviewStatus === "pending") return "Awaiting DocNet review";
  if (profile.reviewStatus === "rejected") return "Changes requested";
  return profile.isPublished
    ? "Approved and published"
    : "Approved — centre connection needed";
}

export default function DoctorDashboard({
  section = "overview",
  associationView = "active",
  chatView = "centres",
}: {
  section?: "overview" | "profile" | "centres" | "chats";
  associationView?: DoctorAssociationView;
  chatView?: "centres" | "patients";
}) {
  const router = useRouter();
  const [account, setAccount] = useState<DoctorAccount | null>(null);
  const [profile, setProfile] = useState<DoctorProfile | null>(null);
  const [associationSummary, setAssociationSummary] = useState<{
    doctorId: string;
    requests?: DoctorPartnerAssociation[];
    error?: string;
  } | null>(null);
  const [chatCount, setChatCount] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [qualification, setQualification] = useState("");
  const [experienceYears, setExperienceYears] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { account: currentAccount } = await loadDoctorSession();
        const { profile: currentProfile } = await loadDoctorProfile();
        if (!active) return;
        setAccount(currentAccount);
        setProfile(currentProfile);
        setName(currentProfile?.name ?? currentAccount.fullName);
        setSpecialty(currentProfile?.specialty ?? "");
        setQualification(currentProfile?.qualification ?? "");
        setExperienceYears(
          currentProfile?.experienceYears === null ||
            currentProfile?.experienceYears === undefined
            ? ""
            : String(currentProfile.experienceYears),
        );
        setImageUrl(currentProfile?.imageUrl ?? null);
      } catch (cause) {
        if (
          cause instanceof DoctorRequestError &&
          cause.status === 401 &&
          active
        ) {
          router.replace("/doctor");
          return;
        }
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load your doctor profile.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (
      section !== "overview" ||
      account?.status !== "approved" ||
      !account.doctorId ||
      profile?.reviewStatus !== "approved"
    ) {
      return;
    }

    let active = true;
    const doctorId = account.doctorId;
    loadDoctorPartnerRequests()
      .then((requests) => {
        if (active) setAssociationSummary({ doctorId, requests });
      })
      .catch((cause: unknown) => {
        if (active) {
          setAssociationSummary({
            doctorId,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not load centre association counts.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [
    account?.doctorId,
    account?.status,
    profile?.isPublished,
    profile?.reviewStatus,
    section,
  ]);

  useEffect(() => {
    if (
      account?.status !== "approved" ||
      !account.doctorId ||
      profile?.reviewStatus !== "approved"
    ) {
      return;
    }

    let active = true;
    const refresh = () => {
      void loadChatCount("doctor")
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
  }, [account?.doctorId, account?.status, profile?.reviewStatus]);

  useEffect(
    () => () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    },
    [imagePreviewUrl],
  );

  const handleImageChange = (file: File | undefined) => {
    setImageFile(file ?? null);
    setImagePreviewUrl(file ? URL.createObjectURL(file) : null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const savedImageUrl = imageFile
        ? await uploadDoctorImage(imageFile)
        : imageUrl;
      const years = experienceYears.trim()
        ? Number.parseInt(experienceYears, 10)
        : null;
      const savedProfile = await saveDoctorProfile({
        name: name.trim(),
        specialty: specialty.trim(),
        qualification: qualification.trim() || null,
        experienceYears: years,
        imageUrl: savedImageUrl,
      });
      setImageUrl(savedImageUrl);
      setImagePreviewUrl(null);
      setImageFile(null);
      setProfile({
        id: savedProfile.doctorId,
        name: name.trim(),
        specialty: specialty.trim(),
        qualification: qualification.trim() || null,
        experienceYears: years,
        imageUrl: savedImageUrl,
        isPublished: false,
        reviewStatus: "pending",
      });
      setAccount((current) =>
        current
          ? {
              ...current,
              doctorId: savedProfile.doctorId,
              status: "pending",
            }
          : current,
      );
      setNotice("Your profile has been submitted for DocNet review.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save your profile.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    setError("");
    try {
      await signOutDoctor();
      router.replace("/doctor");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign out.",
      );
      setSigningOut(false);
    }
  };

  const canManageAssociations =
    account?.status === "approved" &&
    profile?.reviewStatus === "approved";
  const currentAssociationSummary =
    account?.doctorId && associationSummary?.doctorId === account.doctorId
      ? associationSummary
      : null;
  const activeCentreCount = currentAssociationSummary?.requests?.filter(
    (association) => association.associationStatus === "active",
  ).length;
  const requestsNeedingReview = currentAssociationSummary?.requests?.filter(
    (association) =>
      association.associationStatus === "pending_doctor_approval" ||
      association.proposalStatus === "pending_doctor_approval",
  ).length;

  return (
    <main className="partner-page doctor-dashboard-page">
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
        <div className="partner-dashboard-account">
          <span>{account?.fullName ?? "Doctor account"}</span>
          <button
            className="button button-small button-outline"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            type="button"
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </header>

      {loading ? (
        <p className="partner-loading" role="status">
          Loading your profile…
        </p>
      ) : (
        <div className="partner-dashboard-content doctor-dashboard-shell">
          <div className="partner-dashboard-layout">
            <aside className="partner-dashboard-sidebar doctor-dashboard-sidebar">
              <p className="partner-sidebar-label">DOCTOR WORKSPACE</p>
              <nav aria-label="Doctor dashboard sections">
                <Link
                  aria-current={section === "overview" ? "page" : undefined}
                  href="/doctor/dashboard"
                >
                  Overview
                </Link>
                <Link
                  aria-current={section === "profile" ? "page" : undefined}
                  href="/doctor/dashboard/profile"
                >
                  Professional profile
                </Link>
                <details
                  className="dashboard-association-subnav"
                  open={section === "centres"}
                >
                  <summary>Centre associations</summary>
                  <div className="dashboard-association-subnav-links">
                    <Link
                      aria-current={
                        section === "centres" && associationView === "active"
                          ? "page"
                          : undefined
                      }
                      href="/doctor/dashboard/centres"
                    >
                      My centres
                    </Link>
                    <Link
                      aria-current={
                        section === "centres" && associationView === "search"
                          ? "page"
                          : undefined
                      }
                      href="/doctor/dashboard/centres/search"
                    >
                      Search / send request
                    </Link>
                    <Link
                      aria-current={
                        section === "centres" &&
                        associationView === "incoming"
                          ? "page"
                          : undefined
                      }
                      href="/doctor/dashboard/centres/incoming"
                    >
                      Incoming requests
                    </Link>
                    <Link
                      aria-current={
                        section === "centres" && associationView === "sent"
                          ? "page"
                          : undefined
                      }
                      href="/doctor/dashboard/centres/sent"
                    >
                      Sent requests
                    </Link>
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
                    <Link
                      aria-current={
                        section === "chats" && chatView === "centres"
                          ? "page"
                          : undefined
                      }
                      href="/doctor/dashboard/chats/centres"
                    >
                      Centres
                    </Link>
                    <Link
                      aria-current={
                        section === "chats" && chatView === "patients"
                          ? "page"
                          : undefined
                      }
                      href="/doctor/dashboard/chats/patients"
                    >
                      Patients
                    </Link>
                  </div>
                </details>
              </nav>
            </aside>

            <div className="partner-dashboard-main doctor-dashboard-main">
              <section className="doctor-dashboard-heading">
                <div>
                  <p className="section-kicker">DOCTOR WORKSPACE</p>
                  <h1>
                    {section === "overview"
                      ? "Doctor dashboard"
                      : section === "profile"
                        ? "Your professional profile"
                        : section === "chats"
                          ? "Chats"
                          : "Diagnostic centre associations"}
                  </h1>
                  <p>
                    {section === "overview"
                      ? "A quick view of your profile status and diagnostic centre connections."
                      : section === "profile"
                        ? "Manage the professional details DocNet reviews before publication."
                        : section === "chats"
                          ? "Private conversations with patients and connected diagnostic centres."
                          : "Find participating centres, manage requests, and review proposed association terms."}
                  </p>
                </div>
                <span
                  className={`partner-status${profile?.reviewStatus === "approved" ? " active" : ""}`}
                >
                  {reviewLabel(profile)}
                </span>
              </section>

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

              {section === "overview" ? (
                <div className="doctor-dashboard-overview">
                  <div className="dashboard-summary-grid">
                    <article className="dashboard-summary-card">
                      <span>Professional profile</span>
                      <strong className="dashboard-summary-status">
                        {reviewLabel(profile)}
                      </strong>
                    </article>
                    <article className="dashboard-summary-card">
                      <span>Active centre associations</span>
                      <strong>
                        {canManageAssociations
                          ? (activeCentreCount ?? "—")
                          : "—"}
                      </strong>
                    </article>
                    <article className="dashboard-summary-card">
                      <span>Requests needing your review</span>
                      <strong>
                        {canManageAssociations
                          ? (requestsNeedingReview ?? "—")
                          : "—"}
                      </strong>
                    </article>
                  </div>

                  {currentAssociationSummary?.error && (
                    <p className="partner-form-message error" role="alert">
                      {currentAssociationSummary.error}
                    </p>
                  )}

                  <section className="doctor-profile-panel doctor-dashboard-overview-panel">
                    <p className="section-kicker">NEXT STEP</p>
                    <h2>
                      {canManageAssociations
                        ? "Build your centre network"
                        : profile
                          ? "Complete your profile review"
                          : "Set up your professional profile"}
                    </h2>
                    <p>
                      {canManageAssociations
                        ? "Connect with diagnostic centres to make your approved profile available to patients."
                        : profile?.reviewStatus === "rejected"
                          ? "Update the requested details and resubmit your profile for DocNet review."
                          : profile
                            ? "Your profile must be approved and published before you can manage centre associations."
                            : "Add your professional details and submit them for DocNet review."}
                    </p>
                    <Link
                      className="button button-small"
                      href={
                        canManageAssociations
                          ? "/doctor/dashboard/centres/search"
                          : "/doctor/dashboard/profile"
                      }
                    >
                      {canManageAssociations
                        ? "Find diagnostic centres"
                        : "Manage professional profile"}
                    </Link>
                  </section>
                </div>
              ) : section === "profile" ? (
                <div className="doctor-dashboard-grid">
                  <section className="doctor-profile-panel">
                    <div className="doctor-panel-heading">
                      <div>
                        <h2>Profile details</h2>
                        <p>Your public profile is reviewed before publication.</p>
                      </div>
                    </div>
                    <form className="partner-form" onSubmit={handleSubmit}>
                      <div className="doctor-profile-image-row">
                        {imagePreviewUrl || imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            alt="Doctor profile preview"
                            className="doctor-profile-image"
                            src={imagePreviewUrl ?? imageUrl ?? ""}
                          />
                        ) : (
                          <div className="doctor-profile-image doctor-profile-image-empty">
                            Photo
                          </div>
                        )}
                        <label>
                          Profile photo
                          <input
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(event) =>
                              handleImageChange(event.target.files?.[0])
                            }
                            type="file"
                          />
                          <small>
                            JPEG, PNG, or WebP. Maximum file size: 5 MB.
                          </small>
                        </label>
                        {(imagePreviewUrl || imageUrl) && (
                          <button
                            className="partner-text-button danger"
                            onClick={() => {
                              setImageUrl(null);
                              setImagePreviewUrl(null);
                              setImageFile(null);
                            }}
                            type="button"
                          >
                            Remove photo
                          </button>
                        )}
                      </div>
                      <div className="doctor-form-grid">
                        <label>
                          Doctor name
                          <input
                            autoComplete="name"
                            maxLength={160}
                            minLength={2}
                            onChange={(event) => setName(event.target.value)}
                            required
                            value={name}
                          />
                        </label>
                        <label>
                          Speciality
                          <input
                            maxLength={120}
                            minLength={2}
                            onChange={(event) =>
                              setSpecialty(event.target.value)
                            }
                            placeholder="e.g. Cardiology"
                            required
                            value={specialty}
                          />
                        </label>
                        <label className="doctor-form-wide">
                          Qualifications
                          <input
                            maxLength={240}
                            onChange={(event) =>
                              setQualification(event.target.value)
                            }
                            placeholder="e.g. MBBS, MD"
                            value={qualification}
                          />
                        </label>
                        <label>
                          Years of experience
                          <input
                            max={80}
                            min={0}
                            onChange={(event) =>
                              setExperienceYears(event.target.value)
                            }
                            type="number"
                            value={experienceYears}
                          />
                        </label>
                      </div>
                      <div className="doctor-form-actions">
                        <button
                          className="button button-primary"
                          disabled={busy}
                          type="submit"
                        >
                          {busy
                            ? "Saving profile…"
                            : profile
                              ? "Save and resubmit for review"
                              : "Submit profile for review"}
                        </button>
                      </div>
                    </form>
                  </section>

                  <aside className="doctor-profile-sidebar">
                    <section className="doctor-profile-panel">
                      <p className="section-kicker">REVIEW STATUS</p>
                      <h2>{reviewLabel(profile)}</h2>
                      <p>
                        {profile?.reviewStatus === "approved"
                          ? "Your profile has been approved. A participating diagnostic centre connection is needed before you can take part in DocNet centre-based appointments."
                          : profile?.reviewStatus === "rejected"
                            ? "Update your details and submit your profile again. It will remain unpublished until DocNet completes another review."
                            : profile
                              ? "Your profile is not public while DocNet reviews the information you submitted."
                              : "Complete the required profile details and submit them to start the review process."}
                      </p>
                    </section>
                    <section className="doctor-profile-panel doctor-account-panel">
                      <p className="section-kicker">ACCOUNT</p>
                      <dl>
                        <div>
                          <dt>Email</dt>
                          <dd>{account?.email}</dd>
                        </div>
                        <div>
                          <dt>Centre associations</dt>
                          <dd>Manage in Centre associations</dd>
                        </div>
                      </dl>
                    </section>
                  </aside>
                </div>
              ) : section === "chats" ? (
                profile?.reviewStatus === "approved" &&
                account?.status === "approved" ? (
                  <ChatWorkspace
                    contactType={chatView === "patients" ? "patients" : "centres"}
                    key={chatView}
                    role="doctor"
                  />
                ) : (
                  <section className="doctor-profile-panel doctor-associations-locked">
                    <p className="section-kicker">PRIVATE MESSAGES</p>
                    <h2>Chat is not available yet</h2>
                    <p>
                      Chats unlock after DocNet approves your doctor profile.
                    </p>
                  </section>
                )
              ) : profile?.reviewStatus === "approved" &&
                account?.status === "approved" ? (
                <DoctorCentreAssociations view={associationView} />
              ) : (
                <section className="doctor-profile-panel doctor-associations-locked">
                  <p className="section-kicker">CENTRE CONNECTIONS</p>
                  <h2>Connect with diagnostic centres</h2>
                  <p>
                    Centre association requests are available after DocNet
                    approves your doctor profile.
                  </p>
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
