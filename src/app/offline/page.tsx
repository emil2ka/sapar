import type { Metadata } from "next";
import { OfflineScreen } from "@/components/offline-ai/offline-screen";

export const metadata: Metadata = { title: "Офлайн-данные" };

export default function OfflinePage() {
  return <OfflineScreen />;
}
