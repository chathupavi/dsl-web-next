import {
  initializeApp,
  applicationDefault,
} from "firebase-admin/app";

import { getAuth } from "firebase-admin/auth";

initializeApp({
  credential: applicationDefault(),
  projectId: "deluxe-shoe-laundry",
});

const auth = getAuth();

async function grantPermission() {
  const uid = process.argv[2];

  if (!uid) {
    throw new Error("Please provide the Firebase user UID.");
  }

  const user = await auth.getUser(uid);

  if (user.disabled) {
    throw new Error("This user account is disabled.");
  }

  const existingClaims = user.customClaims || {};

  await auth.setCustomUserClaims(uid, {
    ...existingClaims,
    promotionStaff: true,
  });

  const updatedUser = await auth.getUser(uid);

  console.log("--------------------------------");
  console.log("Permission granted successfully");
  console.log("Email:", updatedUser.email);
  console.log("UID:", updatedUser.uid);
  console.log("Claims:", updatedUser.customClaims);
  console.log("--------------------------------");
}

grantPermission().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});