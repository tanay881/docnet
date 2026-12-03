export type DoctorAccount = {
  id: string;
  doctorId: string | null;
  fullName: string;
  email: string;
  status: "pending" | "approved" | "rejected";
};

export type DoctorProfile = {
  id: string;
  name: string;
  qualification: string | null;
  experienceYears: number | null;
  imageUrl: string | null;
  isPublished: boolean;
  reviewStatus: "pending" | "approved" | "rejected";
  specialty: string;
};

export type DoctorProfileInput = {
  name: string;
  specialty: string;
  qualification: string | null;
  experienceYears: number | null;
  imageUrl: string | null;
};

export class DoctorRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function requestDoctor<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? (options.body ? "POST" : "GET"),
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (response.status === 204) return undefined as T;
  const result = (await response.json()) as { error?: string };
  if (!response.ok) {
    throw new DoctorRequestError(
      result.error ?? `Doctor request failed (${response.status}).`,
      response.status,
    );
  }
  return result as T;
}

export function registerDoctor(input: {
  fullName: string;
  email: string;
  password: string;
}) {
  return requestDoctor<{ account: DoctorAccount; message: string }>(
    "/api/doctor/auth/register",
    { body: input },
  );
}

export function signInDoctor(input: { email: string; password: string }) {
  return requestDoctor<{ account: DoctorAccount }>(
    "/api/doctor/auth/login",
    { body: input },
  );
}

export function loadDoctorSession() {
  return requestDoctor<{ account: DoctorAccount }>("/api/doctor/auth/me");
}

export function signOutDoctor() {
  return requestDoctor<void>("/api/doctor/auth/logout", {
    method: "POST",
    body: {},
  });
}

export function loadDoctorProfile() {
  return requestDoctor<{ profile: DoctorProfile | null }>("/api/doctor/profile");
}

export function saveDoctorProfile(input: DoctorProfileInput) {
  return requestDoctor<{ doctorId: string; status: string }>(
    "/api/doctor/profile",
    { method: "PUT", body: input },
  );
}

export async function uploadDoctorImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append("image", file);
  const response = await fetch("/api/doctor/images", {
    method: "POST",
    credentials: "include",
    headers: { Accept: "application/json" },
    body: formData,
  });
  const result = (await response.json()) as {
    imageUrl?: string;
    error?: string;
  };
  if (!response.ok || !result.imageUrl) {
    throw new DoctorRequestError(
      result.error ?? `Image upload failed (${response.status}).`,
      response.status,
    );
  }
  return result.imageUrl;
}
