"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  requestPhoneCode,
  signInWithEmail,
  signUpWithEmail,
  verifyPhoneCode,
  type PatientAccount,
} from "@/services/auth";

type AuthMethod = "email" | "phone";
type AuthMode = "login" | "signup";
type PhoneStep = "number" | "code";

type AuthDialogProps = {
  initialMode: AuthMode;
  onClose: () => void;
  onAuthenticated: (patient: PatientAccount) => void;
};

export function AuthDialog({
  initialMode,
  onClose,
  onAuthenticated,
}: AuthDialogProps) {
  const [method, setMethod] = useState<AuthMethod>("email");
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [phoneStep, setPhoneStep] = useState<PhoneStep>("number");
  const [needsName, setNeedsName] = useState(false);
  const [developmentCode, setDevelopmentCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const changeMethod = (nextMethod: AuthMethod) => {
    setMethod(nextMethod);
    setPhoneStep("number");
    setNeedsName(false);
    setDevelopmentCode("");
    setCode("");
    setMessage("");
  };

  const changeMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setMessage("");
    setPassword("");
  };

  const submitEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const patient =
        mode === "signup"
          ? await signUpWithEmail({ fullName, email, password })
          : await signInWithEmail({ email, password });
      onAuthenticated(patient);
      onClose();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not sign in right now.",
      );
    } finally {
      setBusy(false);
    }
  };

  const submitPhone = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await requestPhoneCode(phone);
      setDevelopmentCode(result.developmentCode ?? "");
      setPhoneStep("code");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not request a verification code.",
      );
    } finally {
      setBusy(false);
    }
  };

  const verifyPhone = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await verifyPhoneCode({
        phone,
        code,
        ...(needsName ? { fullName } : {}),
      });
      if (result.requiresName) {
        setNeedsName(true);
        setMode("signup");
        setMessage("Add your name to finish creating your patient account.");
        return;
      }
      if (!result.patient) {
        throw new Error("Verification returned no patient account.");
      }
      onAuthenticated(result.patient);
      onClose();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not verify this phone number.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop auth-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="booking-modal auth-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
      >
        <button
          className="modal-close"
          onClick={onClose}
          aria-label="Close account dialog"
          type="button"
        >
          ×
        </button>
        <p className="section-kicker">YOUR DOCNET ACCOUNT</p>
        <h2 id="auth-title">
          {method === "phone"
            ? "Continue with your phone"
            : mode === "signup"
              ? "Create your patient account"
              : "Welcome back"}
        </h2>
        <p className="modal-intro">
          {method === "phone"
            ? "Use an Indian mobile number to sign in or create a patient account."
            : "Sign in to manage your DocNet patient account."}
        </p>

        <div className="auth-method-tabs" role="tablist" aria-label="Sign-in method">
          <button
            className={method === "email" ? "selected" : ""}
            onClick={() => changeMethod("email")}
            role="tab"
            aria-selected={method === "email"}
            type="button"
          >
            Email &amp; password
          </button>
          <button
            className={method === "phone" ? "selected" : ""}
            onClick={() => changeMethod("phone")}
            role="tab"
            aria-selected={method === "phone"}
            type="button"
          >
            Phone OTP
          </button>
        </div>

        {method === "email" ? (
          <>
            <div className="auth-mode-switch">
              <span>
                {mode === "signup"
                  ? "Already have an account?"
                  : "New to DocNet?"}
              </span>
              <button
                onClick={() =>
                  changeMode(mode === "signup" ? "login" : "signup")
                }
                type="button"
              >
                {mode === "signup" ? "Log in" : "Create account"}
              </button>
            </div>
            <form className="auth-form" onSubmit={submitEmail}>
              {mode === "signup" && (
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
                    mode === "signup" ? "new-password" : "current-password"
                  }
                  maxLength={128}
                  minLength={mode === "signup" ? 12 : 1}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type="password"
                  value={password}
                />
                {mode === "signup" && (
                  <small>Use at least 12 characters.</small>
                )}
              </label>
              {message && (
                <p className="auth-message" role="alert">
                  {message}
                </p>
              )}
              <button className="button modal-submit" disabled={busy}>
                {busy
                  ? "Please wait…"
                  : mode === "signup"
                    ? "Create patient account"
                    : "Log in"}
              </button>
            </form>
          </>
        ) : phoneStep === "number" ? (
          <form className="auth-form phone-form" onSubmit={submitPhone}>
            <label>
              Indian mobile number
              <span className="phone-field">
                <span>+91</span>
                <input
                  autoComplete="tel-national"
                  inputMode="numeric"
                  maxLength={10}
                  minLength={10}
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, "");
                    setPhone(
                      digits.startsWith("91") && digits.length === 12
                        ? digits.slice(2)
                        : digits.slice(0, 10),
                    );
                  }}
                  placeholder="10-digit mobile number"
                  required
                  type="tel"
                  value={phone}
                />
              </span>
            </label>
            <p className="auth-helper">
              Log in or create an account with a one-time verification code.
            </p>
            {message && (
              <p className="auth-message" role="alert">
                {message}
              </p>
            )}
            <button className="button modal-submit" disabled={busy}>
              {busy ? "Please wait…" : "Send verification code"}
            </button>
          </form>
        ) : (
          <form className="auth-form phone-form" onSubmit={verifyPhone}>
            <p className="auth-helper">
              Enter the six-digit code for +91 {phone}.
            </p>
            {developmentCode && (
              <p className="dev-otp-notice">
                Local development only — no SMS was sent. Test code:{" "}
                <strong>{developmentCode}</strong>
              </p>
            )}
            {needsName && (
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
              Verification code
              <input
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength={6}
                minLength={6}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, ""))
                }
                required
                value={code}
              />
            </label>
            {message && (
              <p className="auth-message" role="alert">
                {message}
              </p>
            )}
            <button className="button modal-submit" disabled={busy}>
              {busy ? "Please wait…" : "Verify and continue"}
            </button>
            <button
              className="auth-back-button"
              onClick={() => {
                setPhoneStep("number");
                setDevelopmentCode("");
                setCode("");
                setMessage("");
              }}
              type="button"
            >
              Use a different number
            </button>
          </form>
        )}
        <p className="auth-disclaimer">
          Patient accounts only. Provider access is managed separately.
        </p>
      </section>
    </div>
  );
}
