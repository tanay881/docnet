import type { Metadata } from "next";
import DoctorDashboard from "@/features/doctors/doctor-dashboard";

export const metadata: Metadata = {
  title: "Centre associations | DocNet Doctor",
  description: "Manage your diagnostic centre associations and proposals.",
};

export default function DoctorCentreAssociationsPage() {
  return <DoctorDashboard section="centres" />;
}
