import { Dashboard } from "@/components/Dashboard";

export default function HomePage() {
  const publicBaseUrl = process.env.PUBLIC_BASE_URL || "";
  return <Dashboard publicBaseUrl={publicBaseUrl} />;
}
