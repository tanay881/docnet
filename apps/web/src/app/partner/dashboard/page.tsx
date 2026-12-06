import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Centre dashboard | DocNet",
  description: "Review your centre's doctors, services, and requests.",
};

export default function PartnerDashboardPage() {
  return <PartnerDashboard />;
}
