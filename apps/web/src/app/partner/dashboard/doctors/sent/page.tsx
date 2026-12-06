import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Sent doctor requests | DocNet Partner",
  description: "Track doctor invitations and proposed association terms.",
};

export default function PartnerDoctorSentPage() {
  return <PartnerDashboard section="sent-requests" />;
}
