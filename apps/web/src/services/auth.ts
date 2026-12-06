export type PatientAccount = {
  id: string;
  fullName: string;
  imageUrl: string | null;
  email: string | null;
  phone: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
};

type AuthResponse = {
  patient?: PatientAccount;
  error?: string;
  message?: string;
  expiresInSeconds?: number;
  developmentCode?: string;
  requiresName?: boolean;
};

class AuthRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function requestAuth(
  path: string,
  body?: Record<string, string>,
): Promise<AuthResponse> {
  const response = await fetch(`/api/auth/${path}`, {
    method: body ? "POST" : "GET",
    credentials: "include",
    headers: body
      ? {
          Accept: "application/json",
          "Content-Type": "application/json",
        }
      : { Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

  let result: AuthResponse = {};
  if (response.status !== 204) {
    try {
      result = (await response.json()) as AuthResponse;
    } catch {
      throw new Error("The account service returned an unreadable response.");
    }
  }

  if (!response.ok) {
    throw new AuthRequestError(
      result.error ?? `Account request failed (${response.status}).`,
      response.status,
    );
  }

  return result;
}

export async function loadPatientSession(): Promise<PatientAccount | null> {
  try {
    const response = await requestAuth("me");
    return response.patient ?? null;
  } catch (error) {
    if (error instanceof AuthRequestError && error.status === 401) return null;
    throw error;
  }
}

export async function signUpWithEmail(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<PatientAccount> {
  const result = await requestAuth("signup", input);
  if (!result.patient) throw new Error("Registration returned no patient account.");
  return result.patient;
}

export async function signInWithEmail(input: {
  email: string;
  password: string;
}): Promise<PatientAccount> {
  const result = await requestAuth("login", input);
  if (!result.patient) throw new Error("Sign-in returned no patient account.");
  return result.patient;
}

export function requestPhoneCode(phone: string) {
  return requestAuth("phone/request", { phone });
}

export function verifyPhoneCode(input: {
  phone: string;
  code: string;
  fullName?: string;
}) {
  return requestAuth("phone/verify", {
    phone: input.phone,
    code: input.code,
    ...(input.fullName ? { fullName: input.fullName } : {}),
  });
}

export async function signOutPatient(): Promise<void> {
  await requestAuth("logout", {});
}

export async function uploadPatientImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append("image", file);
  const response = await fetch("/api/auth/images", {
    method: "POST",
    credentials: "include",
    headers: { Accept: "application/json" },
    body: formData,
  });
  let result: { imageUrl?: string; error?: string };
  try {
    result = (await response.json()) as typeof result;
  } catch {
    throw new Error("The image service returned an unreadable response.");
  }
  if (!response.ok || !result.imageUrl) {
    throw new Error(
      result.error ?? `Image upload failed (${response.status}).`,
    );
  }
  return result.imageUrl;
}
