import { redirect } from "next/navigation";

export default function LegacyIntegrationsPage() {
  redirect("/settings/connected-systems");
}
