"use client";

import {
  useEffect,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";

export function ResponsiveNavigation({
  children,
  mobileActions,
}: {
  children: ReactNode;
  mobileActions?: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  const closeAfterNavigation = (event: MouseEvent<HTMLElement>) => {
    if (
      event.target instanceof Element &&
      event.target.closest("a, button")
    ) {
      setOpen(false);
    }
  };

  return (
    <div className={`responsive-navigation${open ? " is-open" : ""}`}>
      <button
        aria-controls="site-navigation"
        aria-expanded={open}
        aria-label={open ? "Close navigation menu" : "Open navigation menu"}
        className="navigation-toggle"
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span />
        <span />
        <span />
      </button>
      <nav
        aria-label="Main navigation"
        className="main-nav"
        id="site-navigation"
        onClick={closeAfterNavigation}
      >
        {children}
        {mobileActions && (
          <div className="mobile-navigation-actions">{mobileActions}</div>
        )}
      </nav>
    </div>
  );
}
