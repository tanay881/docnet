"use client";

import { useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AuthDialog } from "@/components/auth-dialog";
import { LocationIndicator } from "@/components/location-indicator";

export default function SignupPage() {
  const router = useRouter();
  const authenticated = useRef(false);

  const handleClose = useCallback(() => {
    if (!authenticated.current) router.replace("/");
  }, [router]);

  const handleAuthenticated = useCallback(
    () => {
      authenticated.current = true;
      router.replace("/profile");
    },
    [router],
  );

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
          <Link className="sign-in" href="/">
            Back to home
          </Link>
        </div>
      </header>
      <section className="account-page-content">
        <p className="section-kicker">GET STARTED WITH DOCNET</p>
        <h1>Your healthcare, easier to manage.</h1>
        <p>
          Create a patient account to keep your DocNet details together.
        </p>
      </section>
      <AuthDialog
        initialMode="signup"
        onClose={handleClose}
        onAuthenticated={handleAuthenticated}
      />
    </main>
  );
}
