import type { Metadata } from "next";
import DoctorDashboard from "@/features/doctors/doctor-dashboard";

export const metadata: Metadata = {
  title: "Doctor dashboard | DocNet",
  description: "Review your doctor profile and diagnostic centre connections.",
};

export default function DoctorDashboardPage() {
  return <DoctorDashboard />;
}
