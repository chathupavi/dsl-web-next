import { NextResponse } from "next/server";

import {
  adminAuth,
  adminDb,
} from "@/lib/firebase-admin";

import {
  getServiceCategories,
} from "@/lib/admin-data";

import {
  active,
  eligible,
  qualifyingOrders,
  discount,
  money,
  phoneKey,
  millis,
} from "@/lib/promotions/engine.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* =========================================================
   RESPONSE HELPER
========================================================= */

const reply = (body, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });

/* =========================================================
   CAMPAIGN HELPERS
========================================================= */

const needsHistory = (p) =>
  !["all", "targeted"].includes(p.audience);

const summary = (id, p) => ({
  id,
  title: p.title,
  description: p.description,
  reward: p.reward,
  value: p.value,
  audience: p.audience,
  orderCountMode: p.orderCountMode ?? "completed",
  frequency: p.frequency,
  threshold: p.threshold,
  lookbackDays: p.days,
  startsAt: p.startsAt,
  endsAt: p.endsAt,
  requiresCode: Boolean(p.code),
  minBill: p.minBill,
  maxDiscount: p.maxDiscount,
});

/* =========================================================
   EMPLOYEE PERMISSION VALIDATION

   Reuses the existing Firestore users collection.
   No promotionStaff custom claim required.
========================================================= */

async function hasPromotionAccess(user) {
  if (!user?.uid) {
    return false;
  }

  // Existing Firebase administrators
  if (user.admin === true) {
    return true;
  }

  // -------------------------------------------------------
  // 1. Find employee using Firebase Authentication UID
  // -------------------------------------------------------

  let snapshot = await adminDb
    .collection("users")
    .where("firebaseUid", "==", user.uid)
    .limit(2)
    .get();

  // -------------------------------------------------------
  // 2. Fall back to existing verified email-based profiles
  // -------------------------------------------------------

  if (snapshot.empty) {
    if (!user.email || user.email_verified !== true) {
      return false;
    }

    snapshot = await adminDb
      .collection("users")
      .where("email", "==", user.email)
      .limit(2)
      .get();
  }

  // Reject missing or duplicate employee profiles
  if (snapshot.size !== 1) {
    return false;
  }

  const employee = snapshot.docs[0].data();

  // Ensure employee profile belongs to authenticated user
  if (
    employee.firebaseUid &&
    employee.firebaseUid !== user.uid
  ) {
    return false;
  }

  // Reject inactive or disabled employees
  if (
    employee.active === false ||
    employee.isActive === false ||
    employee.disabled === true
  ) {
    return false;
  }

  // -------------------------------------------------------
  // 3. Reuse existing employee permissions
  // -------------------------------------------------------

  const canReviewOrders =
    employee.isOrderReviewConfirmed === true;

  const canConfirmDelivery =
    employee.isDeliveryConfirmed === true;

  return canReviewOrders || canConfirmDelivery;
}

/* =========================================================
   REQUEST AUTHENTICATION
========================================================= */

async function authorized(request) {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/i)?.[1];

  if (!token) {
    return 401;
  }

  let user;

  // Validate Firebase Authentication token
  try {
    user = await adminAuth.verifyIdToken(token, true);
  } catch {
    return 401;
  }

  // Validate existing Firestore employee permissions
  try {
    const allowed = await hasPromotionAccess(user);

    return allowed ? 200 : 403;
  } catch (error) {
    console.error(
      "[Promotion Staff Authorization]",
      error?.message
    );

    return 503;
  }
}

/* =========================================================
   STAFF PROMOTIONS API
========================================================= */

export async function POST(request) {

  // -------------------------------------------------------
  // 1. AUTHENTICATION & AUTHORIZATION
  // -------------------------------------------------------

  const access = await authorized(request);

  if (access !== 200) {
    const messages = {
      401: "Staff sign-in required",
      403: "Employee is not authorized to access promotions",
      503: "Unable to verify employee permissions",
    };

    return reply(
      {
        error:
          messages[access] ||
          "Authorization failed",
      },
      access
    );
  }

  // -------------------------------------------------------
  // 2. REQUEST BODY VALIDATION
  // -------------------------------------------------------

  let b;

  try {
    b = await request.json();
  } catch {
    return reply(
      {
        error: "Invalid JSON",
      },
      400
    );
  }

  const allowedActions = [
    "campaigns",
    "customerEligibility",
    "draftQuote",
  ];

  if (!allowedActions.includes(b?.action)) {
    return reply(
      {
        error: "Unknown staff promotion action",
      },
      400
    );
  }

  const now = Date.now();

  try {

    // =====================================================
    // 3. LOAD ACTIVE PROMOTIONS
    // =====================================================

    const snap = await adminDb
      .collection("promotions")
      .where("status", "==", "active")
      .limit(101)
      .get();

    if (snap.size > 100) {
      return reply(
        {
          error:
            "Too many active campaigns; archive old campaigns",
        },
        503
      );
    }

    const docs = snap.docs.filter((d) =>
      active(d.data(), now)
    );

    // =====================================================
    // 4. RETURN ACTIVE CAMPAIGNS
    // =====================================================

    if (b.action === "campaigns") {
      return reply({
        campaigns: docs.map((d) =>
          summary(d.id, d.data())
        ),
      });
    }

    // =====================================================
    // 5. VALIDATE CUSTOMER MOBILE NUMBER
    // =====================================================

    const phone = phoneKey(b.mobileNumber);

    if (!phone) {
      return reply(
        {
          error: "Invalid mobile number",
        },
        400
      );
    }

    // =====================================================
    // 6. CHECK HISTORICAL DATA AVAILABILITY
    // =====================================================

    const historical = docs.some((d) =>
      needsHistory(d.data())
    );

    if (
      historical &&
      process.env.PROMOTION_HISTORY_READY !== "true"
    ) {
      return reply(
        {
          error:
            "Historical eligibility not enabled; complete the order migration first",
        },
        503
      );
    }

    // =====================================================
    // 7. LOAD CUSTOMER ORDER HISTORY
    // =====================================================

    let orders = [];

    if (historical) {
      const h = await adminDb
        .collection("orders")
        .where(
          "mobileNumberNormalized",
          "==",
          phone
        )
        .limit(1001)
        .get();

      if (h.size > 1000) {
        return reply(
          {
            error:
              "Customer history exceeds supported limit",
          },
          503
        );
      }

      orders = h.docs.map((d) => ({
        ...d.data(),
        __orderId: d.id,
      }));
    }

    // =====================================================
    // 8. LOAD CUSTOMER PROMOTION USAGE
    // =====================================================

    const usages = await Promise.all(
      docs.map((d) =>
        d.ref
          .collection("customers")
          .doc(phone)
          .get()
      )
    );

    // =====================================================
    // 9. CALCULATE CUSTOMER ELIGIBILITY
    // =====================================================

    const matches = docs.map((d, i) => {
      const p = d.data();

      const u = usages[i].data() ?? {};

      const usage = {
        count: u.count ?? 0,
        lastAt: millis(u.lastAt) || 0,
        lastOrderId: u.lastOrderId ?? null,
      };

      const qualifies = eligible(
        p,
        orders,
        phone,
        now,
        usage
      );

      const qualifyingCount =
        p.audience === "orders"
          ? qualifyingOrders(
              p,
              orders,
              now,
              usage
            ).length
          : null;

      return {
        p,

        qualifies,

        data: {
          ...summary(d.id, p),

          eligible: qualifies,

          alreadyRedeemed:
            p.frequency === "once" &&
            usage.count > 0,

          ...(p.audience === "orders"
            ? {
                qualifyingOrders:
                  qualifyingCount,

                requiredOrders:
                  p.threshold,
              }
            : {}),
        },
      };
    });

    // =====================================================
    // 10. CUSTOMER ELIGIBILITY RESPONSE
    // =====================================================

    if (b.action === "customerEligibility") {
      return reply({
        campaigns: matches.map((x) => x.data),
      });
    }

    // =====================================================
    // 11. VALIDATE DRAFT ORDER
    //
    // Draft pricing is an estimate only.
    // Never persist client-provided subtotals as final prices.
    // =====================================================

    const base = money(b.subtotal);

    const invalidSubtotal =
      !Number.isSafeInteger(base) ||
      base <= 0 ||
      base > 1e9;

    const invalidServices =
      !Array.isArray(b.serviceIds) ||
      !b.serviceIds.length ||
      b.serviceIds.length > 100 ||
      b.serviceIds.some(
        (x) =>
          typeof x !== "string" ||
          !x ||
          x.length > 200
      );

    if (invalidSubtotal || invalidServices) {
      return reply(
        {
          error:
            "Invalid draft subtotal or services",
        },
        400
      );
    }

    // Remove duplicate service IDs
    const ids = [...new Set(b.serviceIds)];

    // =====================================================
    // 12. LOAD CURRENT SERVICE CATALOGUE
    // =====================================================

    const cats = await getServiceCategories();

    const catalogue = cats
      .filter((c) => c.name !== "Order Type")
      .flatMap((c) => c.services ?? []);

    const servicesRequested = [];

    for (const id of ids) {

      const found = catalogue.filter(
        (s) => s.id === id
      );

      if (found.length !== 1) {
        return reply(
          {
            error:
              "Selected service is missing or ambiguous; refresh catalogue",
          },
          409
        );
      }

      const s = found[0];

      const price = Number(s.price);

      const pct = Number(s.discount ?? 0);

      if (
        !Number.isFinite(price) ||
        price < 0 ||
        !Number.isFinite(pct) ||
        pct < 0 ||
        pct > 100
      ) {
        return reply(
          {
            error: "Invalid catalogue pricing",
          },
          409
        );
      }

      const priceAfterDiscount =
        Math.round(
          price * (1 - pct / 100) * 100
        ) / 100;

      servicesRequested.push({
        serviceId: id,
        price,
        priceAfterDiscount,
      });
    }

    // =====================================================
    // 13. BUILD DRAFT ORDER
    // =====================================================

    const draft = {
      priceFinalTotal: base / 100,
      servicesRequested,
    };

    // =====================================================
    // 14. CALCULATE AVAILABLE PROMOTION OFFERS
    // =====================================================

    const offers = matches

      // Only eligible campaigns
      .filter((x) => x.qualifies)

      // Calculate promotional discount
      .map((x) => {

        const cut = discount(
          x.p,
          draft,
          b.code ?? ""
        );

        return {
          ...x.data,

          discount: cut / 100,

          payable: (base - cut) / 100,

          base: base / 100,
        };
      })

      // Remove campaigns that provide no discount
      .filter((x) => x.discount > 0)

      // Highest customer savings first
      .sort(
        (a, b) =>
          b.discount - a.discount ||
          a.id.localeCompare(b.id)
      );

    // =====================================================
    // 15. RETURN DRAFT PRICE ESTIMATE
    // =====================================================

    return reply({
      settled: false,

      estimateOnly: true,

      base: base / 100,

      offers,
    });

  } catch (error) {

    console.error(
      "[Staff Promotions Preview]",
      error?.message
    );

    return reply(
      {
        error:
          "Unable to check promotions. Try again or contact your administrator.",
      },
      503
    );
  }
}