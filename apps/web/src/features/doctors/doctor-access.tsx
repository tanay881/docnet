"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  DoctorRequestError,
  loadDoctorSession,
  registerDoctor,
  signInDoctor,
} from "@/services/doctor";

type AccessMode = "register" | "login";

export default function DoctorAccess() {
  const router = useRouter();
  const [mode, setMode] = useState<AccessMode>("register");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [checkingSession, setCheckingSession] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    loadDoctorSession()
      .then(() => {
        if (active) router.replace("/doctor/dashboard");
      })
      .catch((cause: unknown) => {
        if (
          active &&
          !(cause instanceof DoctorRequestError && cause.status === 401)
        ) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not check your doctor session.",
          );
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "register") {
        await registerDoctor({ fullName: fullName.trim(), email, password });
      } else {
        await signInDoctor({ email, password });
      }
      router.push("/doctor/dashboard");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not continue right now.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="partner-page doctor-access-page">
      <header className="site-header">
        <div className="header-inner">
          <Link className="brand" href="/" aria-label="DocNet home">
            <span className="brand-mark" aria-hidden="true">
              <span />
              <span />
            </span>
            <span>
              doc<span>net</span>
            </span>
          </Link>
          <Link className="sign-in" href="/">
            Patient website
          </Link>
        </div>
      </header>

      <section className="partner-access-layout doctor-access-layout">
        <div className="partner-access-intro">
          <p className="section-kicker">DOCNET DOCTOR PORTAL</p>
          <h1>Build your professional profile.</h1>
          <p>
            Introduce your qualifications and speciality to patients looking
            for care through DocNet.
          </p>
          <ul>
            <li>Create your doctor profile before connecting to a centre</li>
            <li>Submit your details for DocNet review before publication</li>
            <li>Connect with participating diagnostic centres later</li>
          </ul>
        </div>

        <section className="partner-access-card">
          <p className="section-kicker">
            {mode === "register" ? "GET STARTED" : "WELCOME BACK"}
          </p>
          <h2>{mode === "register" ? "Doctor registration" : "Doctor sign in"}</h2>
          <p className="doctor-access-description">
            {mode === "register"
              ? "Create your account, then complete your profile for review."
              : "Sign in to update your profile and review status."}
          </p>
          {error && (
            <p className="partner-form-message error" role="alert">
              {error}
            </p>
          )}
          {checkingSession ? (
            <p className="partner-loading" role="status">
              Checking your account…
            </p>
          ) : (
            <form className="partner-form" onSubmit={handleSubmit}>
              {mode === "register" && (
                <label>
                  Full name
                  <input
                    autoComplete="name"
                    maxLength={120}
                    minLength={2}
                    onChange={(event) => setFullName(event.target.value)}
                    required
                    value={fullName}
                  />
                </label>
              )}
              <label>
                Email address
                <input
                  autoComplete="email"
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  type="email"
                  value={email}
                />
              </label>
              <label>
                Password
                <input
                  autoComplete={
                    mode === "register" ? "new-password" : "current-password"
                  }
                  minLength={mode === "register" ? 12 : undefined}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type="password"
                  value={password}
                />
                {mode === "register" && (
                  <small>Use at least 12 characters.</small>
                )}
              </label>
              <button
                className="button button-primary partner-submit"
                disabled={busy}
                type="submit"
              >
                {busy
                  ? mode === "register"
                    ? "Creating account…"
                    : "Signing in…"
                  : mode === "register"
                    ? "Create doctor account"
                    : "Sign in"}
              </button>
            </form>
          )}
          <p className="doctor-access-toggle">
            {mode === "register"
              ? "Already have a doctor account?"
              : "New to DocNet?"}{" "}
            <button
              onClick={() => {
                setMode(mode === "register" ? "login" : "register");
                setError("");
              }}
              type="button"
            >
              {mode === "register" ? "Sign in" : "Create an account"}
            </button>
          </p>
        </section>
      </section>
    </main>
  );
}
