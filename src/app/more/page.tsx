import type { Metadata } from "next";
import { MoreMenu } from "@/components/shell/sections";

export const metadata: Metadata = { title: "Ещё" };

export default function MorePage() {
  return <MoreMenu />;
}
