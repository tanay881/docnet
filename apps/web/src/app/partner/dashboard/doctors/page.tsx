import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Active doctors | DocNet Partner",
  description: "View doctors actively associated with your diagnostic centre.",
};

export default function PartnerDoctorsPage() {
  return <PartnerDashboard section="doctors" />;
}
