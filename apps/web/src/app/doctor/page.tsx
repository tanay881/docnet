import type { Metadata } from "next";
import DoctorAccess from "@/features/doctors/doctor-access";

export const metadata: Metadata = {
  title: "Doctor portal | DocNet",
  description: "Create and manage your professional doctor profile on DocNet.",
};

export default function DoctorPortalPage() {
  return <DoctorAccess />;
}
