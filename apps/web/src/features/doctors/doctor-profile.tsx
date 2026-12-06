"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { LocationIndicator } from "@/components/location-indicator";
import { PatientNavigation } from "@/components/patient-navigation";
import {
  DirectoryRequestError,
  fetchDoctor,
  type DirectoryDoctor,
} from "@/services/directory";
import { DoctorBooking } from "@/features/patients/doctor-booking";

type DoctorPageProps = {
  params: Promise<{ doctorId: string }>;
};

type ProfileState =
  | { doctorId: string; doctor: DirectoryDoctor }
  | { doctorId: string; error: string };

function formatFee(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

function DoctorBrand() {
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

export default function DoctorProfile({ params }: DoctorPageProps) {
  const { doctorId } = use(params);
  const [profile, setProfile] = useState<ProfileState | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    fetchDoctor(doctorId, controller.signal)
      .then((doctor) => setProfile({ doctorId, doctor }))
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setProfile({
          doctorId,
          error:
            cause instanceof DirectoryRequestError && cause.status === 404
              ? "This doctor profile is no longer available."
              : "We could not load this doctor profile. Please try again.",
        });
      });

    return () => controller.abort();
  }, [doctorId]);

  const currentProfile =
    profile?.doctorId === doctorId ? profile : null;
  const doctor =
    currentProfile && "doctor" in currentProfile
      ? currentProfile.doctor
      : null;
  const error =
    currentProfile && "error" in currentProfile
      ? currentProfile.error
      : null;
  const initials = doctor?.name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("");

  return (
    <main className="doctor-profile-page">
      <div className="notice-bar">
        <span className="notice-dot" />
        Starting close to home in Howrah, West Bengal
      </div>
      <header className="site-header">
        <div className="header-inner">
          <div className="header-brand-location">
            <DoctorBrand />
            <LocationIndicator />
          </div>
          <PatientNavigation>
            <Link href="/doctors" className="nav-active">
              Find a doctor
            </Link>
            <Link href="/centres">Diagnostic centres            </Link>
            <Link href="/#how-it-works">How it works</Link>
          </PatientNavigation>
        </div>
      </header>

      <div className="doctor-profile-content">
        <Link className="profile-back-link" href="/doctors">
          <span aria-hidden="true">←</span> Back to doctors
        </Link>

        {!currentProfile && (
          <p className="profile-status" role="status">
            Loading doctor profile…
          </p>
        )}

        {error && (
          <section className="profile-status profile-error" role="alert">
            <h1>Doctor profile unavailable</h1>
            <p>{error}</p>
            <Link className="button" href="/doctors">
              Browse available doctors
            </Link>
          </section>
        )}

        {doctor && (
          <>
            <section className="doctor-profile-hero">
              <div className="profile-portrait">
                {doctor.imageUrl ? (
                  <div
                    className="profile-portrait-image"
                    role="img"
                    aria-label={`Portrait of ${doctor.name}`}
                    style={{ backgroundImage: `url("${doctor.imageUrl}")` }}
                  />
                ) : (
                  <span aria-hidden="true">{initials}</span>
                )}
              </div>
              <div className="profile-intro">
                <span
                  className={`profile-listing-badge ${doctor.isDemo ? "sample" : ""}`}
                >
                  {doctor.isDemo
                    ? "Sample listing"
                    : doctor.isVerified
                      ? "Verified profile"
                      : "Partner listing"}
                </span>
                <p className="profile-specialties">
                  {doctor.specialties.map((specialty) => specialty.name).join(" · ")}
                </p>
                <h1>{doctor.name}</h1>
                <p className="profile-qualification">
                  {doctor.qualification ?? "Qualifications not provided"}
                </p>
                {doctor.experienceYears === null ? (
                  <p className="profile-experience-unavailable">
                    Experience information not provided
                  </p>
                ) : (
                  <div className="profile-experience">
                    <span className="profile-experience-number">
                      {doctor.experienceYears}
                    </span>
                    <span>
                      years of
                      <br />
                      experience
                    </span>
                  </div>
                )}
              </div>
            </section>

            {doctor.isDemo && (
              <p className="profile-sample-notice">
                This is illustrative sample information, not a real or verified
                provider profile.
              </p>
            )}

            <section className="profile-section">
              <div className="profile-section-heading">
                <p className="section-kicker">DOCTOR PROFILE</p>
                <h2>Qualifications &amp; specialities</h2>
                <p>
                  Review the doctor’s listed qualifications and areas of care
                  before choosing a participating diagnostic centre.
                </p>
              </div>
              <div className="profile-detail-grid">
                <article className="profile-detail-card">
                  <span className="profile-detail-label">Qualifications</span>
                  <strong>
                    {doctor.qualification ?? "Not provided in the source"}
                  </strong>
                </article>
                <article className="profile-detail-card">
                  <span className="profile-detail-label">Specialities</span>
                  <strong>
                    {doctor.specialties.map((specialty) => specialty.name).join(", ")}
                  </strong>
                </article>
                <article className="profile-detail-card">
                  <span className="profile-detail-label">Experience</span>
                  <strong>
                    {doctor.experienceYears === null
                      ? "Not provided in the source"
                      : `${doctor.experienceYears} years`}
                  </strong>
                </article>
              </div>
            </section>

            <section className="profile-section profile-centres-section">
              <div className="profile-section-heading">
                <p className="section-kicker">PARTICIPATING LOCATIONS</p>
                <h2>Diagnostic centres</h2>
                <p>
                  Appointments with this doctor are coordinated through these
                  participating diagnostic centres.
                </p>
              </div>
              {doctor.centres.length > 0 ? (
                <div className="profile-centre-grid">
                  {doctor.centres.map((centre) => (
                    <article className="profile-centre-card" key={centre.id}>
                      <div className="profile-centre-heading">
                        <span className="profile-centre-mark" aria-hidden="true">
                          +
                        </span>
                        <span>
                          <h3>{centre.name}</h3>
                          <p>
                            {centre.location.name}, {centre.location.city}
                          </p>
                        </span>
                      </div>
                      <p className="profile-centre-address">{centre.address}</p>
                      <div className="profile-centre-fee">
                        <span>Listed consultation fee</span>
                        <strong>
                          {centre.consultationFeePaise === null
                            ? "Not provided"
                            : `₹${formatFee(centre.consultationFeePaise)}`}
                        </strong>
                      </div>
                      {centre.timings && (
                        <p className="profile-centre-timings">
                          <strong>Doctor-approved schedule:</strong>{" "}
                          {centre.timings}
                        </p>
                      )}
                      {(centre.consultationMode || centre.slotDurationMinutes) && (
                        <p className="profile-centre-timings">
                          {centre.consultationMode
                            ? centre.consultationMode === "in_clinic"
                              ? "In-clinic consultation"
                              : "Online consultation"
                            : ""}
                          {centre.consultationMode &&
                          centre.slotDurationMinutes
                            ? " · "
                            : ""}
                          {centre.slotDurationMinutes
                            ? `${centre.slotDurationMinutes}-minute slots`
                            : ""}
                        </p>
                      )}
                      <DoctorBooking centre={centre} doctor={doctor} />
                    </article>
                  ))}
                </div>
              ) : (
                <p className="profile-empty-centres">
                  No participating centre information is currently available.
                </p>
              )}
              <p className="profile-booking-note">
                Appointment requests are sent to the selected centre. Your time
                is confirmed only after the centre accepts the request.
              </p>
            </section>
          </>
        )}
      </div>

      <footer className="doctor-profile-footer">
        <DoctorBrand />
        <span>Better connections for better healthcare.</span>
        <Link href="/doctors">Find another doctor</Link>
      </footer>
    </main>
  );
}
