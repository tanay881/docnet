import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Find doctors | DocNet Partner",
  description: "Find approved DocNet doctors and propose centre association terms.",
};

export default function AddPartnerDoctorPage() {
  return <PartnerDashboard section="find-doctors" />;
}
