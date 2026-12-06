import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Incoming doctor requests | DocNet Partner",
  description: "Review doctor requests to join your diagnostic centre.",
};

export default function PartnerDoctorRequestsPage() {
  return <PartnerDashboard section="incoming-requests" />;
}
