import type { Metadata } from "next";
import Playground from "./playground";

export const metadata: Metadata = {
  title: "Embedded playground",
  robots: { index: false },
};

export default function EmbedPage() {
  return <Playground />;
}
