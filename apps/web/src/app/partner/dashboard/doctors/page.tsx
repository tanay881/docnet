import type { Metadata } from "next";
import PartnerDashboard from "../partner-dashboard";

export const metadata: Metadata = {
  title: "Manage doctors | DocNet Partner",
  description: "Manage doctor listings for your diagnostic centre.",
};

export default function PartnerDoctorsPage() {
  return <PartnerDashboard section="doctors" />;
}
