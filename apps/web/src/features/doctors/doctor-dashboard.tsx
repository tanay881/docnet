"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  DoctorRequestError,
  loadDoctorProfile,
  loadDoctorSession,
  saveDoctorProfile,
  signOutDoctor,
  uploadDoctorImage,
  type DoctorAccount,
  type DoctorProfile,
} from "@/lib/doctor";

function reviewLabel(profile: DoctorProfile | null): string {
  if (!profile) return "Profile not submitted";
  if (profile.reviewStatus === "pending") return "Awaiting DocNet review";
  if (profile.reviewStatus === "rejected") return "Changes requested";
  return profile.isPublished
    ? "Approved and published"
    : "Approved — centre connection needed";
}

export default function DoctorDashboard() {
  const router = useRouter();
  const [account, setAccount] = useState<DoctorAccount | null>(null);
  const [profile, setProfile] = useState<DoctorProfile | null>(null);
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
        <div className="doctor-dashboard-content">
          <section className="doctor-dashboard-heading">
            <div>
              <p className="section-kicker">DOCTOR WORKSPACE</p>
              <h1>Your professional profile</h1>
              <p>
                Add accurate professional details so DocNet can review your
                profile before it is shown to patients.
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
                    <small>JPEG, PNG, or WebP. Maximum file size: 5 MB.</small>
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
                      onChange={(event) => setSpecialty(event.target.value)}
                      placeholder="e.g. Cardiology"
                      required
                      value={specialty}
                    />
                  </label>
                  <label className="doctor-form-wide">
                    Qualifications
                    <input
                      maxLength={240}
                      onChange={(event) => setQualification(event.target.value)}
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
                    <dt>Centre connection</dt>
                    <dd>Not connected</dd>
                  </div>
                </dl>
              </section>
            </aside>
          </div>
        </div>
      )}
    </main>
  );
}
