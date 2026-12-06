import type { Metadata } from "next";
import DoctorDashboard from "@/features/doctors/doctor-dashboard";

export const metadata: Metadata = {
  title: "Incoming centre requests | DocNet Doctor",
  description: "Review diagnostic centre invitations and proposals.",
};

export default function DoctorIncomingCentreRequestsPage() {
  return <DoctorDashboard section="centres" associationView="incoming" />;
}
