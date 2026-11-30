"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LocationIndicator } from "@/components/location-indicator";
import { ResponsiveNavigation } from "@/components/responsive-navigation";
import {
  loadPatientSession,
  signOutPatient,
  type PatientAccount,
} from "@/lib/auth";

export default function PatientProfile() {
  const router = useRouter();
  const [patient, setPatient] = useState<PatientAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  const handleSignOut = useCallback(async () => {
    setError("");
    try {
      await signOutPatient();
      router.replace("/");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign out.",
      );
    }
  }, [router]);

  return (
    <main className="account-page">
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
          <ResponsiveNavigation
            mobileActions={
              patient && (
                <button
                  className="mobile-logout-button"
                  onClick={() => void handleSignOut()}
                  type="button"
                >
                  Log out
                </button>
              )
            }
          >
            <Link href="/doctors">Find a doctor</Link>
            <Link href="/centres">Diagnostic centres</Link>
          </ResponsiveNavigation>
          {patient && (
            <button
              className="sign-in account-signout desktop-account-signout"
              onClick={() => void handleSignOut()}
              type="button"
            >
              Log out
            </button>
          )}
        </div>
      </header>

      <section className="patient-profile-content">
        <Link className="profile-back-link" href="/">
          <span aria-hidden="true">←</span> Home
        </Link>
        {loading ? (
          <p className="profile-status" role="status">
            Loading your profile…
          </p>
        ) : error && !patient ? (
          <section className="profile-status profile-error" role="alert">
            <h1>Profile unavailable</h1>
            <p>{error}</p>
          </section>
        ) : patient ? (
          <>
            <p className="section-kicker">YOUR DOCNET ACCOUNT</p>
            <h1>My profile</h1>
            <p className="patient-profile-intro">
              Your patient account details and contact verification status.
            </p>
            {error && (
              <p className="account-error" role="alert">
                {error}
              </p>
            )}
            <div className="patient-profile-card">
              <div className="patient-profile-avatar" aria-hidden="true">
                {patient.fullName
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part[0]?.toLocaleUpperCase())
                  .join("")}
              </div>
              <div>
                <h2>{patient.fullName}</h2>
                <p>DocNet patient</p>
              </div>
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
                      {patient.emailVerified ? "Verified" : "Not verified"}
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
                      {patient.phoneVerified ? "Verified" : "Not verified"}
                    </span>
                  )}
                </dd>
              </div>
            </dl>
            <p className="patient-profile-note">
              Appointment history and medical records will appear here when
              those services are available on DocNet.
            </p>
          </>
        ) : (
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
        )}
      </section>
    </main>
  );
}
