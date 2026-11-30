import type { Metadata } from "next";
import PartnerDashboard from "../../../partner-dashboard";

export const metadata: Metadata = {
  title: "Edit doctor | DocNet Partner",
  description: "Edit a doctor listing for your diagnostic centre.",
};

export default async function EditPartnerDoctorPage({
  params,
}: {
  params: Promise<{ doctorId: string }>;
}) {
  const { doctorId } = await params;
  return <PartnerDashboard section="doctor-form" doctorId={doctorId} />;
}
