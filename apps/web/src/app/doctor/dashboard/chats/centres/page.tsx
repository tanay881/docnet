import type { Metadata } from "next";
import DoctorDashboard from "@/features/doctors/doctor-dashboard";

export const metadata: Metadata = {
  title: "Centre chats | DocNet Doctor",
  description: "Message your connected diagnostic centres.",
};

export default function DoctorCentreChatsPage() {
  return <DoctorDashboard section="chats" chatView="centres" />;
}
