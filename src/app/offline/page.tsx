import type { Metadata } from "next";
import { OfflinePlaceholder } from "@/components/shell/sections";

export const metadata: Metadata = { title: "Офлайн-данные" };

export default function OfflinePage() {
  return <OfflinePlaceholder />;
}
