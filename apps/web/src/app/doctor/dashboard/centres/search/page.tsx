import type { Metadata } from "next";
import DoctorDashboard from "@/features/doctors/doctor-dashboard";

export const metadata: Metadata = {
  title: "Search centres | DocNet Doctor",
  description: "Search diagnostic centres and send a connection request.",
};

export default function DoctorCentreSearchPage() {
  return <DoctorDashboard section="centres" associationView="search" />;
}
