"use client";

import { useEffect, useState } from "react";
import { AuthDialog } from "@/components/auth-dialog";
import {
  AppointmentRequestError,
  loadAppointmentAvailability,
  requestAppointment,
  type AppointmentAvailability,
  type AppointmentSlot,
} from "@/services/appointments";
import { loadPatientSession, type PatientAccount } from "@/services/auth";
import type { DoctorCentre, DirectoryDoctor } from "@/services/directory";

type Props = {
  doctor: DirectoryDoctor;
  centre: DoctorCentre;
};

type AvailabilityState = {
  key: string;
  availability?: AppointmentAvailability;
  error?: string;
};

function dateKeyInIndia(offsetDays = 0): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = new Map(parts.map(({ type, value }) => [type, value]));
  const date = new Date(
    `${values.get("year")}-${values.get("month")}-${values.get("day")}T12:00:00.000Z`,
  );
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function formatPrice(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

function formatSlot(slot: AppointmentSlot): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(slot.startsAt));
}

export function DoctorBooking({ doctor, centre }: Props) {
  const [patient, setPatient] = useState<PatientAccount | null>(null);
  const [sessionError, setSessionError] = useState("");
  const [date, setDate] = useState("");
  const [availabilityState, setAvailabilityState] =
    useState<AvailabilityState | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const availabilityKey = `${date}:${refreshKey}`;
  const currentAvailability =
    availabilityState?.key === availabilityKey
      ? availabilityState.availability ?? null
      : null;
  const availabilityError =
    availabilityState?.key === availabilityKey
      ? availabilityState.error ?? ""
      : "";
  const availabilityLoading = Boolean(date) && !currentAvailability && !availabilityError;

  useEffect(() => {
    let active = true;
    loadPatientSession()
      .then((account) => {
        if (active) setPatient(account);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setSessionError(
          cause instanceof Error
            ? cause.message
            : "Could not check your patient account.",
        );
      });
    queueMicrotask(() => {
      if (active) setDate(dateKeyInIndia());
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!date) return;
    const controller = new AbortController();
    const key = `${date}:${refreshKey}`;
    loadAppointmentAvailability({
      doctorId: doctor.id,
      centreId: centre.id,
      date,
    }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setAvailabilityState({ key, availability: result });
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setAvailabilityState({
          key,
          error:
            cause instanceof Error
              ? cause.message
              : "Could not load appointment times.",
        });
      })
      ;
    return () => controller.abort();
  }, [centre.id, date, doctor.id, refreshKey]);

  const submitBooking = async () => {
    if (!patient) {
      setAuthDialogOpen(true);
      return;
    }
    if (!selectedSlot) {
      setError("Choose an available appointment time.");
      return;
    }
    setBooking(true);
    setError("");
    setNotice("");
    try {
      const result = await requestAppointment({
        doctorId: doctor.id,
        centreId: centre.id,
        startsAt: selectedSlot,
      });
      setNotice(result.message);
      setSelectedSlot(null);
      setRefreshKey((key) => key + 1);
    } catch (cause) {
      setError(
        cause instanceof AppointmentRequestError && cause.status === 409
          ? cause.message
          : cause instanceof Error
            ? cause.message
            : "Could not request this appointment.",
      );
      setRefreshKey((key) => key + 1);
    } finally {
      setBooking(false);
    }
  };

  const visibleError = error || availabilityError;

  return (
    <div className="doctor-booking-panel">
      <div className="doctor-booking-heading">
        <div>
          <strong>Request an appointment</strong>
          <span>
            {currentAvailability
              ? `${formatPrice(currentAvailability.consultationFeePaise)} · ${currentAvailability.slotDurationMinutes} minutes`
              : "The centre must confirm your request"}
          </span>
        </div>
        {currentAvailability?.consultationMode && (
          <span className="doctor-booking-mode">
            {currentAvailability.consultationMode === "in_clinic"
              ? "At centre"
              : "Online"}
          </span>
        )}
      </div>

      <label className="doctor-booking-date">
        Choose a date
        <input
          max={dateKeyInIndia(60)}
          min={dateKeyInIndia()}
          onChange={(event) => {
            setDate(event.target.value);
            setSelectedSlot(null);
            setError("");
            setNotice("");
          }}
          type="date"
          value={date}
        />
      </label>

      {availabilityLoading && (
        <p className="doctor-booking-status" role="status">
          Checking available times…
        </p>
      )}
      {visibleError && (
        <p className="doctor-booking-error" role="alert">
          {visibleError}
        </p>
      )}
      {currentAvailability && !availabilityLoading && (
        currentAvailability.slots.length > 0 ? (
          <div className="doctor-booking-slots" aria-label="Available times">
            {currentAvailability.slots.map((slot) => (
              <button
                aria-pressed={selectedSlot === slot.startsAt}
                className={
                  selectedSlot === slot.startsAt ? "selected" : undefined
                }
                key={slot.startsAt}
                onClick={() => {
                  setSelectedSlot(slot.startsAt);
                  setError("");
                  setNotice("");
                }}
                type="button"
              >
                {formatSlot(slot)}
              </button>
            ))}
          </div>
        ) : (
          <p className="doctor-booking-status">
            No appointment times are available on this date. Try another date.
          </p>
        )
      )}

      {notice && (
        <p className="doctor-booking-notice" role="status">
          {notice} You can check its status in your patient profile.
        </p>
      )}
      {sessionError && (
        <p className="doctor-booking-error" role="alert">
          {sessionError}
        </p>
      )}
      <button
        className="button doctor-booking-submit"
        disabled={
          booking ||
          availabilityLoading ||
          !date ||
          !selectedSlot ||
          Boolean(sessionError)
        }
        onClick={() => void submitBooking()}
        type="button"
      >
        {booking
          ? "Sending request…"
          : patient
            ? "Request this time"
            : "Sign in to request"}
      </button>
      <p className="doctor-booking-footnote">
        This is a request, not a confirmed appointment. No payment is collected
        through DocNet.
      </p>

      {authDialogOpen && (
        <AuthDialog
          initialMode="login"
          onAuthenticated={setPatient}
          onClose={() => setAuthDialogOpen(false)}
        />
      )}
    </div>
  );
}
