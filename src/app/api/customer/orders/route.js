
import { NextResponse } from "next/server";

import { Timestamp } from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase-admin";

import { getCustomerSession } from "@/lib/customer-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


/* =========================================================
   RESPONSE HEADERS
========================================================= */

const responseHeaders = {
  "Cache-Control": "no-store, private",
};


/* =========================================================
   SAFE FIELD HELPERS
========================================================= */

function safeText(value) {
  return typeof value === "string" ? value : "";
}

function safeMoney(value) {
  if (value == null) return null;

  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    return value;
  }

  // Preserve invalid billing data as invalid,
  // rather than silently converting it to zero.
  return "";
}

function serializeDate(value) {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }

  if (value instanceof Date) {
    return Number.isFinite(value.getTime())
      ? value.toISOString()
      : null;
  }

  return typeof value === "string" ? value : null;
}


/* =========================================================
   CUSTOMER-SAFE REQUESTED PROMOTION
========================================================= */

function serializeRequestedPromotion(promotion) {
  if (promotion == null) return null;

  return {
    id: safeText(promotion?.id),

    title: safeText(promotion?.title),

    estimatedBase:
      safeMoney(promotion?.estimatedBase),

    estimatedDiscount:
      safeMoney(promotion?.estimatedDiscount),

    estimatedPayable:
      safeMoney(promotion?.estimatedPayable),

    status:
      safeText(promotion?.status),

    requestedAt:
      serializeDate(promotion?.requestedAt),
  };
}


/* =========================================================
   CUSTOMER-SAFE APPLIED PROMOTION
========================================================= */

function serializeAppliedPromotion(promotion) {
  if (promotion == null) return null;

  return {
    id: safeText(promotion?.id),

    title: safeText(promotion?.title),

    base: safeMoney(promotion?.base),

    discount: safeMoney(promotion?.discount),

    payable: safeMoney(promotion?.payable),
  };
}


/* =========================================================
   CUSTOMER-SAFE SERVICES
========================================================= */

function serializeServices(services) {
  if (!Array.isArray(services)) return [];

  return services
    .filter(
      (service) =>
        service &&
        typeof service === "object" &&
        !Array.isArray(service)
    )
    .map((service) => ({
      serviceId:
        typeof service.serviceId === "number"
          ? service.serviceId
          : safeText(service.serviceId),

      name: safeText(service.name),

      category: safeText(service.category),

      status: safeText(service.status),

      price: safeMoney(service.price),

      discount: safeMoney(service.discount),

      priceAfterDiscount:
        safeMoney(service.priceAfterDiscount),
    }));
}


/* =========================================================
   GET CUSTOMER ORDERS
========================================================= */

export async function GET() {
  try {

    /* =====================================================
       1. CHECK SECURE CUSTOMER SESSION
    ===================================================== */

    const session = await getCustomerSession();

    if (
      !session ||
      typeof session.urlVariable !== "string" ||
      !session.urlVariable.trim()
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Authentication required.",
        },
        {
          status: 401,
          headers: responseHeaders,
        }
      );
    }


    /* =====================================================
       2. FETCH VERIFIED CUSTOMER ORDERS
    ===================================================== */

    const snapshot = await adminDb
      .collection("orders")
      .where(
        "urlVariable",
        "==",
        session.urlVariable
      )
      .get();


    /* =====================================================
       3. FORMAT CUSTOMER-SAFE ORDER DATA
    ===================================================== */

    const orders = snapshot.docs.map((document) => {

      const data = document.data();

      return {

        /* -----------------------------------------------
           ORDER INFORMATION
        ----------------------------------------------- */

        firestoreId: document.id,

        orderId: safeText(data.orderId) || document.id,

        customerName: safeText(data.customerName),

        mobileNumber: safeText(data.mobileNumber),

        date: serializeDate(data.date),

        timestamp: serializeDate(data.timestamp),

        tagNo: safeText(data.tagNo),

        brand: safeText(data.brand),

        color: safeText(data.color),

        size: safeText(data.size),

        shoeType: safeText(data.shoeType),

        orderType: safeText(data.orderType),

        status: safeText(data.status) || "Unknown",


        /* -----------------------------------------------
           IMAGES
        ----------------------------------------------- */

        imageUrls: Array.isArray(data.imageUrls)
          ? data.imageUrls.filter(
              (url) =>
                typeof url === "string" &&
                url.trim().length > 0
            )
          : [],


        /* -----------------------------------------------
           SERVICES
        ----------------------------------------------- */

        servicesRequested: serializeServices(
          data.servicesRequested
        ),


        /* -----------------------------------------------
           STANDARD BILLING
        ----------------------------------------------- */

        priceOriginalTotal:
          safeMoney(data.priceOriginalTotal),

        priceDiscountAmount:
          safeMoney(data.priceDiscountAmount),

        priceFinalTotal:
          safeMoney(data.priceFinalTotal),

        priceAdjustedTotal:
          safeMoney(data.priceAdjustedTotal),


        /* -----------------------------------------------
           REQUESTED PROMOTION
           Pending validation and redemption
        ----------------------------------------------- */

        promotionRequested:
          serializeRequestedPromotion(
            data.promotionRequested
          ),


        /* -----------------------------------------------
           APPLIED PROMOTION
           Confirmed server-side redemption
        ----------------------------------------------- */

        promotionApplied:
          serializeAppliedPromotion(
            data.promotionApplied
          ),

        promotionDiscountAmount:
          safeMoney(data.promotionDiscountAmount),

        promotionAppliedAt:
          serializeDate(data.promotionAppliedAt),


        /* -----------------------------------------------
           ACTUAL PAYABLE AMOUNT
           Never substitute an estimate here
        ----------------------------------------------- */

        pricePayableTotal:
          safeMoney(data.pricePayableTotal),
      };
    });


    console.log(
      "CUSTOMER ORDERS FOUND:",
      orders.length
    );


    /* =====================================================
       4. RESPONSE
    ===================================================== */

    return NextResponse.json(
      {
        success: true,
        orders,
      },
      {
        status: 200,
        headers: responseHeaders,
      }
    );

  } catch (error) {

    console.error(
      "CUSTOMER ORDERS ERROR:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message: "Unable to load orders.",
      },
      {
        status: 500,
        headers: responseHeaders,
      }
    );
  }
}
