import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Doctor chats | DocNet Partner",
  description: "Message doctors actively connected to your centre.",
};

export default function PartnerDoctorChatsPage() {
  return <PartnerDashboard section="chat-doctors" />;
}
