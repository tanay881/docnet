export type DirectoryLocation = {
  id: string;
  name: string;
  slug: string;
  city: string;
  district: string;
  state: string;
};

export const centreOpeningDays = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type CentreOpeningHours = Record<
  (typeof centreOpeningDays)[number],
  | { status: "unknown" }
  | { status: "closed" }
  | { status: "open"; opensAt: string; closesAt: string }
>;

export type DoctorCentre = {
  id: string;
  name: string;
  address: string;
  location: DirectoryLocation;
  consultationFeePaise: number | null;
  timings: string | null;
  availableDays: string[];
  startTime: string | null;
  endTime: string | null;
  slotDurationMinutes: number | null;
  consultationMode: string | null;
};

export type DirectoryCentre = {
  id: string;
  name: string;
  address: string;
  openingHours: CentreOpeningHours;
  phoneNumbers: string[];
  imageUrl: string | null;
  sourceNote: string | null;
  isDemo: boolean;
  doctorCount: number;
  location: DirectoryLocation;
};

export type DirectoryDoctor = {
  id: string;
  name: string;
  qualification: string | null;
  experienceYears: number | null;
  imageUrl: string | null;
  isVerified: boolean;
  isDemo: boolean;
  specialties: Array<{ id: string; name: string; slug: string }>;
  centres: DoctorCentre[];
};

export type DirectoryCentreDetail = DirectoryCentre & {
  doctors: DirectoryDoctor[];
  services: Array<{
    id: string;
    name: string;
    description: string | null;
    pricePaise: number | null;
    imageUrl: string | null;
  }>;
};

export type DirectoryCentreResponse = {
  data: DirectoryCentre[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
  };
};

export type DirectorySpecialty = {
  id: string;
  name: string;
  slug: string;
};

export type DirectoryResponse = {
  data: DirectoryDoctor[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
  };
};

export class DirectoryRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function requestJson<T>(
  path: string,
  signal: AbortSignal,
): Promise<T> {
  const response = await fetch(path, {
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new DirectoryRequestError(
      `Directory service returned HTTP ${response.status}.`,
      response.status,
    );
  }

  return (await response.json()) as T;
}

export function fetchDoctor(doctorId: string, signal: AbortSignal) {
  return requestJson<DirectoryDoctor>(
    `/api/doctors/${encodeURIComponent(doctorId)}`,
    signal,
  );
}

export function fetchDiagnosticCentres(
  filters: { offset: number; limit: number },
  signal: AbortSignal,
) {
  const params = new URLSearchParams({
    limit: String(filters.limit),
    offset: String(filters.offset),
  });
  return requestJson<DirectoryCentreResponse>(
    `/api/diagnostic-centres?${params.toString()}`,
    signal,
  );
}

export function fetchDiagnosticCentre(
  centreId: string,
  signal: AbortSignal,
) {
  return requestJson<DirectoryCentreDetail>(
    `/api/diagnostic-centres/${encodeURIComponent(centreId)}`,
    signal,
  );
}

export function fetchDoctors(
  filters: {
    query: string;
    specialty: string;
    location: string;
    offset: number;
    limit: number;
    random?: boolean;
  },
  signal: AbortSignal,
) {
  const params = new URLSearchParams({
    limit: String(filters.limit),
    offset: String(filters.offset),
  });
  if (filters.query) params.set("q", filters.query);
  if (filters.specialty) params.set("specialty", filters.specialty);
  if (filters.location) params.set("location", filters.location);
  if (filters.random) params.set("random", "true");

  return requestJson<DirectoryResponse>(
    `/api/doctors?${params.toString()}`,
    signal,
  );
}

export function fetchSpecialties(signal: AbortSignal) {
  return requestJson<DirectorySpecialty[]>("/api/specialties", signal);
}

export function fetchLocations(signal: AbortSignal) {
  return requestJson<DirectoryLocation[]>("/api/locations", signal);
}

export function fetchPartnerLocations(signal: AbortSignal) {
  return requestJson<DirectoryLocation[]>("/api/partner/locations", signal);
}
