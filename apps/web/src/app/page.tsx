"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { AuthDialog } from "@/components/auth-dialog";
import { LocationIndicator } from "@/components/location-indicator";
import { ResponsiveNavigation } from "@/components/responsive-navigation";
import doctorCarouselStyles from "@/features/doctors/doctor-carousel.module.css";
import {
  loadPatientSession,
  signOutPatient,
  type PatientAccount,
} from "@/services/auth";
import {
  fetchDiagnosticCentres,
  fetchDoctors,
  fetchLocations,
  type DirectoryDoctor,
  type DirectoryCentre,
  type DirectoryLocation,
} from "@/services/directory";

type IconName =
  | "arrow"
  | "calendar"
  | "check"
  | "chevron"
  | "clock"
  | "close"
  | "location"
  | "search"
  | "shield"
  | "star";

type Doctor = DirectoryDoctor;

const specialtyIcons: Record<string, string> = {
  cardiologist: "♡",
  orthopaedic: "⌁",
  paediatrician: "☺",
};

const specialtyColors: Record<string, string> = {
  cardiologist: "lavender",
  orthopaedic: "blue",
  paediatrician: "peach",
};

const featuredDoctorCount = 10;
const featuredCentreCount = 10;

function formatFee(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

function Icon({
  name,
  size = 18,
}: {
  name: IconName;
  size?: number;
}) {
  const paths: Record<IconName, string> = {
    arrow: "M5 12h14m-7-7 7 7-7 7",
    calendar:
      "M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z",
    check: "m5 12 4 4L19 6",
    chevron: "m9 18 6-6-6-6",
    clock: "M12 8v4l2.5 2.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    close: "M18 6 6 18M6 6l12 12",
    location:
      "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    search: "m21 21-4.35-4.35M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0Z",
    shield:
      "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-3-11 2 2 4-4",
    star: "m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z",
  };

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function Logo() {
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

function DoctorCard({
  doctor,
}: {
  doctor: Doctor;
}) {
  const primaryCentre = doctor.centres[0];
  const primarySpecialty = doctor.specialties[0];

  return (
    <article className="doctor-card">
      <div
        className={`doctor-photo ${specialtyColors[primarySpecialty?.slug ?? ""] ?? ""}`}
      >
        {doctor.imageUrl && (
          <div
            className="doctor-photo-image"
            role="img"
            aria-label={`Portrait of ${doctor.name}`}
            style={{ backgroundImage: `url("${doctor.imageUrl}")` }}
          />
        )}
        <span className="verified-badge">
          {doctor.isDemo ? "Sample listing" : doctor.isVerified ? "Verified" : "Partner listing"}
        </span>
      </div>
      <div className="doctor-card-body">
        <div className="doctor-heading">
          <div>
            <p className="doctor-specialty">
              {primarySpecialty?.name ?? "Healthcare provider"}
            </p>
            <h3>{doctor.name}</h3>
          </div>
        </div>
        <p className="doctor-qualification">
          {doctor.qualification ?? "Qualifications not provided"}
        </p>
        <div className="doctor-facts">
          <span>
            <Icon name="calendar" size={15} />
            {doctor.experienceYears === null
              ? "Experience not provided"
              : `${doctor.experienceYears} years experience`}
          </span>
          <span>
            <Icon name="location" size={15} />
            {doctor.centres.length} nearby centres
          </span>
        </div>
        {primaryCentre && (
          <div className="doctor-centre">
            <span className="centre-icon">
              <Icon name="location" size={16} />
            </span>
            <span>
              <strong>{primaryCentre.name}</strong>
              <small>
                {primaryCentre.location.name}, {primaryCentre.location.city}
              </small>
            </span>
          </div>
        )}
        <div className="doctor-card-bottom">
          <p className="consultation-fee">
            {primaryCentre ? (
              <>
                {primaryCentre.consultationFeePaise === null ? (
                  <span>Fee not provided</span>
                ) : (
                  <>
                    <strong>
                      ₹{formatFee(primaryCentre.consultationFeePaise)}
                    </strong>
                    <span>consultation</span>
                  </>
                )}
              </>
            ) : (
              <span>Fee not listed</span>
            )}
          </p>
          {primaryCentre && (
            <Link
              className="button button-small"
              href={`/doctors/${doctor.id}`}
            >
              View centres <Icon name="arrow" size={15} />
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

function DiagnosticCentreCard({ centre }: { centre: DirectoryCentre }) {
  return (
    <article className="directory-centre-card">
      <div
        className="directory-centre-image"
        role="img"
        aria-label={`Photo of ${centre.name}`}
        style={{
          backgroundImage: `url("${centre.imageUrl ?? "/diagnostic-centre.svg"}")`,
        }}
      />
      <div className="directory-centre-card-heading">
        <span className="directory-centre-icon" aria-hidden="true">
          +
        </span>
        <span>
          <span className="directory-centre-badge">
            {centre.isDemo ? "Unverified listing" : "Participating centre"}
          </span>
          <h3>{centre.name}</h3>
        </span>
      </div>
      <p className="directory-centre-location">
        {centre.location.name}, {centre.location.city}
      </p>
      <p className="directory-centre-address">{centre.address}</p>
      <div className="directory-centre-footer">
        <span>
          {centre.doctorCount}{" "}
          {centre.doctorCount === 1 ? "listed doctor" : "listed doctors"}
        </span>
        <Link
          className="button button-small"
          href={`/centres/${centre.id}`}
        >
          View centre <span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  );
}

export default function Home() {
  const [query, setQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [location, setLocation] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [featuredSpecialties, setFeaturedSpecialties] = useState<
    DirectoryDoctor["specialties"]
  >([]);
  const [locations, setLocations] = useState<DirectoryLocation[]>([]);
  const [totalDoctors, setTotalDoctors] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [directoryError, setDirectoryError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [centres, setCentres] = useState<DirectoryCentre[]>([]);
  const [centreError, setCentreError] = useState("");
  const [patient, setPatient] = useState<PatientAccount | null>(null);
  const [authDialogMode, setAuthDialogMode] = useState<"login" | "signup">(
    "login",
  );
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [accountError, setAccountError] = useState("");
  const doctorCarouselRef = useRef<HTMLDivElement>(null);
  const centreCarouselRef = useRef<HTMLDivElement>(null);
  const requestKey = JSON.stringify([
    searchQuery,
    specialty,
    location,
    retryCount,
  ]);
  const loading = loadedKey !== requestKey && directoryError?.key !== requestKey;
  const currentError =
    directoryError?.key === requestKey ? directoryError.message : null;

  useEffect(() => {
    let active = true;
    loadPatientSession()
      .then((currentPatient) => {
        if (active) setPatient(currentPatient);
      })
      .catch((error: unknown) => {
        if (active) {
          setAccountError(
            error instanceof Error
              ? error.message
              : "Could not load your account.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    Promise.all([
      fetchDoctors(
        {
          query: searchQuery,
          specialty,
          location,
          offset: 0,
          limit: featuredDoctorCount,
          random: true,
        },
        controller.signal,
      ),
      fetchLocations(controller.signal),
    ])
      .then(([directory, availableLocations]) => {
        setDoctors(directory.data);
        setTotalDoctors(directory.pagination.total);
        if (!specialty) {
          const sampleSpecialties = new Map<
            string,
            DirectoryDoctor["specialties"][number]
          >();
          for (const doctor of directory.data) {
            for (const doctorSpecialty of doctor.specialties) {
              sampleSpecialties.set(doctorSpecialty.slug, doctorSpecialty);
            }
          }
          setFeaturedSpecialties(
            Array.from(sampleSpecialties.values()).slice(
              0,
              featuredDoctorCount,
            ),
          );
        }
        setLocations(availableLocations);
        setLoadedKey(requestKey);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDirectoryError({
          key: requestKey,
          message:
            error instanceof Error
              ? error.message
              : "Could not load the doctor directory.",
        });
      });

    return () => controller.abort();
  }, [location, requestKey, retryCount, searchQuery, specialty]);

  useEffect(() => {
    const controller = new AbortController();
    fetchDiagnosticCentres(
      { offset: 0, limit: featuredCentreCount },
      controller.signal,
    )
      .then((response) => setCentres(response.data))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setCentreError(
          error instanceof Error
            ? error.message
            : "Could not load diagnostic centres.",
        );
      });

    return () => controller.abort();
  }, []);

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSearchQuery(query.trim());
    document.getElementById("doctors")?.scrollIntoView({ behavior: "smooth" });
  };

  const clearFilters = () => {
    setQuery("");
    setSearchQuery("");
    setLocation("");
    setSpecialty("");
  };

  const scrollDoctors = (direction: -1 | 1) => {
    const carousel = doctorCarouselRef.current;
    if (!carousel) return;
    carousel.scrollBy({
      left: direction * carousel.clientWidth * 0.8,
      behavior: "instant",
    });
  };

  const scrollCentres = (direction: -1 | 1) => {
    const carousel = centreCarouselRef.current;
    if (!carousel) return;
    carousel.scrollBy({
      left: direction * carousel.clientWidth * 0.8,
      behavior: "instant",
    });
  };

  const openAuthDialog = (mode: "login" | "signup") => {
    setAuthDialogMode(mode);
    setAuthDialogOpen(true);
  };

  const handleSignOut = async () => {
    setAccountError("");
    try {
      await signOutPatient();
      setPatient(null);
    } catch (error) {
      setAccountError(
        error instanceof Error ? error.message : "Could not sign out.",
      );
    }
  };

  const closeAuthDialog = useCallback(
    () => setAuthDialogOpen(false),
    [],
  );
  const handleAuthenticated = useCallback((signedInPatient: PatientAccount) => {
    setPatient(signedInPatient);
    setAccountError("");
  }, []);

  return (
    <main>
      <div className="notice-bar">
        <span className="notice-dot" />
        Starting close to home in Howrah, West Bengal
        <Link href="/#how-it-works">
          See how DocNet works <Icon name="arrow" size={13} />
        </Link>
      </div>
      <header className="site-header">
        <div className="header-inner">
          <div className="header-brand-location">
            <Logo />
            <LocationIndicator />
          </div>
          <ResponsiveNavigation
            mobileActions={
              patient ? (
                <>
                  <Link className="mobile-profile-link" href="/profile">
                    My profile
                  </Link>
                  <button
                    className="mobile-logout-button"
                    onClick={() => void handleSignOut()}
                    type="button"
                  >
                    Log out
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => openAuthDialog("login")}
                    type="button"
                  >
                    Log in
                  </button>
                  <Link href="/signup">Sign up</Link>
                </>
              )
            }
          >
            <Link className="nav-active" href="/doctors">
              Find a doctor
            </Link>
            <Link href="/centres">Diagnostic centres</Link>
            <Link href="/#how-it-works">How it works</Link>
          </ResponsiveNavigation>
          <div className="header-actions">
            {patient ? (
              <>
                <Link className="account-greeting" href="/profile">
                  Hi, {patient.fullName.split(" ")[0]}
                </Link>
                <button
                  className="sign-in account-signout"
                  onClick={() => void handleSignOut()}
                  type="button"
                >
                  Log out
                </button>
              </>
            ) : (
              <>
                <button
                  className="sign-in login-link"
                  onClick={() => openAuthDialog("login")}
                  type="button"
                >
                  Log in
                </button>
                <Link
                  className="button header-button signup-link"
                  href="/signup"
                >
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {accountError && (
        <p className="account-error" role="alert">
          {accountError}
        </p>
      )}

      <section className="hero">
        <div className="hero-inner">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="eyebrow-mark">✳</span>
              GOOD CARE, CLOSER TO HOME
            </div>
            <h1>
              Your doctor,
              <br />
              just <span>around the corner.</span>
            </h1>
            <p className="hero-description">
              Find the right doctor and a participating diagnostic centre near
              you to coordinate your appointment.
            </p>
            <form className="search-panel" onSubmit={handleSearch}>
              <label className="search-field">
                <Icon name="search" size={20} />
                <span className="visually-hidden">Doctor or speciality</span>
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Doctor or speciality"
                />
              </label>
              <span className="search-divider" />
              <label className="search-field location-field">
                <Icon name="location" size={20} />
                <span className="visually-hidden">Location</span>
                <select
                  value={location}
                  onChange={(event) => {
                    setLocation(event.target.value);
                  }}
                  aria-label="Choose an area"
                >
                  <option value="">All Howrah</option>
                  {locations.map((area) => (
                    <option key={area.id} value={area.slug}>
                      {area.name}
                    </option>
                  ))}
                </select>
              </label>
              <button className="button search-button" type="submit">
                <span>Search</span>
                <Icon name="arrow" size={17} />
              </button>
            </form>
            <p className="search-footnote">
              <Icon name="shield" size={15} />
              Bookings are coordinated by local diagnostic centres
            </p>
            <div className="hero-trust">
              <div className="avatar-stack" aria-hidden="true">
                <span className="stack-avatar stack-one">S</span>
                <span className="stack-avatar stack-two">A</span>
                <span className="stack-avatar stack-three">M</span>
                <span className="stack-plus">+</span>
              </div>
              <span>
                <strong>Care, connected locally</strong>
                <small>Patients, doctors &amp; trusted centres</small>
              </span>
            </div>
          </div>
          <div className="hero-visual">
            <div className="hero-orbit orbit-one" />
            <div className="hero-orbit orbit-two" />
            <div className="hero-photo">
              <div className="hero-photo-overlay" />
              <div className="photo-caption">
                <span className="caption-check">
                  <Icon name="check" size={14} />
                </span>
                Care that feels closer
              </div>
            </div>
            <div className="floating-card appointment-card">
              <span className="floating-icon">
                <Icon name="calendar" size={19} />
              </span>
              <span>
                <strong>Appointments, made simple</strong>
                <small>Book through a local centre</small>
              </span>
              <span className="floating-arrow">
                <Icon name="arrow" size={16} />
              </span>
            </div>
            <div className="floating-card location-card">
              <span className="location-pin">
                <Icon name="location" size={19} />
              </span>
              <span>
                <strong>Close to you</strong>
                <small>Howrah, West Bengal</small>
              </span>
            </div>
            <div className="hero-sparkle sparkle-one">✳</div>
            <div className="hero-sparkle sparkle-two">✳</div>
          </div>
        </div>
      </section>

      <section className="specialty-section" aria-label="Browse by speciality">
        <div className="specialty-inner">
          <div>
            <p className="section-kicker">A GOOD PLACE TO START</p>
            <h2>What kind of care do you need?</h2>
          </div>
          <div className="specialty-list">
            {[
              { name: "All doctors", slug: "", icon: "✳" },
              ...featuredSpecialties.map((item) => ({
                ...item,
                icon: specialtyIcons[item.slug] ?? "✳",
              })),
            ].map((item) => (
              <button
                className={`specialty-chip ${specialty === item.slug ? "selected" : ""}`}
                key={item.slug || "all-doctors"}
                onClick={() => {
                  setSpecialty(item.slug);
                  document
                    .getElementById("doctors")
                    ?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                <span>{item.icon}</span>
                {item.name}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="doctors-section" id="doctors">
        <div className="section-heading">
          <div>
            <p className="section-kicker">YOUR NEIGHBOURHOOD, YOUR CARE</p>
            <h2>Doctors near you</h2>
            <p className="section-description">
              Browse local doctors and choose a diagnostic centre to arrange
              your appointment.
            </p>
          </div>
          <Link
            className="text-link"
            href="/doctors"
          >
            View all doctors <Icon name="arrow" size={16} />
          </Link>
        </div>
        <div className="results-meta">
          <span>
            {loading
              ? "Loading doctor directory…"
              : `Showing ${doctors.length} randomly selected doctors from ${totalDoctors} in Howrah`}
          </span>
          <span className="sample-label">
            Demo listings are samples, not verified providers
          </span>
        </div>
        {currentError ? (
          <div className="directory-error" role="alert">
            <h3>Doctor directory unavailable</h3>
            <p>{currentError} Check the API and database, then try again.</p>
            <button
              className="button button-small"
              onClick={() => setRetryCount((count) => count + 1)}
            >
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="directory-loading" role="status">
            Loading doctors from DocNet…
          </div>
        ) : doctors.length ? (
          <>
            <div className={doctorCarouselStyles.controls}>
              <span>Scroll to explore doctors</span>
              <div>
                <button
                  aria-label="Scroll to previous doctors"
                  className={`${doctorCarouselStyles.arrow} ${doctorCarouselStyles.previousArrow}`}
                  onClick={() => scrollDoctors(-1)}
                  type="button"
                >
                  <Icon name="chevron" size={18} />
                </button>
                <button
                  aria-label="Scroll to more doctors"
                  className={doctorCarouselStyles.arrow}
                  onClick={() => scrollDoctors(1)}
                  type="button"
                >
                  <Icon name="chevron" size={18} />
                </button>
              </div>
            </div>
            <div
              aria-label="Randomly selected doctors"
              className={`doctor-grid ${doctorCarouselStyles.carousel}`}
              id="featured-doctors-list"
              ref={doctorCarouselRef}
              tabIndex={0}
            >
              {doctors.map((doctor) => (
                <DoctorCard doctor={doctor} key={doctor.id} />
              ))}
            </div>
          </>
        ) : (
          <div className="empty-state">
            <span className="empty-icon">
              <Icon name="search" size={25} />
            </span>
            <h3>No doctors found just yet</h3>
            <p>Try another speciality or Howrah neighbourhood.</p>
            <button
              className="button button-small"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          </div>
        )}
        <p className="preview-disclaimer">
          Listings marked as samples are illustrative demo records. Live
          provider profiles and appointment availability will be verified
          before launch.
        </p>
      </section>

      <section className="directory-centres-section" id="diagnostic-centres">
        <div className="section-heading">
          <div>
            <p className="section-kicker">CARE, CONNECTED LOCALLY</p>
            <h2>Diagnostic centres near you</h2>
            <p className="section-description">
              Explore centres and see the doctors who consult at each location.
            </p>
          </div>
          <Link className="text-link" href="/centres">
            View all centres <Icon name="arrow" size={16} />
          </Link>
        </div>
        {centreError ? (
          <p className="directory-centre-error" role="alert">
            {centreError}
          </p>
        ) : centres.length > 0 ? (
          <>
            <div className={doctorCarouselStyles.controls}>
              <span>Scroll to explore diagnostic centres</span>
              <div>
                <button
                  aria-label="Scroll to previous diagnostic centres"
                  className={`${doctorCarouselStyles.arrow} ${doctorCarouselStyles.previousArrow}`}
                  onClick={() => scrollCentres(-1)}
                  type="button"
                >
                  <Icon name="chevron" size={18} />
                </button>
                <button
                  aria-label="Scroll to more diagnostic centres"
                  className={`${doctorCarouselStyles.arrow}`}
                  onClick={() => scrollCentres(1)}
                  type="button"
                >
                  <Icon name="chevron" size={18} />
                </button>
              </div>
            </div>
            <div
              aria-label="Diagnostic centres near you"
              className={`directory-centre-grid ${doctorCarouselStyles.centreCarousel}`}
              id="featured-centres-list"
              ref={centreCarouselRef}
              tabIndex={0}
            >
              {centres.map((centre) => (
                <DiagnosticCentreCard centre={centre} key={centre.id} />
              ))}
            </div>
          </>
        ) : (
          <p className="directory-centre-loading" role="status">
            Loading diagnostic centres…
          </p>
        )}
      </section>

      <section className="how-section" id="how-it-works">
        <div className="how-inner">
          <div className="how-heading">
            <p className="section-kicker">A MORE CONNECTED WAY TO GET CARE</p>
            <h2>Simple steps. Local support.</h2>
            <p>
              Your appointment is arranged with a doctor through a
              participating diagnostic centre.
            </p>
            <Link className="text-link" href="/doctors">
              Find a doctor near you <Icon name="arrow" size={16} />
            </Link>
          </div>
          <div className="steps">
            <article className="step-card">
              <span className="step-number">01</span>
              <span className="step-icon">
                <Icon name="search" size={22} />
              </span>
              <h3>Find your doctor</h3>
              <p>
                Explore doctors by speciality and see the centres they work
                with.
              </p>
            </article>
            <span className="step-connector" aria-hidden="true">
              <Icon name="arrow" size={17} />
            </span>
            <article className="step-card">
              <span className="step-number">02</span>
              <span className="step-icon">
                <Icon name="calendar" size={22} />
              </span>
              <h3>Choose a centre</h3>
              <p>
                Choose a participating local diagnostic centre linked with
                your doctor.
              </p>
            </article>
            <span className="step-connector" aria-hidden="true">
              <Icon name="arrow" size={17} />
            </span>
            <article className="step-card">
              <span className="step-number">03</span>
              <span className="step-icon">
                <Icon name="check" size={22} />
              </span>
              <h3>Confirm with the centre</h3>
              <p>
                The centre coordinates your appointment details with the
                doctor.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="centre-cta" id="for-centres">
        <div className="centre-cta-icon">
          <Icon name="location" size={24} />
        </div>
        <div>
          <p className="section-kicker">FOR LOCAL HEALTHCARE PROVIDERS</p>
          <h2>Are you a diagnostic centre?</h2>
          <p>
            Help patients discover doctors and coordinate appointments at your
            centre.
          </p>
        </div>
        <Link className="button centre-button" href="/partner">
          Open partner dashboard <Icon name="arrow" size={16} />
        </Link>
      </section>

      <footer className="site-footer">
        <div className="footer-main">
          <div className="footer-brand">
            <Logo />
            <p>Better connections for better healthcare.</p>
          </div>
          <div className="footer-links">
            <Link href="/doctors">Find a doctor</Link>
            <Link href="/centres">Diagnostic centres</Link>
            <Link href="/#how-it-works">How it works</Link>
            <Link href="/doctor">Doctor portal</Link>
            <Link href="/#for-centres">For diagnostic centres</Link>
          </div>
          <Link className="footer-location" href="/doctors">
            <Icon name="location" size={16} />
            Starting in Howrah, West Bengal
          </Link>
        </div>
        <div className="footer-bottom">
          <span>© 2026 DocNet. Better connections for better healthcare.</span>
          <span>Appointment requests require centre confirmation</span>
        </div>
      </footer>

      {authDialogOpen && (
        <AuthDialog
          initialMode={authDialogMode}
          onClose={closeAuthDialog}
          onAuthenticated={handleAuthenticated}
        />
      )}

    </main>
  );
}
