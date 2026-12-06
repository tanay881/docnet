import type { Metadata } from "next";
import { Suspense } from "react";
import PartnerDashboard from "@/features/partners/partner-dashboard";

export const metadata: Metadata = {
  title: "Find doctors | DocNet Partner",
  description: "Find approved DocNet doctors and propose centre association terms.",
};

export default function FindPartnerDoctorsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<PartnerDashboard section="find-doctors" />}>
      {searchParams.then(({ q }) => (
        <PartnerDashboard
          initialDoctorQuery={typeof q === "string" ? q : ""}
          section="find-doctors"
        />
      ))}
    </Suspense>
  );
}
