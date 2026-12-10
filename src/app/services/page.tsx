import { redirect } from "next/navigation";

/** Compatibility bookmark: Wallet is the canonical resident service workspace. */
export default function LegacyServicePage() { redirect("/wallet?section=utilities"); }
