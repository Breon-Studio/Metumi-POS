import type { Metadata } from "next";
import { PosApp } from "./PosApp";

export const metadata: Metadata = { title: "POS" };

/** Static shell: the till loads its data client-side so it can open offline. */
export default function PosPage() {
  return <PosApp />;
}
