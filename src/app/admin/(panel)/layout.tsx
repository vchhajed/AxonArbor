import { AdminShell } from "@/components/admin/AdminShell";
import { SetupNotice } from "@/components/admin/SetupNotice";
import { contentPages, type ContentKey } from "@/content/registry";
import { countPendingApprovals } from "@/lib/accounts/admin";
import { requireAdmin } from "@/lib/admin/auth";
import { countNewSubmissions, getUnpublishedKeys } from "@/lib/admin/data";
import { checkSetup } from "@/lib/admin/setup";
import { countNewRequests } from "@/lib/requests/data";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdmin();
  const problem = await checkSetup();
  if (problem) return <SetupNotice problem={problem} />;
  const [unpublished, newEnquiries, pendingApprovals, newRequests] = await Promise.all([
    getUnpublishedKeys(session).catch((): ContentKey[] => []),
    countNewSubmissions(session).catch(() => 0),
    countPendingApprovals(session).catch(() => ({ consultants: 0, companies: 0 })),
    countNewRequests().catch(() => 0),
  ]);
  const changedPages = contentPages.filter((p) => unpublished.includes(p.key)).map((p) => p.title);

  return (
    <AdminShell email={session.user.name} changedPages={changedPages} newEnquiries={newEnquiries} newRequests={newRequests} pending={pendingApprovals}>
      {children}
    </AdminShell>
  );
}
