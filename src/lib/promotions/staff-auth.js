import "server-only";

import { adminDb } from "@/lib/firebase-admin";

export async function hasPromotionAccess(user) {
  if (!user?.uid) {
    return false;
  }

  // Preserve existing administrator access
  if (user.admin === true) {
    return true;
  }

  // Preferred: identify employee using Firebase UID
  let snapshot = await adminDb
    .collection("users")
    .where("firebaseUid", "==", user.uid)
    .limit(2)
    .get();

  // Support your existing email-based employee system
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

  // Prevent access through another employee's profile
  if (
    employee.firebaseUid &&
    employee.firebaseUid !== user.uid
  ) {
    return false;
  }

  // Reject disabled employee accounts
  if (
    employee.active === false ||
    employee.disabled === true
  ) {
    return false;
  }

  // Reuse existing employee permissions
  return (
    employee.isOrderReviewConfirmed === true ||
    employee.isDeliveryConfirmed === true
  );
}