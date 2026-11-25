import type { Metadata } from "next";
import { Suspense } from "react";
import { TripPage, TripPageFallback } from "@/components/trip/trip-page";

export const metadata: Metadata = { title: "Поездка" };

export default function Page() {
  // useSearchParams needs the boundary in a static export.
  return (
    <Suspense fallback={<TripPageFallback />}>
      <TripPage />
    </Suspense>
  );
}
