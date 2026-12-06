"use client";

import { useCallback, useEffect, useState } from "react";
import {
  decidePartnerBooking,
  loadPartnerBookings,
  type PartnerBooking,
} from "@/services/appointments";

function formatBookingDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

function formatBookingTime(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatBookingFee(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export default function PartnerBookings() {
  const [bookings, setBookings] = useState<PartnerBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { bookings: records } = await loadPartnerBookings();
      setBookings(records);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load appointment requests.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadPartnerBookings()
      .then(({ bookings: records }) => {
        if (active) setBookings(records);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load appointment requests.",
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

  const decide = async (
    booking: PartnerBooking,
    decision: "confirm" | "reject",
  ) => {
    setBusyId(booking.id);
    setError("");
    try {
      const result = await decidePartnerBooking(booking.id, decision);
      if (result.status === "rejected") {
        setBookings((current) =>
          current.filter((item) => item.id !== booking.id),
        );
      } else {
        setBookings((current) =>
          current.map((item) =>
            item.id === booking.id ? { ...item, status: "confirmed" } : item,
          ),
        );
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update this appointment.",
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="partner-panel partner-bookings-panel">
      <div className="partner-panel-heading">
        <div>
          <p className="section-kicker">PATIENT APPOINTMENTS</p>
          <h2>Booking requests</h2>
          <p>
            Review appointment requests sent to your centre. Patients see the
            result in their DocNet profile.
          </p>
        </div>
        <div className="partner-bookings-heading-actions">
          <span className="partner-bookings-count">
            {bookings.filter((booking) => booking.status === "pending").length}{" "}
            awaiting review
          </span>
          <button
            className="button button-small button-outline"
            disabled={loading}
            onClick={() => void refresh()}
            type="button"
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {error && (
        <p className="partner-form-message error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="partner-loading" role="status">
          Loading appointment requests…
        </p>
      ) : bookings.length === 0 ? (
        <div className="admin-empty-state">
          <strong>No appointment requests yet</strong>
          <span>New patient requests for your centre will appear here.</span>
        </div>
      ) : (
        <div className="partner-bookings-list">
          {bookings.map((booking) => (
            <article className="partner-booking-card" key={booking.id}>
              <div className="partner-booking-card-heading">
                <div>
                  <span
                    className={`partner-booking-status ${booking.status}`}
                  >
                    {booking.status === "pending"
                      ? "Needs your review"
                      : booking.status === "confirmed"
                        ? "Confirmed"
                        : "Cancelled by patient"}
                  </span>
                  <h3>{booking.doctorName}</h3>
                </div>
                <strong>
                  {formatBookingFee(booking.consultationFeePaise)}
                </strong>
              </div>
              <dl className="partner-booking-details">
                <div>
                  <dt>Patient</dt>
                  <dd>{booking.patientName}</dd>
                </div>
                <div>
                  <dt>Date and time</dt>
                  <dd>
                    {formatBookingDate(booking.startsAt)} ·{" "}
                    {formatBookingTime(booking.startsAt)}
                  </dd>
                </div>
                <div>
                  <dt>Consultation</dt>
                  <dd>
                    {booking.consultationMode === "in_clinic"
                      ? "At centre"
                      : "Online"}{" "}
                    · {booking.slotDurationMinutes} minutes
                  </dd>
                </div>
                {(booking.patientPhone || booking.patientEmail) && (
                  <div>
                    <dt>Patient contact</dt>
                    <dd className="partner-booking-contact">
                      {booking.patientPhone && (
                        <a href={`tel:${booking.patientPhone}`}>
                          {booking.patientPhone}
                        </a>
                      )}
                      {booking.patientEmail && (
                        <a href={`mailto:${booking.patientEmail}`}>
                          {booking.patientEmail}
                        </a>
                      )}
                    </dd>
                  </div>
                )}
              </dl>
              {booking.status === "pending" && (
                <div className="partner-booking-actions">
                  <button
                    className="button button-small"
                    disabled={busyId === booking.id}
                    onClick={() => void decide(booking, "confirm")}
                    type="button"
                  >
                    {busyId === booking.id ? "Updating…" : "Confirm"}
                  </button>
                  <button
                    className="button button-small button-outline"
                    disabled={busyId === booking.id}
                    onClick={() => void decide(booking, "reject")}
                    type="button"
                  >
                    Reject
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <p className="partner-bookings-note">
        DocNet does not send SMS or email notifications for booking updates yet.
        No payment is collected through DocNet.
      </p>
    </section>
  );
}
