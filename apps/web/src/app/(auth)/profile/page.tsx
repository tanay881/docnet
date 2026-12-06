import type { Metadata } from "next";
import PatientProfile from "@/features/patients/patient-profile";

export const metadata: Metadata = {
  title: "Patient dashboard | DocNet",
  description:
    "Manage your DocNet account details and doctor appointment requests.",
};

export default function ProfilePage() {
  return <PatientProfile />;
}
