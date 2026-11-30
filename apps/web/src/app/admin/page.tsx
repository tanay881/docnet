import type { Metadata } from "next";
import AdminConsole from "./admin-console";

export const metadata: Metadata = {
  title: "Super admin | DocNet",
  description: "Review diagnostic centre partner submissions on DocNet.",
};

export default function AdminPage() {
  return <AdminConsole />;
}
