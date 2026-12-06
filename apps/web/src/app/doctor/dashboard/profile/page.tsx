import type { Metadata } from "next";
import DoctorDashboard from "@/features/doctors/doctor-dashboard";

export const metadata: Metadata = {
  title: "Professional profile | DocNet",
  description: "Manage your professional doctor profile and review status.",
};

export default function DoctorProfileDashboardPage() {
  return <DoctorDashboard section="profile" />;
}
