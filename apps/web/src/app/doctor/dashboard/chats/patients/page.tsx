import type { Metadata } from "next";
import DoctorDashboard from "@/features/doctors/doctor-dashboard";

export const metadata: Metadata = {
  title: "Patient chats | DocNet Doctor",
  description: "Message patients with an appointment history.",
};

export default function DoctorPatientChatsPage() {
  return <DoctorDashboard section="chats" chatView="patients" />;
}
