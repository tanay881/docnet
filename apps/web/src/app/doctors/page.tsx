"use client";

import Link from "next/link";
import { LocationIndicator } from "@/components/location-indicator";
import { PatientNavigation } from "@/components/patient-navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  DirectoryRequestError,
  fetchDoctors,
  fetchLocations,
  fetchSpecialties,
  type DirectoryDoctor,
  type DirectoryLocation,
  type DirectorySpecialty,
} from "@/lib/directory";

const pageSize = 50;

type DirectoryState =
  | { status: "loading" }
  | {
      status: "loaded";
      doctors: DirectoryDoctor[];
      total: number;
    }
  | { status: "error"; message: string };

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

function DoctorListingCard({ doctor }: { doctor: DirectoryDoctor }) {
  const primaryCentre = doctor.centres[0];
  const primarySpecialty = doctor.specialties[0];
  const initials = doctor.name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("");

  return (
    <article className="doctor-directory-card">
      <div className="doctor-directory-card-top">
        <div className="doctor-directory-avatar" aria-hidden="true">
          {doctor.imageUrl ? (
            <span
              style={{ backgroundImage: `url("${doctor.imageUrl}")` }}
            />
          ) : (
            initials
          )}
        </div>
        <span className={`profile-listing-badge ${doctor.isDemo ? "sample" : ""}`}>
          {doctor.isDemo
            ? "Sample listing"
            : doctor.isVerified
              ? "Verified"
              : "Partner listing"}
        </span>
      </div>
      <p className="doctor-directory-specialty">
        {primarySpecialty?.name ?? "Healthcare provider"}
      </p>
      <h2>{doctor.name}</h2>
      <p className="doctor-directory-qualification">
        {doctor.qualification ?? "Qualifications not provided"}
      </p>
      {primaryCentre && (
        <p className="doctor-directory-centre">
          {primaryCentre.name} · {primaryCentre.location.name},{" "}
          {primaryCentre.location.city}
        </p>
      )}
      <Link className="button button-small" href={`/doctors/${doctor.id}`}>
        View doctor and centres <span aria-hidden="true">→</span>
      </Link>
    </article>
  );
}

export default function DoctorsPage() {
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [selectedSpecialty, setSelectedSpecialty] = useState("");
  const [selectedLocation, setSelectedLocation] = useState("");
  const [specialties, setSpecialties] = useState<DirectorySpecialty[]>([]);
  const [locations, setLocations] = useState<DirectoryLocation[]>([]);
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<DirectoryState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetchDoctors(
        {
          query,
          specialty: selectedSpecialty,
          location: selectedLocation,
          offset,
          limit: pageSize,
        },
        controller.signal,
      ),
      fetchSpecialties(controller.signal),
      fetchLocations(controller.signal),
    ])
      .then(([response, availableSpecialties, availableLocations]) => {
        setSpecialties(availableSpecialties);
        setLocations(availableLocations);
        setState({
          status: "loaded",
          doctors: response.data,
          total: response.pagination.total,
        });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message:
            cause instanceof DirectoryRequestError
              ? cause.message
              : "Could not load the doctor directory.",
        });
      });

    return () => controller.abort();
  }, [offset, query, retry, selectedLocation, selectedSpecialty]);

  const resetFilters = () => {
    setQueryInput("");
    setQuery("");
    setSelectedSpecialty("");
    setSelectedLocation("");
    setOffset(0);
  };

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setOffset(0);
    setQuery(queryInput.trim());
  };

  const loaded = state.status === "loaded" ? state : null;

  return (
    <main className="doctor-directory-page">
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
            <Link className="nav-active" href="/doctors">
              Find a doctor
            </Link>
            <Link href="/centres">Diagnostic centres            </Link>
            <Link href="/#how-it-works">How it works</Link>
          </PatientNavigation>
          <Link className="button header-button" href="/centres">
            Browse centres
          </Link>
        </div>
      </header>

      <section className="doctor-directory-content">
        <Link className="profile-back-link" href="/">
          <span aria-hidden="true">←</span> Back to DocNet
        </Link>
        <div className="doctor-directory-heading">
          <p className="section-kicker">LOCAL CARE, IN ONE PLACE</p>
          <h1>Find a doctor</h1>
          <p>
            Browse doctors listed at participating diagnostic centres in
            Howrah. Contact a centre to confirm details and appointment
            availability.
          </p>
        </div>

        <form className="doctor-directory-filters" onSubmit={handleSearch}>
          <label>
            <span className="visually-hidden">Search doctors</span>
            <input
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder="Doctor or speciality"
              value={queryInput}
            />
          </label>
          <label>
            <span className="visually-hidden">Filter by speciality</span>
            <select
              onChange={(event) => {
                setSelectedSpecialty(event.target.value);
                setOffset(0);
              }}
              value={selectedSpecialty}
            >
              <option value="">All specialities</option>
              {specialties.map((specialty) => (
                <option key={specialty.id} value={specialty.slug}>
                  {specialty.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="visually-hidden">Filter by area</span>
            <select
              onChange={(event) => {
                setSelectedLocation(event.target.value);
                setOffset(0);
              }}
              value={selectedLocation}
            >
              <option value="">All Howrah</option>
              {locations.map((location) => (
                <option key={location.id} value={location.slug}>
                  {location.name}
                </option>
              ))}
            </select>
          </label>
          <button className="button button-small" type="submit">
            Search doctors
          </button>
          <button
            className="doctor-directory-reset"
            onClick={resetFilters}
            type="button"
          >
            Clear filters
          </button>
        </form>

        {state.status === "loading" && (
          <p className="directory-centre-loading" role="status">
            Loading doctors…
          </p>
        )}
        {state.status === "error" && (
          <div className="centre-directory-error" role="alert">
            <h2>Doctor directory unavailable</h2>
            <p>{state.message}</p>
            <button
              className="button button-small"
              onClick={() => setRetry((value) => value + 1)}
              type="button"
            >
              Try again
            </button>
          </div>
        )}

        {loaded && (
          <>
            <div className="doctor-directory-count" aria-live="polite">
              Showing {loaded.doctors.length === 0 ? 0 : offset + 1}–
              {offset + loaded.doctors.length} of {loaded.total} doctors
            </div>
            {loaded.doctors.length > 0 ? (
              <div className="doctor-directory-grid">
                {loaded.doctors.map((doctor) => (
                  <DoctorListingCard doctor={doctor} key={doctor.id} />
                ))}
              </div>
            ) : (
              <p className="directory-centre-loading">
                No doctors match those filters. Try another search.
              </p>
            )}
            {loaded.total > pageSize && (
              <div className="directory-pagination">
                <button
                  className="button button-small"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(offset - pageSize, 0))}
                >
                  Previous
                </button>
                <span>
                  Page {Math.floor(offset / pageSize) + 1} of{" "}
                  {Math.ceil(loaded.total / pageSize)}
                </span>
                <button
                  className="button button-small"
                  disabled={offset + pageSize >= loaded.total}
                  onClick={() => setOffset(offset + pageSize)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
        <p className="preview-disclaimer">
          Sample listings are unverified. Please confirm provider information
          and timings directly with the diagnostic centre.
        </p>
      </section>

      <footer className="doctor-profile-footer">
        <DoctorBrand />
        <span>Better connections for better healthcare.</span>
        <Link href="/centres">Diagnostic centres</Link>
      </footer>
    </main>
  );
}
