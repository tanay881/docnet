import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Manage diagnostic services | DocNet Partner",
  description: "Manage diagnostic services for your centre.",
};

export default function PartnerServicesPage() {
  return <PartnerDashboard section="services" />;
}
