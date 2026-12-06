"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AuthDialog } from "@/components/auth-dialog";
import { ResponsiveNavigation } from "@/components/responsive-navigation";
import {
  loadPatientSession,
  signOutPatient,
  type PatientAccount,
} from "@/services/auth";

export function PatientNavigation({ children }: { children: ReactNode }) {
  const [patient, setPatient] = useState<PatientAccount | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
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
              : "Could not load your account.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSignOut = useCallback(async () => {
    setError("");
    try {
      await signOutPatient();
      setPatient(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign out.",
      );
    }
  }, []);

  const handleAuthenticated = useCallback((account: PatientAccount) => {
    setPatient(account);
    setError("");
  }, []);
  const handleAuthDialogClose = useCallback(
    () => setAuthDialogOpen(false),
    [],
  );
  const mobileActions = patient ? (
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
      <button onClick={() => setAuthDialogOpen(true)} type="button">
        Log in
      </button>
      <Link href="/signup">Sign up</Link>
    </>
  );

  return (
    <>
      <ResponsiveNavigation mobileActions={mobileActions}>
        {children}
      </ResponsiveNavigation>
      <div className="header-actions patient-navigation-actions">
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
              onClick={() => setAuthDialogOpen(true)}
              type="button"
            >
              Log in
            </button>
            <Link className="button header-button signup-link" href="/signup">
              Sign up
            </Link>
          </>
        )}
      </div>
      {error && (
        <p className="account-error patient-navigation-error" role="alert">
          {error}
        </p>
      )}
      {authDialogOpen && (
        <AuthDialog
          initialMode="login"
          onAuthenticated={handleAuthenticated}
          onClose={handleAuthDialogClose}
        />
      )}
    </>
  );
}
