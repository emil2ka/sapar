import type { Metadata } from "next";
import { RelayScreen } from "@/components/relay/relay-screen";

export const metadata: Metadata = { title: "Эстафета" };

export default function RelayPage() {
  return <RelayScreen />;
}
