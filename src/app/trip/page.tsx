import type { Metadata } from "next";
import { TripPlaceholder } from "@/components/shell/sections";

export const metadata: Metadata = { title: "Поездка" };

export default function TripPage() {
  return <TripPlaceholder />;
}
