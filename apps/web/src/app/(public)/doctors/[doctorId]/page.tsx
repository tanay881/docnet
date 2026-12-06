import type { Metadata } from "next";
import { Suspense } from "react";
import DoctorProfile from "@/features/doctors/doctor-profile";

export const metadata: Metadata = {
  title: "Doctor profile | DocNet",
  description:
    "View a doctor's qualifications, experience, consultation fees, and participating diagnostic centres.",
};

type DoctorPageProps = {
  params: Promise<{ doctorId: string }>;
};

export default function DoctorPage({ params }: DoctorPageProps) {
  return (
    <Suspense
      fallback={
        <main className="doctor-profile-page">
          <div className="doctor-profile-content">
            <p className="profile-status" role="status">
              Loading doctor profile…
            </p>
          </div>
        </main>
      }
    >
      <DoctorProfile params={params} />
    </Suspense>
  );
}
