export type PartnerAccount = {
  id: string;
  centreId: string;
  fullName: string;
  email: string;
  status: "pending" | "approved" | "rejected";
  centreName: string;
};

export type PartnerCentre = {
  id: string;
  name: string;
  address: string;
  phoneNumbers: string[];
  imageUrl: string | null;
  isActive: boolean;
  locationId: string;
  locationName: string;
  city: string;
  state: string;
};

export type PartnerDoctor = {
  id: string;
  name: string;
  qualification: string | null;
  experienceYears: number | null;
  imageUrl: string | null;
  isPublished: boolean;
  isOwned: boolean;
  consultationFeePaise: number | null;
  timings: string | null;
  centreActive: boolean;
  specialties: Array<{ id: string; name: string }>;
};

export type PartnerService = {
  id: string;
  centreId: string;
  name: string;
  description: string | null;
  pricePaise: number | null;
  imageUrl: string | null;
  isActive: boolean;
};

export type PartnerDashboard = {
  account: Pick<PartnerAccount, "id" | "fullName" | "email">;
  centre: PartnerCentre | null;
  doctors: PartnerDoctor[];
  services: PartnerService[];
};

export type PartnerDoctorInput = {
  name: string;
  specialty: string;
  qualification: string | null;
  experienceYears: number | null;
  imageUrl: string | null;
  consultationFeePaise: number | null;
  timings: string | null;
};

export type PartnerServiceInput = {
  name: string;
  description: string | null;
  pricePaise: number | null;
  imageUrl: string | null;
};

export class PartnerRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function requestPartner<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {},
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
  const result = (await response.json()) as {
    error?: string;
    account?: PartnerAccount;
    dashboard?: PartnerDashboard;
  };
  if (!response.ok) {
    throw new PartnerRequestError(
      result.error ?? `Partner request failed (${response.status}).`,
      response.status,
    );
  }
  return result as T;
}

export function requestPartnerAccess(input: {
  centreId?: string;
  newCentre?: {
    name: string;
    address: string;
    locationId: string;
    phoneNumbers: string[];
  };
  fullName: string;
  email: string;
  password: string;
}) {
  return requestPartner<{ account: PartnerAccount; message: string }>(
    "/api/partner/auth/request-access",
    { body: input },
  );
}

export function signInPartner(input: { email: string; password: string }) {
  return requestPartner<{ account: PartnerAccount }>(
    "/api/partner/auth/login",
    { body: input },
  );
}

export function loadPartnerSession() {
  return requestPartner<{ account: PartnerAccount }>("/api/partner/auth/me");
}

export function signOutPartner() {
  return requestPartner<void>("/api/partner/auth/logout", {
    method: "POST",
    body: {},
  });
}

export function loadPartnerDashboard() {
  return requestPartner<PartnerDashboard>("/api/partner/dashboard");
}

export function updatePartnerCentre(input: {
  name: string;
  address: string;
  phoneNumbers: string[];
  imageUrl: string | null;
}) {
  return requestPartner<{ status: string }>("/api/partner/centre", {
    method: "PUT",
    body: input,
  });
}

export function createPartnerDoctor(input: PartnerDoctorInput) {
  return requestPartner<{ doctorId: string; status: string }>(
    "/api/partner/doctors",
    { body: input },
  );
}

export function updatePartnerDoctor(id: string, input: PartnerDoctorInput) {
  return requestPartner<{ status: string }>(
    `/api/partner/doctors/${encodeURIComponent(id)}`,
    { method: "PUT", body: input },
  );
}

export function removePartnerDoctor(id: string) {
  return requestPartner<void>(
    `/api/partner/doctors/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export function createPartnerService(input: PartnerServiceInput) {
  return requestPartner<{ serviceId: string; status: string }>(
    "/api/partner/services",
    { body: input },
  );
}

export function updatePartnerService(id: string, input: PartnerServiceInput) {
  return requestPartner<{ status: string }>(
    `/api/partner/services/${encodeURIComponent(id)}`,
    { method: "PUT", body: input },
  );
}

export function removePartnerService(id: string) {
  return requestPartner<void>(
    `/api/partner/services/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export async function uploadPartnerImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append("image", file);
  const response = await fetch("/api/partner/images", {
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
    throw new PartnerRequestError(
      result.error ?? `Image upload failed (${response.status}).`,
      response.status,
    );
  }
  return result.imageUrl;
}
