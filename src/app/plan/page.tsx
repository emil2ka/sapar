import type { Metadata } from "next";
import { PlannerForm } from "@/components/planner/planner-form";
import { ALMATY_INTERESTS } from "@/data/regions/almaty.catalog";

export const metadata: Metadata = { title: "Новая поездка" };

// The interest list is read here, on the server, so the catalogue itself stays out of the client bundle.
export default function PlanPage() {
  return <PlannerForm interests={ALMATY_INTERESTS} />;
}
