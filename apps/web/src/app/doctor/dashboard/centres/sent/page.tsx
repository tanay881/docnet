import type { Metadata } from "next";
import DoctorDashboard from "@/features/doctors/doctor-dashboard";

export const metadata: Metadata = {
  title: "Sent centre requests | DocNet Doctor",
  description: "Track your diagnostic centre connection requests.",
};

export default function DoctorSentCentreRequestsPage() {
  return <DoctorDashboard section="centres" associationView="sent" />;
}
