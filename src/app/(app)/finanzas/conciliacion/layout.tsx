import { RequireManager } from "@/components/auth/require-manager";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <RequireManager>{children}</RequireManager>;
}
