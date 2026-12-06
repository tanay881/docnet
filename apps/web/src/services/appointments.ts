export type AppointmentSlot = {
  time: string;
  startsAt: string;
  endsAt: string;
};

export type AppointmentAvailability = {
  date: string;
  slots: AppointmentSlot[];
  consultationFeePaise: number;
  slotDurationMinutes: number;
  consultationMode: "in_clinic" | "online";
};

export type PatientAppointment = {
  id: string;
  startsAt: string;
  endsAt: string;
  consultationFeePaise: number;
  slotDurationMinutes: number;
  consultationMode: "in_clinic" | "online";
  status: "pending" | "confirmed" | "rejected" | "cancelled";
  createdAt: string;
  doctorId: string;
  doctorName: string;
  centreId: string;
  centreName: string;
  centreAddress: string;
  canCancel: boolean;
};

export type PartnerBooking = {
  id: string;
  startsAt: string;
  endsAt: string;
  consultationFeePaise: number;
  slotDurationMinutes: number;
  consultationMode: "in_clinic" | "online";
  status: "pending" | "confirmed" | "cancelled";
  createdAt: string;
  doctorId: string;
  doctorName: string;
  patientName: string;
  patientEmail: string | null;
  patientPhone: string | null;
};

export class AppointmentRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function requestAppointmentJson<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? (options.body ? "POST" : "GET"),
    signal: options.signal,
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  let result: { error?: string };
  try {
    result = (await response.json()) as { error?: string };
  } catch {
    throw new Error("The appointment service returned an unreadable response.");
  }
  if (!response.ok) {
    throw new AppointmentRequestError(
      result.error ?? `Appointment request failed (${response.status}).`,
      response.status,
    );
  }
  return result as T;
}

export function loadAppointmentAvailability(input: {
  doctorId: string;
  centreId: string;
  date: string;
}, signal?: AbortSignal) {
  const params = new URLSearchParams(input);
  return requestAppointmentJson<AppointmentAvailability>(
    `/api/appointments/availability?${params.toString()}`,
    { signal },
  );
}

export function requestAppointment(input: {
  doctorId: string;
  centreId: string;
  startsAt: string;
}) {
  return requestAppointmentJson<{
    appointment: { id: string; startsAt: string; status: "pending" };
    message: string;
  }>("/api/appointments", { body: input });
}

export function loadPatientAppointments() {
  return requestAppointmentJson<{
    appointments: PatientAppointment[];
    now: string;
  }>(
    "/api/appointments",
  );
}

export function cancelPatientAppointment(appointmentId: string) {
  return requestAppointmentJson<{ status: "cancelled" }>(
    `/api/appointments/${encodeURIComponent(appointmentId)}/cancel`,
    { method: "POST", body: {} },
  );
}

export function loadPartnerBookings() {
  return requestAppointmentJson<{ bookings: PartnerBooking[] }>(
    "/api/partner/bookings",
  );
}

export function decidePartnerBooking(
  appointmentId: string,
  decision: "confirm" | "reject",
) {
  return requestAppointmentJson<{ status: "confirmed" | "rejected" }>(
    `/api/partner/bookings/${encodeURIComponent(appointmentId)}`,
    { method: "PATCH", body: { decision } },
  );
}
