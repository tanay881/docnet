"use client";

import Link from "next/link";
import Image from "next/image";
import { use, useEffect, useMemo, useState } from "react";
import { LocationIndicator } from "@/components/location-indicator";
import { PatientNavigation } from "@/components/patient-navigation";
import {
  centreOpeningDays,
  DirectoryRequestError,
  fetchDiagnosticCentre,
  type DirectoryCentreDetail,
} from "@/services/directory";

type CentrePageProps = {
  params: Promise<{ centreId: string }>;
};

type CentreProfileState =
  | { centreId: string; centre: DirectoryCentreDetail }
  | { centreId: string; error: string };

function CentreBrand() {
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

function getMapEmbedUrl(centre: DirectoryCentreDetail): string | null {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_API_KEY;
  if (!apiKey) return null;

  const search = [
    centre.name,
    centre.address,
    centre.location.city,
    centre.location.state,
  ].join(", ");
  const url = new URL("https://www.google.com/maps/embed/v1/place");
  url.searchParams.set("key", apiKey);
  url.searchParams.set("q", search);
  return url.toString();
}

export default function CentreProfile({ params }: CentrePageProps) {
  const { centreId } = use(params);
  const [profile, setProfile] = useState<CentreProfileState | null>(null);
  const [doctorFilter, setDoctorFilter] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchDiagnosticCentre(centreId, controller.signal)
      .then((centre) => setProfile({ centreId, centre }))
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setProfile({
          centreId,
          error:
            cause instanceof DirectoryRequestError && cause.status === 404
              ? "This centre profile is no longer available."
              : "We could not load this centre profile. Please try again.",
        });
      });

    return () => controller.abort();
  }, [centreId]);

  const currentProfile =
    profile?.centreId === centreId ? profile : null;
  const centre =
    currentProfile && "centre" in currentProfile
      ? currentProfile.centre
      : null;
  const error =
    currentProfile && "error" in currentProfile
      ? currentProfile.error
      : null;
  const mapEmbedUrl = centre ? getMapEmbedUrl(centre) : null;
  const doctors = useMemo(() => {
    const query = doctorFilter.trim().toLocaleLowerCase();
    if (!centre || !query) return centre?.doctors ?? [];
    return centre.doctors.filter((doctor) =>
      [doctor.name, ...doctor.specialties.map((specialty) => specialty.name)]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query),
    );
  }, [centre, doctorFilter]);

  return (
    <main className="centre-directory-page">
      <div className="notice-bar">
        <span className="notice-dot" />
        Starting close to home in Howrah, West Bengal
      </div>
      <header className="site-header">
        <div className="header-inner">
          <div className="header-brand-location">
            <CentreBrand />
            <LocationIndicator />
          </div>
          <PatientNavigation>
            <Link href="/doctors">Find a doctor</Link>
            <Link href="/centres" className="nav-active">
              Diagnostic centres
            </Link>
            <Link href="/#how-it-works">How it works</Link>
          </PatientNavigation>
          <Link className="button header-button" href="/centres">
            All centres
          </Link>
        </div>
      </header>

      <div className="centre-profile-content">
        <Link className="profile-back-link" href="/centres">
          <span aria-hidden="true">←</span> All diagnostic centres
        </Link>

        {!currentProfile && (
          <p className="profile-status" role="status">
            Loading diagnostic centre…
          </p>
        )}

        {error && (
          <section className="profile-status profile-error" role="alert">
            <h1>Centre profile unavailable</h1>
            <p>{error}</p>
            <Link className="button" href="/centres">
              Browse diagnostic centres
            </Link>
          </section>
        )}

        {centre && (
          <>
            <section className="centre-profile-hero">
              {centre.imageUrl ? (
                <div
                  className="centre-profile-image"
                  role="img"
                  aria-label={`Photo of ${centre.name}`}
                  style={{ backgroundImage: `url("${centre.imageUrl}")` }}
                />
              ) : (
                <Image
                  className="centre-profile-image"
                  src="/diagnostic-centre.svg"
                  alt="Illustration of a diagnostic centre"
                  width={960}
                  height={640}
                  sizes="(max-width: 760px) 100vw, 280px"
                />
              )}
              <div>
                <span
                  className={`profile-listing-badge ${centre.isDemo ? "sample" : ""}`}
                >
                  {centre.isDemo ? "Unverified listing" : "Participating centre"}
                </span>
                <p className="profile-specialties">
                  {centre.location.name}, {centre.location.city}
                </p>
                <h1>{centre.name}</h1>
                <p className="centre-profile-address">{centre.address}</p>
                <div className="centre-contact-list">
                  {centre.phoneNumbers.length > 0 ? (
                    centre.phoneNumbers.map((phone) => (
                      <a href={`tel:${phone}`} key={phone}>
                        Call {phone}
                      </a>
                    ))
                  ) : (
                    <span>Phone number not provided</span>
                  )}
                </div>
              </div>
            </section>

            {centre.sourceNote && (
              <aside className="centre-source-notice" role="note">
                <strong>Unverified source information</strong>
                <p>{centre.sourceNote}</p>
                <span>
                  The centre and doctor information below is transcribed and
                  should be confirmed with the clinic before relying on it.
                </span>
              </aside>
            )}

            <section className="profile-section centre-details-section">
              <div className="profile-section-heading">
                <p className="section-kicker">VISIT INFORMATION</p>
                <h2>More about this centre</h2>
                <p>Check the location, weekly opening hours, and services.</p>
              </div>
              <div className="centre-details-grid">
                <article className="centre-detail-card">
                  <p className="section-kicker">LOCATION</p>
                  <h3>Find this centre</h3>
                  <address>{centre.address}</address>
                  {mapEmbedUrl ? (
                    <iframe
                      className="centre-location-map"
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                      src={mapEmbedUrl}
                      title={`Map showing ${centre.name}`}
                    />
                  ) : (
                    <div
                      className="centre-location-map centre-location-map-placeholder"
                      role="status"
                    >
                      Map unavailable. Set
                      {" "}
                      NEXT_PUBLIC_GOOGLE_MAPS_EMBED_API_KEY in
                      {" "}
                      apps/web/.env.local and restart the web server.
                    </div>
                  )}
                </article>
                <article className="centre-detail-card">
                  <p className="section-kicker">WEEKLY SCHEDULE</p>
                  <h3>Opening hours</h3>
                  <ul className="centre-opening-hours-list">
                    {centreOpeningDays.map((day) => {
                      const schedule = centre.openingHours[day];
                      const dayLabel = `${day[0]?.toUpperCase() ?? ""}${day.slice(1)}`;
                      return (
                        <li key={day}>
                          <span>{dayLabel}</span>
                          <strong>
                            {schedule.status === "open"
                              ? `${schedule.opensAt}–${schedule.closesAt}`
                              : schedule.status === "closed"
                                ? "Closed"
                                : "Not provided"}
                          </strong>
                        </li>
                      );
                    })}
                  </ul>
                </article>
              </div>
              <div className="centre-services-detail">
                <div className="profile-section-heading">
                  <p className="section-kicker">TESTS AND TREATMENTS</p>
                  <h3>Services available</h3>
                  <p>
                    Contact the centre to confirm availability and pricing.
                  </p>
                </div>
                {centre.services.length > 0 ? (
                  <div className="centre-service-grid">
                    {centre.services.map((service) => (
                      <article className="centre-service-card" key={service.id}>
                        {service.imageUrl && (
                          <div
                            className="centre-service-image"
                            role="img"
                            aria-label={service.name}
                            style={{
                              backgroundImage: `url("${service.imageUrl}")`,
                            }}
                          />
                        )}
                        <h3>{service.name}</h3>
                        <p>
                          {service.description ?? "Description not provided"}
                        </p>
                        <strong>
                          {service.pricePaise === null
                            ? "Price not provided"
                            : `₹${new Intl.NumberFormat("en-IN").format(
                                service.pricePaise / 100,
                              )}`}
                        </strong>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="profile-empty-centres">
                    No diagnostic services are listed for this centre yet.
                  </p>
                )}
              </div>
            </section>

            <section className="profile-section centre-doctors-section">
              <div className="profile-section-heading">
                <p className="section-kicker">DOCTORS AT THIS CENTRE</p>
                <h2>{centre.doctors.length} listed doctors</h2>
                <p>
                  Browse the doctor details and timings currently listed for
                  this location.
                </p>
              </div>

              <label className="centre-doctor-search">
                <span className="visually-hidden">Search doctors at centre</span>
                <span aria-hidden="true">⌕</span>
                <input
                  onChange={(event) => setDoctorFilter(event.target.value)}
                  placeholder="Search by doctor or speciality"
                  value={doctorFilter}
                />
              </label>

              {doctors.length > 0 ? (
                <div className="centre-doctor-grid">
                  {doctors.map((doctor) => (
                    <Link
                      className="centre-doctor-card"
                      href={`/doctors/${encodeURIComponent(doctor.id)}`}
                      key={doctor.id}
                      aria-label={`View doctor profile: ${doctor.name}`}
                    >
                      <div className="centre-doctor-card-top">
                        <div className="centre-doctor-initials" aria-hidden="true">
                          {doctor.name
                            .split(/\s+/)
                            .map((part) => part[0])
                            .slice(0, 2)
                            .join("")}
                        </div>
                        <span className="profile-listing-badge sample">
                          Unverified
                        </span>
                      </div>
                      <p className="centre-doctor-specialty">
                        {doctor.specialties
                          .map((specialty) => specialty.name)
                          .join(", ")}
                      </p>
                      <h3>{doctor.name}</h3>
                      <p className="centre-doctor-qualification">
                        {doctor.qualification ?? "Qualifications not provided"}
                      </p>
                      <div className="centre-doctor-timing">
                        <span>Doctor-approved schedule</span>
                        <strong>
                          {doctor.centres[0]?.timings ??
                            "Not provided — please call to confirm"}
                        </strong>
                      </div>
                      {(doctor.centres[0]?.consultationMode ||
                        doctor.centres[0]?.slotDurationMinutes) && (
                        <p className="centre-doctor-fee">
                          {doctor.centres[0]?.consultationMode === "in_clinic"
                            ? "In-clinic consultation"
                            : doctor.centres[0]?.consultationMode === "online"
                              ? "Online consultation"
                              : ""}
                          {doctor.centres[0]?.consultationMode &&
                          doctor.centres[0]?.slotDurationMinutes
                            ? " · "
                            : ""}
                          {doctor.centres[0]?.slotDurationMinutes
                            ? `${doctor.centres[0].slotDurationMinutes}-minute slots`
                            : ""}
                        </p>
                      )}
                      <p className="centre-doctor-fee">
                        Consultation fee:{" "}
                        {doctor.centres[0]?.consultationFeePaise === null ||
                        doctor.centres[0]?.consultationFeePaise === undefined
                          ? "Not provided"
                          : `₹${new Intl.NumberFormat("en-IN").format(
                              doctor.centres[0].consultationFeePaise / 100,
                            )}`}
                      </p>
                      <span className="centre-doctor-profile-link">
                        View doctor profile <span aria-hidden="true">→</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="profile-empty-centres">
                  {centre.doctors.length === 0
                    ? "No doctors are listed at this centre yet. Please check back soon."
                    : "No doctors match that search. Try another name or speciality."}
                </p>
              )}
            </section>

            <p className="profile-booking-note">
              Choose a doctor above to request an appointment through this
              centre. The centre must confirm your request before it is booked;
              DocNet does not collect payment.
            </p>
          </>
        )}
      </div>

      <footer className="doctor-profile-footer">
        <CentreBrand />
        <span>Better connections for better healthcare.</span>
        <Link href="/centres">All diagnostic centres</Link>
      </footer>
    </main>
  );
}
