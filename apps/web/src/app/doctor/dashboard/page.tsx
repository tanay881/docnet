import type { Metadata } from "next";
import DoctorDashboard from "./doctor-dashboard";

export const metadata: Metadata = {
  title: "Doctor profile dashboard | DocNet",
  description: "Manage your professional doctor profile and review status.",
};

export default function DoctorDashboardPage() {
  return <DoctorDashboard />;
}
