import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { getAdminSession } from "@/lib/admin-session";

import {
  validate,
  simulate,
} from "@/lib/promotions/engine.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* =========================================================
   RESPONSE HELPER
========================================================= */

function reply(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

/* =========================================================
   FIRESTORE COLLECTION
========================================================= */

function collection() {
  return adminDb.collection("promotions");
}

/* =========================================================
   LOAD ORDER HISTORY
========================================================= */

async function history() {
  const snapshot = await adminDb
    .collection("orders")
    .limit(10001)
    .get();

  if (snapshot.size > 10000) {
    throw new Error(
      "Order history exceeds 10,000 records. " +
      "Paginated aggregation is required."
    );
  }

  return snapshot.docs.map((doc) => ({
    ...doc.data(),
    __orderId: doc.id,
  }));
}

/* =========================================================
   GET — LOAD CAMPAIGNS
========================================================= */

export async function GET() {
  try {
    const session = await getAdminSession();

    if (!session) {
      return reply(
        { error: "Unauthorized" },
        401
      );
    }

    const snapshot = await collection()
      .orderBy("createdAt", "desc")
      .limit(100)
      .get();

    const campaigns = snapshot.docs.map((doc) => ({
      ...doc.data(),
      id: doc.id,
    }));

    return reply({ campaigns });

  } catch (error) {
    console.error("Load campaigns error:", error);

    return reply(
      { error: "Unable to load campaigns." },
      500
    );
  }
}

/* =========================================================
   POST — CAMPAIGN OPERATIONS
========================================================= */

export async function POST(request) {
  try {
    const session = await getAdminSession();

    if (!session) {
      return reply(
        { error: "Unauthorized" },
        401
      );
    }

    const body = await request.json();

    const action = String(body?.action ?? "")
      .trim()
      .toLowerCase();

    const actor =
      session.email ||
      session.name ||
      "Admin";

    console.log("[Admin Promotions] Action:", action);

    /* =====================================================
       01 — RUN SIMULATION
    ===================================================== */

    if (action === "simulate") {

      const promotion = validate(
        body.promotion ?? {}
      );

      const orders = await history();

      const result = simulate(
        promotion,
        orders
      );

      console.log("[Promotion Simulation]", {
        audience: promotion.audience,
        lookbackDays: promotion.days,
        threshold: promotion.threshold,
        knownCustomers: result.knownCustomers,
        eligibleCustomers: result.eligibleCustomers,
      });

      return reply(result);
    }

    /* =====================================================
       02 — ACTIVATE CAMPAIGN
    ===================================================== */

    if (action === "activate") {

      const promotion = validate(
        body.promotion ?? {}
      );

      if (promotion.endsAt <= Date.now()) {
        return reply(
          { error: "Campaign has already expired." },
          400
        );
      }

      // Recalculate eligibility before activation.

      const orders = await history();

      const result = simulate(
        promotion,
        orders
      );

      const { rows, ...summary } = result;

      const campaignRef = await collection().add({
        ...promotion,

        status: "active",

        redemptions: 0,

        createdBy: actor,

        createdAt: FieldValue.serverTimestamp(),

        activationSimulation: summary,
      });

      return reply({
        ok: true,
        id: campaignRef.id,
        summary,
      });
    }

    /* =====================================================
       03 — PAUSE / RESUME CAMPAIGN
    ===================================================== */

    if (
      action === "pause" ||
      action === "resume"
    ) {

      const id = body.id;

      if (
        typeof id !== "string" ||
        !/^[-\w]+$/.test(id)
      ) {
        return reply(
          { error: "Invalid campaign ID." },
          400
        );
      }

      const campaignRef = collection().doc(id);

      await adminDb.runTransaction(
        async (transaction) => {

          const snapshot = await transaction.get(
            campaignRef
          );

          if (!snapshot.exists) {
            throw new Error(
              "Campaign not found."
            );
          }

          const campaign = snapshot.data();

          if (
            action === "resume" &&
            campaign.endsAt <= Date.now()
          ) {
            throw new Error(
              "Expired campaigns cannot be resumed."
            );
          }

          transaction.update(campaignRef, {
            status:
              action === "pause"
                ? "paused"
                : "active",

            updatedBy: actor,

            updatedAt:
              FieldValue.serverTimestamp(),
          });
        }
      );

      return reply({
        ok: true,

        status:
          action === "pause"
            ? "paused"
            : "active",
      });
    }

    /* =====================================================
       UNKNOWN ACTION
    ===================================================== */

    return reply(
      {
        error: "Unknown admin promotion action.",

        receivedAction: action || null,

        supportedActions: [
          "simulate",
          "activate",
          "pause",
          "resume",
        ],
      },
      400
    );

  } catch (error) {

    console.error(
      "Admin promotion operation error:",
      error
    );

    return reply(
      {
        error:
          error.message ||
          "Campaign request failed.",
      },
      400
    );
  }
}