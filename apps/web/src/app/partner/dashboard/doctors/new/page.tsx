import type { Metadata } from "next";
import PartnerDashboard from "../../partner-dashboard";

export const metadata: Metadata = {
  title: "Add doctor | DocNet Partner",
  description: "Add a doctor listing to your diagnostic centre.",
};

export default function AddPartnerDoctorPage() {
  return <PartnerDashboard section="doctor-form" />;
}
