"use client";

import Link from "next/link";
import { LocationIndicator } from "@/components/location-indicator";
import { PatientNavigation } from "@/components/patient-navigation";
import { useEffect, useState } from "react";
import {
  fetchDiagnosticCentres,
  type DirectoryCentre,
  type DirectoryCentreResponse,
} from "@/lib/directory";

const pageSize = 12;

type CentreListState =
  | { status: "loading" }
  | { status: "loaded"; response: DirectoryCentreResponse }
  | { status: "error"; message: string };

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

function CentreCard({ centre }: { centre: DirectoryCentre }) {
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
          <h2>{centre.name}</h2>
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
        <Link className="button button-small" href={`/centres/${centre.id}`}>
          View centre <span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  );
}

export default function CentresPage() {
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<CentreListState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetchDiagnosticCentres(
      { offset, limit: pageSize },
      controller.signal,
    )
      .then((response) => setState({ status: "loaded", response }))
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message:
            cause instanceof Error
              ? cause.message
              : "Could not load diagnostic centres.",
        });
      });

    return () => controller.abort();
  }, [offset, retry]);

  const response = state.status === "loaded" ? state.response : null;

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
          <Link className="button header-button" href="/doctors">
            Find a doctor
          </Link>
        </div>
      </header>

      <section className="centre-directory-content">
        <Link className="profile-back-link" href="/">
          <span aria-hidden="true">←</span> Back to DocNet
        </Link>
        <div className="centre-directory-heading">
          <p className="section-kicker">LOCAL CARE, IN ONE PLACE</p>
          <h1>Diagnostic centres</h1>
          <p>
            Find a participating centre and explore the doctors listed at each
            location.
          </p>
        </div>

        {state.status === "loading" && (
          <p className="directory-centre-loading" role="status">
            Loading diagnostic centres…
          </p>
        )}

        {state.status === "error" && (
          <div className="centre-directory-error" role="alert">
            <h2>Centre directory unavailable</h2>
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

        {response && (
          <>
            <div className="centre-directory-count">
              Showing {response.data.length === 0 ? 0 : offset + 1}–
              {offset + response.data.length} of {response.pagination.total}{" "}
              centres
            </div>
            {response.data.length > 0 ? (
              <div className="directory-centre-grid">
                {response.data.map((centre) => (
                  <CentreCard centre={centre} key={centre.id} />
                ))}
              </div>
            ) : (
              <p className="directory-centre-loading">
                No participating centres are listed yet.
              </p>
            )}
            {response.pagination.total > pageSize && (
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
                  {Math.ceil(response.pagination.total / pageSize)}
                </span>
                <button
                  className="button button-small"
                  disabled={offset + pageSize >= response.pagination.total}
                  onClick={() => setOffset(offset + pageSize)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
        <p className="preview-disclaimer">
          Centre and doctor information marked as unverified has not been
          confirmed with the provider. Please contact the centre to verify
          details before visiting.
        </p>
      </section>

      <footer className="doctor-profile-footer">
        <CentreBrand />
        <span>Better connections for better healthcare.</span>
        <Link href="/doctors">Find a doctor</Link>
      </footer>
    </main>
  );
}
