import "server-only";

import { NextResponse } from "next/server";
import { z } from "zod";

import {
  adminAuth,
  adminDb,
} from "@/lib/firebase-admin";

import { ADMIN_COOKIE } from "@/lib/admin-session";

export const runtime = "nodejs";

const IS_DEVELOPMENT =
  process.env.NODE_ENV === "development";

/* =========================================================
   SESSION CONFIGURATION
========================================================= */

// 8-hour admin session
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;

// Require authentication within the last 5 minutes
const MAX_AUTH_AGE_SECONDS = 5 * 60;

/* =========================================================
   INPUT VALIDATION
========================================================= */

const loginSchema = z.object({
  idToken: z.string().min(100),
});

/* =========================================================
   HELPER FUNCTIONS
========================================================= */

function normalizeEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

function debugLog(message, details) {
  if (!IS_DEVELOPMENT) return;

  if (details !== undefined) {
    console.log(`[ADMIN AUTH] ${message}`, details);
  } else {
    console.log(`[ADMIN AUTH] ${message}`);
  }
}

function errorResponse(message, status, debug) {
  const response = NextResponse.json(
    {
      success: false,
      message,

      ...(IS_DEVELOPMENT && debug
        ? { debug }
        : {}),
    },
    { status }
  );

  response.headers.set("Cache-Control", "no-store");

  return response;
}

/* =========================================================
   SAME ORIGIN PROTECTION
========================================================= */

function getExpectedOrigin(request) {
  const forwardedHost =
    request.headers.get("x-forwarded-host");

  const host =
    forwardedHost ||
    request.headers.get("host");

  const forwardedProtocol =
    request.headers.get("x-forwarded-proto");

  const protocol =
    forwardedProtocol ||
    new URL(request.url).protocol.replace(":", "");

  if (!host) {
    return new URL(request.url).origin;
  }

  return `${protocol}://${host}`;
}

function validOrigin(request) {
  const origin = request.headers.get("origin");

  if (!origin) {
    return false;
  }

  return origin === getExpectedOrigin(request);
}

/* =========================================================
   AUTHENTICATION ERROR HANDLER
========================================================= */

function handleAuthError(error, stage) {
  const code = error?.code || "UNKNOWN_ERROR";

  const message =
    error?.message || "Unknown authentication error";

  console.error("[ADMIN GOOGLE LOGIN ERROR]", {
    stage,
    code,
    message,
    environment: process.env.NODE_ENV,

    ...(IS_DEVELOPMENT
      ? { stack: error?.stack }
      : {}),
  });

  const debug = {
    stage,
    code,
  };

  /* -----------------------------------------------------
     SERVER CREDENTIAL / IAM PERMISSION ERRORS
  ----------------------------------------------------- */

  if (
    code === "auth/insufficient-permission" ||
    code === "auth/invalid-credential" ||
    code === "app/invalid-credential" ||
    code === "app/no-app" ||
    code === "auth/project-not-found" ||
    code === "auth/invalid-project-id" ||
    code === "permission-denied" ||
    code === "PERMISSION_DENIED" ||
    code === 7 ||
    code === "7"
  ) {
    console.error(
      "[ADMIN AUTH] Firebase server credential or permission issue."
    );

    if (IS_DEVELOPMENT) {
      console.error(
        "[ADMIN AUTH] Check local Firebase Admin credentials, " +
          "environment variables, ADC and IAM permissions."
      );
    }

    return errorResponse(
      "Authentication service configuration error. Please try again later.",
      500,
      debug
    );
  }

  /* -----------------------------------------------------
     EXPIRED / REVOKED TOKEN
  ----------------------------------------------------- */

  if (
    code === "auth/id-token-expired" ||
    code === "auth/id-token-revoked" ||
    code === "auth/session-cookie-expired" ||
    code === "auth/session-cookie-revoked"
  ) {
    return errorResponse(
      "Your login session has expired. Please sign in again.",
      401,
      debug
    );
  }

  /* -----------------------------------------------------
     INVALID AUTHENTICATION TOKEN
  ----------------------------------------------------- */

  if (
    code === "auth/invalid-id-token" ||
    code === "auth/argument-error" ||
    code === "auth/invalid-argument" ||
    code === "auth/user-not-found"
  ) {
    return errorResponse(
      "Invalid authentication session. Please sign in again.",
      401,
      debug
    );
  }

  /* -----------------------------------------------------
     DISABLED ACCOUNT
  ----------------------------------------------------- */

  if (code === "auth/user-disabled") {
    return errorResponse(
      "This account has been disabled.",
      403,
      debug
    );
  }

  /* -----------------------------------------------------
     TEMPORARY SERVER / NETWORK ERRORS
  ----------------------------------------------------- */

  if (
    code === "auth/internal-error" ||
    code === "auth/network-request-failed" ||
    code === "unavailable" ||
    code === 14 ||
    code === "14" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT"
  ) {
    return errorResponse(
      "Authentication service is temporarily unavailable. Please try again.",
      503,
      debug
    );
  }

  /* -----------------------------------------------------
     UNKNOWN SERVER ERROR
  ----------------------------------------------------- */

  return errorResponse(
    "Unable to sign in. Please try again.",
    500,
    debug
  );
}

/* =========================================================
   GOOGLE ADMIN LOGIN
========================================================= */

export async function POST(request) {
  let stage = "INITIALIZATION";

  const startedAt = Date.now();

  try {
    debugLog("Google admin login started");

    /* -----------------------------------------------------
       01. CSRF / ORIGIN CHECK
    ----------------------------------------------------- */

    stage = "VALIDATE_ORIGIN";

    debugLog("Validating request origin", {
      receivedOrigin: request.headers.get("origin"),
      expectedOrigin: getExpectedOrigin(request),
    });

    if (!validOrigin(request)) {
      debugLog("Request origin rejected");

      return errorResponse(
        "Invalid request.",
        403
      );
    }

    debugLog("Origin validation successful");

    /* -----------------------------------------------------
       02. PARSE REQUEST BODY
    ----------------------------------------------------- */

    stage = "PARSE_REQUEST_BODY";

    let body;

    try {
      body = await request.json();
    } catch {
      return errorResponse(
        "Invalid login request.",
        400
      );
    }

    /* -----------------------------------------------------
       03. VALIDATE INPUT
    ----------------------------------------------------- */

    stage = "VALIDATE_INPUT";

    const validation = loginSchema.safeParse(body);

    if (!validation.success) {
      debugLog("Input validation failed");

      return errorResponse(
        "Invalid login request.",
        400
      );
    }

    const { idToken } = validation.data;

    debugLog("Input validation successful");

    /* -----------------------------------------------------
       04. FIREBASE CONFIGURATION DIAGNOSTICS
    ----------------------------------------------------- */

    stage = "FIREBASE_CONFIGURATION";

    if (IS_DEVELOPMENT) {
      console.log("[ADMIN AUTH] Firebase configuration", {
        environment: process.env.NODE_ENV,

        adminAppName: adminAuth.app.name,

        adminAppProjectId:
          adminAuth.app.options.projectId || null,

        envProjectId:
          process.env.FIREBASE_PROJECT_ID || null,

        publicProjectId:
          process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
          null,

        googleCloudProject:
          process.env.GOOGLE_CLOUD_PROJECT ||
          process.env.GCLOUD_PROJECT ||
          null,

        hasServiceAccountEmail:
          Boolean(process.env.FIREBASE_CLIENT_EMAIL),

        hasPrivateKey:
          Boolean(process.env.FIREBASE_PRIVATE_KEY),

        hasGoogleApplicationCredentials:
          Boolean(
            process.env.GOOGLE_APPLICATION_CREDENTIALS
          ),
      });
    }

    /* -----------------------------------------------------
       05. VERIFY FIREBASE ID TOKEN
    ----------------------------------------------------- */

    stage = "VERIFY_ID_TOKEN";

    debugLog("Verifying Firebase ID token");

    /*
      Keep checkRevoked enabled.

      This ensures revoked sessions and disabled
      Firebase accounts cannot obtain admin access.
    */

    const decoded = await adminAuth.verifyIdToken(
      idToken,
      true
    );

    debugLog("Firebase ID token verified successfully");

    /* -----------------------------------------------------
       06. VERIFY GOOGLE PROVIDER
    ----------------------------------------------------- */

    stage = "VERIFY_GOOGLE_PROVIDER";

    const signInProvider =
      decoded.firebase?.sign_in_provider;

    if (signInProvider !== "google.com") {
      debugLog("Unexpected authentication provider");

      return errorResponse(
        "Please sign in using your Google account.",
        403
      );
    }

    debugLog("Google authentication provider verified");

    /* -----------------------------------------------------
       07. VERIFY EMAIL
    ----------------------------------------------------- */

    stage = "VERIFY_EMAIL";

    if (
      !decoded.email ||
      decoded.email_verified !== true
    ) {
      debugLog("Account email verification failed");

      return errorResponse(
        "Unable to authorize this account.",
        403
      );
    }

    const email = normalizeEmail(decoded.email);

    debugLog("Account email verified successfully");

    /* -----------------------------------------------------
       08. REQUIRE RECENT AUTHENTICATION
    ----------------------------------------------------- */

    stage = "VERIFY_AUTH_AGE";

    const nowSeconds = Math.floor(Date.now() / 1000);

    const authTime = Number(decoded.auth_time);

    const authAge = nowSeconds - authTime;

    if (
      !Number.isFinite(authTime) ||
      authTime <= 0 ||
      authAge < 0 ||
      authAge > MAX_AUTH_AGE_SECONDS
    ) {
      debugLog("Authentication is not recent", {
        authAge,
        maximumAllowed: MAX_AUTH_AGE_SECONDS,
      });

      return errorResponse(
        "Please sign in again.",
        401
      );
    }

    debugLog("Recent authentication verified");

    /* -----------------------------------------------------
       09. CHECK ADMIN ALLOWLIST
    ----------------------------------------------------- */

    stage = "CHECK_ADMIN_ALLOWLIST";

    debugLog("Checking Firestore admin allowlist");

    const adminSnapshot = await adminDb
      .collection("adminUsers")
      .doc(email)
      .get();

    debugLog("Firestore admin lookup completed", {
      exists: adminSnapshot.exists,
    });

    if (!adminSnapshot.exists) {
      return errorResponse(
        "This Google account does not have admin access.",
        403
      );
    }

    /* -----------------------------------------------------
       10. VALIDATE ADMIN ACCOUNT
    ----------------------------------------------------- */

    stage = "VALIDATE_ADMIN_ACCOUNT";

    const admin = adminSnapshot.data();

    if (admin?.active !== true) {
      debugLog("Admin account is not active");

      return errorResponse(
        "This Google account does not have admin access.",
        403
      );
    }

    if (
      admin.email &&
      normalizeEmail(admin.email) !== email
    ) {
      debugLog("Admin account email mismatch");

      return errorResponse(
        "This Google account does not have admin access.",
        403
      );
    }

    debugLog("Admin authorization successful");

    /* -----------------------------------------------------
       11. CREATE FIREBASE SERVER SESSION
    ----------------------------------------------------- */

    stage = "CREATE_SESSION_COOKIE";

    debugLog("Creating Firebase server session");

    const sessionCookie =
      await adminAuth.createSessionCookie(idToken, {
        expiresIn: SESSION_DURATION_MS,
      });

    debugLog("Firebase session cookie created successfully");

    /* -----------------------------------------------------
       12. PREPARE RESPONSE
    ----------------------------------------------------- */

    stage = "CREATE_RESPONSE";

    const response = NextResponse.json(
      {
        success: true,

        user: {
          name: decoded.name || "",
          email,
          role: admin.role || "admin",
        },
      },
      {
        status: 200,
      }
    );

    /* -----------------------------------------------------
       13. SET SECURE ADMIN COOKIE
    ----------------------------------------------------- */

    stage = "SET_ADMIN_COOKIE";

    response.cookies.set(
      ADMIN_COOKIE,
      sessionCookie,
      {
        httpOnly: true,

        // Supports localhost HTTP and production HTTPS
        secure: process.env.NODE_ENV === "production",

        sameSite: "strict",

        path: "/",

        maxAge: SESSION_DURATION_MS / 1000,
      }
    );

    response.headers.set("Cache-Control", "no-store");

    /* -----------------------------------------------------
       14. LOGIN SUCCESS
    ----------------------------------------------------- */

    stage = "COMPLETED";

    debugLog("Google admin login successful", {
      durationMs: Date.now() - startedAt,
      sessionHours: SESSION_DURATION_MS / 3600000,
    });

    return response;

  } catch (error) {

    console.error(
      `[ADMIN AUTH] Login failed after ${
        Date.now() - startedAt
      }ms`
    );

    return handleAuthError(error, stage);
  }
}