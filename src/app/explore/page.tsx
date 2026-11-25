import type { Metadata } from "next";
import { ExploreView } from "./explore-view";

export const metadata: Metadata = { title: "Места региона" };

export default function ExplorePage() {
  return <ExploreView />;
}
