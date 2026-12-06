import { getServiceCategories } from "@/lib/admin-data";
import PromotionsView from "./promotions-view";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function PromotionsPage() {

  // Retrieve the existing Firestore service catalogue
  const categories = (await getServiceCategories()) || [];

  // Development diagnostics
  console.log(
    "[Promotions] Categories loaded:",
    categories.length
  );

  console.log(
    "[Promotions] Services loaded:",
    categories.reduce(
      (total, category) =>
        total + (category.services?.length || 0),
      0
    )
  );

  return (
    <PromotionsView
      initialCategories={categories}
    />
  );
}