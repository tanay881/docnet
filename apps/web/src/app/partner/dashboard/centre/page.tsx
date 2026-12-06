import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Centre profile | DocNet",
  description: "Manage your diagnostic centre profile on DocNet.",
};

export default function PartnerCentreProfilePage() {
  return <PartnerDashboard section="centre" />;
}
