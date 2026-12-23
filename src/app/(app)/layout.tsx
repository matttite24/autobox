import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { AppShell } from "@/components/app-shell";
import { SetupDialog } from "@/components/onboarding/setup-dialog";
import { RequireOrg } from "@/components/onboarding/require-org";
import { cookies } from "next/headers";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";

  return (
    <RequireOrg>
      <SidebarProvider defaultOpen={defaultOpen}>
        <AppSidebar />
        <AppShell>{children}</AppShell>
        <SetupDialog />
      </SidebarProvider>
    </RequireOrg>
  );
}
