import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportFallback, ReportScreen } from "@/components/report/report-screen";

export const metadata: Metadata = { title: "Отзыв" };

export default function ReportPage() {
  return (
    <Suspense fallback={<ReportFallback />}>
      <ReportScreen />
    </Suspense>
  );
}
