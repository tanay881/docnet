import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Find doctors | DocNet Partner",
  description: "Propose updated association terms for a doctor at your centre.",
};

export default function EditPartnerDoctorPage() {
  return <PartnerDashboard section="find-doctors" />;
}
