import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import type { ApiConfig } from "../config/config.js";

export const uploadLimitBytes = 5 * 1024 * 1024;
export const imageMimeTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export function createImageKey(prefix: string, extension: string): string {
  return `${prefix}/${randomUUID()}.${extension}`;
}

export function isAllowedImageUrl(value: string | null): boolean {
  if (value === null) return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export async function uploadImage(
  storage: NonNullable<ApiConfig["imageStorage"]>,
  key: string,
  body: Buffer,
  contentType: string,
): Promise<string> {
  const client = new S3Client({
    region: storage.region,
    ...(storage.endpoint
      ? { endpoint: storage.endpoint, forcePathStyle: true }
      : {}),
    ...(storage.accessKeyId && storage.secretAccessKey
      ? {
          credentials: {
            accessKeyId: storage.accessKeyId,
            secretAccessKey: storage.secretAccessKey,
          },
        }
      : {}),
  });

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: storage.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
  } finally {
    client.destroy();
  }

  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  return `${storage.publicBaseUrl}/${encodedKey}`;
}
