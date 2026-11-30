import type { Metadata } from "next";
import PartnerDashboard from "./partner-dashboard";

export const metadata: Metadata = {
  title: "Partner dashboard | DocNet",
  description: "Manage your diagnostic centre listing on DocNet.",
};

export default function PartnerDashboardPage() {
  return <PartnerDashboard />;
}
