import type { Metadata } from "next";
import { PlanResults } from "@/components/planner/plan-results";

export const metadata: Metadata = { title: "Маршруты" };

export default function PlanResultsPage() {
  return <PlanResults />;
}
