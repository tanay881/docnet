import type { Metadata } from "next";
import PatientProfile from "./patient-profile";

export const metadata: Metadata = {
  title: "My profile | DocNet",
  description: "View your DocNet patient account details.",
};

export default function ProfilePage() {
  return <PatientProfile />;
}
