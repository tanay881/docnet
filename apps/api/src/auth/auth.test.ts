import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, or } from "drizzle-orm";
import { createApp } from "../app.js";
import { loadConfig } from "../config.js";
import { createConfiguredDatabase } from "../db/client.js";
import { patients, phoneOtpChallenges } from "../db/schema.js";

test("patient email and phone authentication flows", async () => {
  const config = loadConfig();
  const database = createConfiguredDatabase(config);
  const app = createApp(config, database);
  const email = `patient-${randomUUID()}@example.test`;
  const phone = `9${Math.floor(100_000_000 + Math.random() * 900_000_000)}`;
  const phoneE164 = `+91${phone}`;

  await app.ready();

  try {
    const originHeaders = {
      origin: config.webOrigins[0]!,
      "content-type": "application/json",
    };

    const untrustedSignup = await app.inject({
      method: "POST",
      url: "/api/auth/signup",
      headers: {
        ...originHeaders,
        origin: "https://untrusted.example",
      },
      payload: {
        fullName: "Test Patient",
        email,
        password: "secure test password 123",
      },
    });
    assert.equal(untrustedSignup.statusCode, 403);

    const signup = await app.inject({
      method: "POST",
      url: "/api/auth/signup",
      headers: originHeaders,
      payload: {
        fullName: "Test Patient",
        email: email.toUpperCase(),
        password: "secure test password 123",
      },
    });
    assert.equal(signup.statusCode, 201, signup.body);
    const signupBody = signup.json<{
      patient: { id: string; email: string; emailVerified: boolean };
    }>();
    assert.equal(signupBody.patient.email, email);
    assert.equal(signupBody.patient.emailVerified, false);
    assert.doesNotMatch(signup.body, /passwordHash|secure test password/);

    const setCookie = signup.headers["set-cookie"];
    assert.ok(setCookie);
    const sessionCookie = (
      Array.isArray(setCookie) ? setCookie[0] : setCookie
    )?.split(";")[0];
    assert.ok(sessionCookie?.startsWith("docnet_patient_session="));
    assert.match(
      Array.isArray(setCookie) ? setCookie[0]! : setCookie,
      /HttpOnly/i,
    );

    const currentPatient = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: sessionCookie },
    });
    assert.equal(currentPatient.statusCode, 200, currentPatient.body);
    assert.equal(currentPatient.json().patient.id, signupBody.patient.id);

    const wrongPassword = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: originHeaders,
      payload: { email, password: "incorrect password" },
    });
    assert.equal(wrongPassword.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: originHeaders,
      payload: { email, password: "secure test password 123" },
    });
    assert.equal(login.statusCode, 200, login.body);

    const otpRequest = await app.inject({
      method: "POST",
      url: "/api/auth/phone/request",
      headers: originHeaders,
      payload: { phone },
    });
    assert.equal(otpRequest.statusCode, 200, otpRequest.body);
    const code = otpRequest.json<{ developmentCode?: string }>()
      .developmentCode;
    assert.match(code ?? "", /^\d{6}$/);

    const needsName = await app.inject({
      method: "POST",
      url: "/api/auth/phone/verify",
      headers: originHeaders,
      payload: { phone, code },
    });
    assert.equal(needsName.statusCode, 200, needsName.body);
    assert.equal(needsName.json().requiresName, true);

    const wrongCode = await app.inject({
      method: "POST",
      url: "/api/auth/phone/verify",
      headers: originHeaders,
      payload: {
        phone,
        code: code === "000000" ? "000001" : "000000",
        fullName: "Test Phone Patient",
      },
    });
    assert.equal(wrongCode.statusCode, 400);

    const phoneSignup = await app.inject({
      method: "POST",
      url: "/api/auth/phone/verify",
      headers: originHeaders,
      payload: { phone, code, fullName: "Test Phone Patient" },
    });
    assert.equal(phoneSignup.statusCode, 200, phoneSignup.body);
    assert.equal(phoneSignup.json().patient.phone, phoneE164);
    assert.equal(phoneSignup.json().patient.phoneVerified, true);

    const replay = await app.inject({
      method: "POST",
      url: "/api/auth/phone/verify",
      headers: originHeaders,
      payload: { phone, code, fullName: "Test Phone Patient" },
    });
    assert.equal(replay.statusCode, 400);

    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { ...originHeaders, cookie: sessionCookie },
      payload: {},
    });
    assert.equal(logout.statusCode, 204);

    const invalidatedSession = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: sessionCookie },
    });
    assert.equal(invalidatedSession.statusCode, 401);
  } finally {
    await database.db
      .delete(phoneOtpChallenges)
      .where(eq(phoneOtpChallenges.phoneE164, phoneE164));
    await database.db
      .delete(patients)
      .where(or(eq(patients.email, email), eq(patients.phoneE164, phoneE164)));
    await app.close();
  }
});
