export type AdminAccount = {
  id: string;
  fullName: string;
  email: string;
};

export type PartnerAccessReview = {
  id: string;
  fullName: string;
  email: string;
  createdAt: string;
  centreId: string;
  centreName: string;
  location: string;
  city: string;
};

export type CentreReview = {
  id: string;
  name: string;
  address: string;
  phoneNumbers: string[];
  imageUrl: string | null;
  createdAt: string;
  location: string;
  city: string;
  state: string;
};

export type DoctorReview = {
  id: string;
  name: string;
  qualification: string | null;
  experienceYears: number | null;
  imageUrl: string | null;
  createdAt: string;
  partnerName: string | null;
  doctorAccountName: string | null;
  doctorAccountEmail: string | null;
  specialties: string[];
  centres: Array<{
    name: string;
    location: string;
    city: string;
    consultationFeePaise: number | null;
    timings: string | null;
  }>;
};

export type ServiceReview = {
  id: string;
  name: string;
  description: string | null;
  pricePaise: number | null;
  imageUrl: string | null;
  createdAt: string;
  centreName: string;
  location: string;
  city: string;
};

export type AdminReviewQueues = {
  partners: PartnerAccessReview[];
  centres: CentreReview[];
  doctors: DoctorReview[];
  services: ServiceReview[];
};

export type AdminDoctorDirectoryEntry = {
  id: string;
  name: string;
  qualification: string | null;
  experienceYears: number | null;
  imageUrl: string | null;
  reviewStatus: string;
  isPublished: boolean;
  isVerified: boolean;
  isDemo: boolean;
  createdAt: string;
  accountName: string | null;
  accountEmail: string | null;
  accountStatus: string | null;
  specialties: string[];
  activeCentreCount: number;
  totalCentreCount: number;
  bookingCount: null;
  centres: Array<{
    id: string;
    name: string;
    location: string;
    city: string;
    reviewStatus: string;
    isCentreActive: boolean;
    associationStatus: string;
    isActive: boolean;
    consultationFeePaise: number | null;
    timings: string | null;
    availableDays: string[];
    startTime: string | null;
    endTime: string | null;
    slotDurationMinutes: number | null;
    consultationMode: string | null;
  }>;
};

export type AdminCentreDirectoryEntry = {
  id: string;
  name: string;
  address: string;
  phoneNumbers: string[];
  imageUrl: string | null;
  reviewStatus: string;
  isActive: boolean;
  isDemo: boolean;
  createdAt: string;
  location: string;
  city: string;
  state: string;
  activeDoctorCount: number;
  totalDoctorCount: number;
  activeServiceCount: number;
  totalServiceCount: number;
  bookingCount: null;
  partners: Array<{
    fullName: string;
    email: string;
    status: string;
  }>;
  doctors: Array<{
    id: string;
    name: string;
    qualification: string | null;
    specialties: string[];
    associationStatus: string;
    isActive: boolean;
    consultationFeePaise: number | null;
    timings: string | null;
    availableDays: string[];
    startTime: string | null;
    endTime: string | null;
    slotDurationMinutes: number | null;
    consultationMode: string | null;
  }>;
  services: Array<{
    id: string;
    name: string;
    pricePaise: number | null;
    reviewStatus: string;
    isActive: boolean;
  }>;
};

export type AdminDirectoryServiceEntry = {
  id: string;
  centreId: string;
  name: string;
  description: string | null;
  pricePaise: number | null;
  imageUrl: string | null;
  reviewStatus: string;
  isActive: boolean;
  createdAt: string;
  centreName: string;
  location: string;
  city: string;
};

export type AdminDirectory = {
  doctors: AdminDoctorDirectoryEntry[];
  centres: AdminCentreDirectoryEntry[];
  services: AdminDirectoryServiceEntry[];
};

export type ReviewQueueName = keyof AdminReviewQueues;

export class AdminRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function requestAdmin<T>(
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
    throw new AdminRequestError(
      result.error ?? `Admin request failed (${response.status}).`,
      response.status,
    );
  }
  return result as T;
}

export function signInAdmin(input: { email: string; password: string }) {
  return requestAdmin<{ account: AdminAccount }>("/api/admin/auth/login", {
    body: input,
  });
}

export function loadAdminSession() {
  return requestAdmin<{ account: AdminAccount }>("/api/admin/auth/me");
}

export function signOutAdmin() {
  return requestAdmin<void>("/api/admin/auth/logout", {
    method: "POST",
    body: {},
  });
}

export function loadAdminReviews() {
  return requestAdmin<AdminReviewQueues>("/api/admin/reviews");
}

export function loadAdminDirectory() {
  return requestAdmin<AdminDirectory>("/api/admin/directory");
}

export function decideAdminReview(
  queue: ReviewQueueName,
  id: string,
  decision: "approved" | "rejected",
) {
  const collection = queue === "partners" ? "partners" : queue;
  return requestAdmin<{ status: string }>(
    `/api/admin/reviews/${collection}/${encodeURIComponent(id)}`,
    { method: "POST", body: { decision } },
  );
}
