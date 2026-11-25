import type { Metadata } from "next";
import { Downloads } from "@/components/download/downloads";

export const metadata: Metadata = { title: "Скачать" };

export default function DownloadPage() {
  return <Downloads />;
}
