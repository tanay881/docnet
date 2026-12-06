import type { Metadata } from "next";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Appointments | DocNet Partner",
  description: "Review patient appointment requests for your centre.",
};

export default function PartnerBookingsPage() {
  return <PartnerDashboard section="bookings" />;
}
