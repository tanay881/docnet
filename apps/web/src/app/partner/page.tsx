"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  PartnerRequestError,
  requestPartnerAccess,
  signInPartner,
  type PartnerAccount,
} from "@/services/partner";
import {
  fetchDiagnosticCentres,
  fetchPartnerLocations,
  type DirectoryCentre,
  type DirectoryLocation,
} from "@/services/directory";

type AccessMode = "request" | "login";
type CentreRequestMode = "existing" | "new";

export default function PartnerAccessPage() {
  const router = useRouter();
  const [mode, setMode] = useState<AccessMode>("request");
  const [centres, setCentres] = useState<DirectoryCentre[]>([]);
  const [locations, setLocations] = useState<DirectoryLocation[]>([]);
  const [centresLoading, setCentresLoading] = useState(true);
  const [centreRequestMode, setCentreRequestMode] =
    useState<CentreRequestMode>("existing");
  const [fullName, setFullName] = useState("");
  const [centreId, setCentreId] = useState("");
  const [newCentreName, setNewCentreName] = useState("");
  const [newCentreAddress, setNewCentreAddress] = useState("");
  const [newCentreLocationId, setNewCentreLocationId] = useState("");
  const [newCentrePhone, setNewCentrePhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [requestedAccount, setRequestedAccount] =
    useState<PartnerAccount | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetchDiagnosticCentres({ offset: 0, limit: 50 }, controller.signal),
      fetchPartnerLocations(controller.signal),
    ])
      .then(([centreResponse, locationResponse]) => {
        setCentres(centreResponse.data);
        setLocations(locationResponse);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load diagnostic centres.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setCentresLoading(false);
      });
    return () => controller.abort();
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "request") {
        const centreDetails =
          centreRequestMode === "new"
            ? {
                newCentre: {
                  name: newCentreName.trim(),
                  address: newCentreAddress.trim(),
                  locationId: newCentreLocationId,
                  phoneNumbers: newCentrePhone
                    .split(",")
                    .map((phone) => phone.trim())
                    .filter(Boolean),
                },
              }
            : { centreId };
        const result = await requestPartnerAccess({
          ...centreDetails,
          fullName,
          email,
          password,
        });
        setRequestedAccount(result.account);
        setMessage(result.message);
      } else {
        await signInPartner({ email, password });
        router.push("/partner/dashboard");
      }
    } catch (cause) {
      setError(
        cause instanceof PartnerRequestError
          ? cause.message
          : cause instanceof Error
            ? cause.message
            : "Could not continue right now.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="partner-page">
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
      <section className="partner-access-layout">
        <div className="partner-access-intro">
          <p className="section-kicker">DOCNET CENTRE PARTNERS</p>
          <h1>Manage your centre in one place.</h1>
          <p>
            Maintain your centre profile and diagnostic services, and build
            approved doctor associations for centre-based appointments.
          </p>
          <ul>
            <li>Update centre contact details and photos</li>
            <li>Find doctors and propose consultation fees and schedules</li>
            <li>List tests and other diagnostic services</li>
          </ul>
        </div>
        <section className="partner-access-card">
          {requestedAccount ? (
            <div className="partner-review-state" role="status">
              <span className="partner-review-icon" aria-hidden="true">
                ✓
              </span>
              <p className="section-kicker">REQUEST RECEIVED</p>
              <h2>We’ll review your request.</h2>
              <p>
                {requestedAccount.centreName} and partner access for{" "}
                {requestedAccount.email} are pending DocNet review. You can
                manage the centre after both submissions are approved.
              </p>
              <button
                className="button button-small"
                onClick={() => {
                  setRequestedAccount(null);
                  setMode("login");
                  setMessage("");
                }}
                type="button"
              >
                Go to partner sign in
              </button>
            </div>
          ) : (
            <>
              <p className="section-kicker">PARTNER PORTAL</p>
              <h2>{mode === "request" ? "Request centre access" : "Welcome back"}</h2>
              <div className="partner-mode-switch" role="tablist">
                <button
                  aria-selected={mode === "request"}
                  className={mode === "request" ? "selected" : ""}
                  onClick={() => {
                    setMode("request");
                    setError("");
                    setMessage("");
                  }}
                  role="tab"
                  type="button"
                >
                  Request access
                </button>
                <button
                  aria-selected={mode === "login"}
                  className={mode === "login" ? "selected" : ""}
                  onClick={() => {
                    setMode("login");
                    setError("");
                    setMessage("");
                  }}
                  role="tab"
                  type="button"
                >
                  Sign in
                </button>
              </div>
              <p className="partner-access-description">
                {mode === "request"
                  ? "Request access to an existing centre or submit a new centre for DocNet review."
                  : "Sign in with the email and password used for your centre access request."}
              </p>
              <form className="partner-form" onSubmit={handleSubmit}>
                {mode === "request" && (
                  <>
                    <label>
                      Your full name
                      <input
                        autoComplete="name"
                        maxLength={120}
                        minLength={2}
                        onChange={(event) => setFullName(event.target.value)}
                        required
                        value={fullName}
                      />
                    </label>
                    <label>
                      Centre request
                      <select
                        onChange={(event) => {
                          setCentreRequestMode(
                            event.target.value === "new" ? "new" : "existing",
                          );
                          setError("");
                        }}
                        value={centreRequestMode}
                      >
                        <option value="existing">
                          Request access to an existing centre
                        </option>
                        <option value="new">Register a new centre</option>
                      </select>
                    </label>
                    {centreRequestMode === "existing" ? (
                      <label>
                        Diagnostic centre
                        <select
                          onChange={(event) => setCentreId(event.target.value)}
                          required
                          value={centreId}
                        >
                          <option value="">
                            {centresLoading
                              ? "Loading centres…"
                              : "Select your centre"}
                          </option>
                          {centres.map((centre) => (
                            <option key={centre.id} value={centre.id}>
                              {centre.name} — {centre.location.name},{" "}
                              {centre.location.city}
                            </option>
                          ))}
                        </select>
                        {!centresLoading && centres.length === 0 && (
                          <small>
                            No listed centres are available. Choose “Register a
                            new centre” above.
                          </small>
                        )}
                      </label>
                    ) : (
                      <>
                        <label>
                          Diagnostic centre name
                          <input
                            autoComplete="organization"
                            maxLength={180}
                            minLength={2}
                            onChange={(event) =>
                              setNewCentreName(event.target.value)
                            }
                            required
                            value={newCentreName}
                          />
                        </label>
                        <label>
                          Centre address
                          <textarea
                            autoComplete="street-address"
                            maxLength={300}
                            minLength={5}
                            onChange={(event) =>
                              setNewCentreAddress(event.target.value)
                            }
                            required
                            value={newCentreAddress}
                          />
                        </label>
                        <label>
                          DocNet service area
                          <select
                            onChange={(event) =>
                              setNewCentreLocationId(event.target.value)
                            }
                            required
                            value={newCentreLocationId}
                          >
                            <option value="">
                              {centresLoading
                                ? "Loading service areas…"
                                : "Select an area"}
                            </option>
                            {locations.map((location) => (
                              <option key={location.id} value={location.id}>
                                {location.name}, {location.city},{" "}
                                {location.state}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Contact phone numbers
                          <input
                            autoComplete="tel"
                            maxLength={110}
                            onChange={(event) =>
                              setNewCentrePhone(event.target.value)
                            }
                            placeholder="+91 98765 43210"
                            value={newCentrePhone}
                          />
                          <small>
                            Optional; separate up to 5 numbers with commas.
                          </small>
                        </label>
                      </>
                    )}
                  </>
                )}
                <label>
                  Email address
                  <input
                    autoComplete="email"
                    maxLength={254}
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
                      mode === "request" ? "new-password" : "current-password"
                    }
                    maxLength={128}
                    minLength={mode === "request" ? 12 : 1}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    type="password"
                    value={password}
                  />
                  {mode === "request" && (
                    <small>Use at least 12 characters.</small>
                  )}
                </label>
                {error && (
                  <p className="partner-form-message error" role="alert">
                    {error}
                  </p>
                )}
                {message && (
                  <p className="partner-form-message" role="status">
                    {message}
                  </p>
                )}
                <button
                  className="button partner-submit"
                  disabled={
                    busy ||
                    (mode === "request" &&
                      (centresLoading ||
                        (centreRequestMode === "new" && locations.length === 0)))
                  }
                  type="submit"
                >
                  {busy
                    ? "Please wait…"
                    : mode === "request"
                      ? centreRequestMode === "new"
                        ? "Submit centre for review"
                        : "Request access"
                      : "Sign in"}
                </button>
              </form>
              <p className="partner-access-footnote">
                Partner access is approved by DocNet. Patient accounts cannot
                sign in to this portal.
              </p>
            </>
          )}
        </section>
      </section>
    </main>
  );
}
