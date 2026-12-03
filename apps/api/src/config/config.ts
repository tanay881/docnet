export type ApiConfig = {
  host: string;
  port: number;
  webOrigins: string[];
  databaseUrl: string;
  authSecret: string;
  isProduction: boolean;
  phoneOtpMode: "development" | "disabled";
  imageStorage: {
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    publicBaseUrl: string;
    endpoint?: string;
  } | null;
};

function parsePort(value: string | undefined): number {
  if (value === undefined || value.trim() === "") {
    return 4001;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("API_PORT must be an integer between 1 and 65535.");
  }

  return port;
}

function parseWebOrigins(value: string | undefined): string[] {
  const origins = (value ?? "http://localhost:3001")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0) {
    throw new Error("WEB_ORIGIN must include at least one allowed origin.");
  }

  for (const origin of origins) {
    try {
      const url = new URL(origin);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.origin !== origin
      ) {
        throw new Error();
      }
    } catch {
      throw new Error(
        "WEB_ORIGIN must be a comma-separated list of HTTP or HTTPS origins.",
      );
    }
  }

  return [...new Set(origins)];
}

function parseDatabaseUrl(value: string | undefined): string {
  if (!value) {
    throw new Error("DATABASE_URL is required to start the DocNet API.");
  }

  try {
    const url = new URL(value);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      url.hostname.length === 0 ||
      url.pathname.length <= 1
    ) {
      throw new Error();
    }
  } catch {
    throw new Error(
      "DATABASE_URL must be a valid PostgreSQL connection URL.",
    );
  }

  return value;
}

function parseAuthSecret(value: string | undefined, isProduction: boolean): string {
  if (!value || Buffer.byteLength(value) < 32) {
    throw new Error("AUTH_SECRET must contain at least 32 bytes.");
  }

  if (
    isProduction &&
    value ===
      "docnet-local-development-secret-change-before-any-deployment-2026"
  ) {
    throw new Error("Replace the local development AUTH_SECRET before production.");
  }

  return value;
}

function parsePhoneOtpMode(
  value: string | undefined,
  isProduction: boolean,
): "development" | "disabled" {
  const mode = value ?? (isProduction ? "disabled" : "development");
  if (mode !== "development" && mode !== "disabled") {
    throw new Error("PHONE_OTP_MODE must be development or disabled.");
  }
  if (isProduction && mode !== "disabled") {
    throw new Error("Development phone OTP cannot be enabled in production.");
  }
  return mode;
}

function parseImageStorage(
  environment: NodeJS.ProcessEnv,
  isProduction: boolean,
): ApiConfig["imageStorage"] {
  const values = {
    region: environment.S3_REGION?.trim() ?? "",
    bucket: environment.S3_BUCKET?.trim() ?? "",
    accessKeyId: environment.S3_ACCESS_KEY_ID?.trim() ?? "",
    secretAccessKey: environment.S3_SECRET_ACCESS_KEY?.trim() ?? "",
    publicBaseUrl: environment.S3_PUBLIC_BASE_URL?.trim() ?? "",
    endpoint: environment.S3_ENDPOINT?.trim() ?? "",
  };
  const configured = Object.values(values).some(Boolean);
  if (!configured) return null;

  if (
    !values.region ||
    !values.bucket ||
    !values.accessKeyId ||
    !values.secretAccessKey ||
    !values.publicBaseUrl
  ) {
    throw new Error(
      "Configure S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, and S3_PUBLIC_BASE_URL together.",
    );
  }

  const publicUrl = new URL(values.publicBaseUrl);
  if (publicUrl.protocol !== "https:") {
    throw new Error("S3_PUBLIC_BASE_URL must use HTTPS.");
  }

  if (values.endpoint) {
    const endpointUrl = new URL(values.endpoint);
    if (
      endpointUrl.protocol !== "https:" &&
      !(endpointUrl.protocol === "http:" && !isProduction)
    ) {
      throw new Error("S3_ENDPOINT must use HTTPS outside development.");
    }
  }

  return {
    region: values.region,
    bucket: values.bucket,
    accessKeyId: values.accessKeyId,
    secretAccessKey: values.secretAccessKey,
    publicBaseUrl: values.publicBaseUrl.replace(/\/+$/, ""),
    ...(values.endpoint ? { endpoint: values.endpoint } : {}),
  };
}

export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ApiConfig {
  const host = environment.API_HOST?.trim() || "127.0.0.1";
  const isProduction = environment.NODE_ENV === "production";

  return {
    host,
    port: parsePort(environment.API_PORT),
    webOrigins: parseWebOrigins(environment.WEB_ORIGIN),
    databaseUrl: parseDatabaseUrl(environment.DATABASE_URL),
    authSecret: parseAuthSecret(environment.AUTH_SECRET, isProduction),
    isProduction,
    phoneOtpMode: parsePhoneOtpMode(
      environment.PHONE_OTP_MODE,
      isProduction,
    ),
    imageStorage: parseImageStorage(environment, isProduction),
  };
}
