import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Patient chats | DocNet Partner",
  description: "Message patients who have appointments at your centre.",
};

export default function PartnerPatientChatsPage() {
  return <PartnerDashboard section="chat-patients" />;
}
