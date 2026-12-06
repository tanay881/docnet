import type { Metadata } from "next";
import { Suspense } from "react";
import CentreProfile from "@/features/diagnostic-centers/centre-profile";

export const metadata: Metadata = {
  title: "Diagnostic centre profile | DocNet",
  description:
    "View diagnostic centre contact details and doctors listed at this location.",
};

type CentrePageProps = {
  params: Promise<{ centreId: string }>;
};

export default function CentrePage({ params }: CentrePageProps) {
  return (
    <Suspense
      fallback={
        <main className="centre-directory-page">
          <div className="centre-directory-content">
            <p className="profile-status" role="status">
              Loading diagnostic centre…
            </p>
          </div>
        </main>
      }
    >
      <CentreProfile params={params} />
    </Suspense>
  );
}
