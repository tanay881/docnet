import type { Metadata } from "next";
import AdminConsole from "@/features/admin/admin-console";

export const metadata: Metadata = {
  title: "Super admin | DocNet",
  description:
    "Review provider submissions and manage doctors and diagnostic centres on DocNet.",
};

export default function AdminPage() {
  return <AdminConsole />;
}
