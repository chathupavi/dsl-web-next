import "server-only";

import { adminDb } from "@/lib/firebase-admin";

export async function hasPromotionAccess(user) {
  if (!user?.uid) return false;

  // Preserve existing trusted Firebase administrator access.
  if (user.admin === true) return true;

  // The employee document ID is the Firebase Authentication UID.
  const snapshot = await adminDb
    .collection("users")
    .doc(user.uid)
    .get();

  if (!snapshot.exists) {
    console.warn("[Promotion Auth] Employee document not found");
    return false;
  }

  const employee = snapshot.data();

  if (
    employee.active === false ||
    employee.isActive === false ||
    employee.disabled === true
  ) {
    console.warn("[Promotion Auth] Employee account inactive");
    return false;
  }

  const canReviewOrders = employee.isOrderReviewConfirmed === true;
  const canConfirmDelivery = employee.isDeliveryConfirmed === true;
  const allowed = canReviewOrders || canConfirmDelivery;

  console.log("[Promotion Auth]", {
    canReviewOrders,
    canConfirmDelivery,
    allowed,
  });

  return allowed;
}
