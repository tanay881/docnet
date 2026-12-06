import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "./config.js";

const s3Environment = {
  DATABASE_URL: "postgresql://docnet:password@localhost:5432/docnet_test",
  AUTH_SECRET: "a".repeat(32),
  S3_REGION: "ap-south-1",
  S3_BUCKET: "docnet-test-images",
  S3_PUBLIC_BASE_URL: "https://images.example.test",
};

test("S3 image storage can use AWS role credentials", () => {
  const config = loadConfig(s3Environment);

  assert.equal(config.imageStorage?.region, "ap-south-1");
  assert.equal(config.imageStorage?.accessKeyId, undefined);
  assert.equal(config.imageStorage?.secretAccessKey, undefined);
});

test("S3 access keys must be configured as a pair", () => {
  assert.throws(
    () =>
      loadConfig({
        ...s3Environment,
        S3_ACCESS_KEY_ID: "local-access-key",
      }),
    /Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY/,
  );
});

test("development accepts both local web hostnames for API writes", () => {
  const config = loadConfig({
    ...s3Environment,
    WEB_ORIGIN: "http://localhost:3001",
  });

  assert.deepEqual(config.webOrigins, [
    "http://localhost:3001",
    "http://127.0.0.1:3001",
  ]);
});

test("production does not add local web origin aliases", () => {
  const config = loadConfig({
    ...s3Environment,
    NODE_ENV: "production",
    AUTH_SECRET: "a-different-secret-with-at-least-32-bytes",
    WEB_ORIGIN: "https://docnet.example.com",
  });

  assert.deepEqual(config.webOrigins, ["https://docnet.example.com"]);
});
