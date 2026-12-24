import type { Metadata } from "next";
import { ApprovalsBoard } from "@/components/admin/ApprovalsBoard";
import { ConsultantImport } from "@/components/admin/ConsultantImport";
import { WaitingConsultants } from "@/components/admin/RosterActions";
import { getAccountsByRole } from "@/lib/accounts/admin";
import { requireAdmin } from "@/lib/admin/auth";
import { getRoster } from "@/lib/admin/roster";

export const metadata: Metadata = { title: "Consultants" };

export default async function ConsultantsPage() {
  const session = await requireAdmin();
  const [rows, roster] = await Promise.all([getAccountsByRole(session, "consultant").catch(() => null), getRoster(session)]);
  const waiting = (roster ?? [])
    .filter((t) => !t.account_id)
    .map((t) => ({ id: t.id, name: t.full_name, city: t.city, photo: t.photo_path, email: t.email }));
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-serif text-4xl tracking-tight">Consultants</h1>
      <p className="mt-2 text-grey-600">
        Every consultant: those who signed up and those Axon Arbor added. Publish or approve profiles, ask for changes, edit details and handle removal requests.
      </p>
      <ConsultantImport />
      <WaitingConsultants people={waiting} />
      {rows ? (
        <ApprovalsBoard rows={rows} role="consultant" />
      ) : (
        <p className="mt-8 border-l-4 border-amber bg-paper px-5 py-4 text-grey-700">Couldn’t load the accounts. Please refresh the page.</p>
      )}
    </div>
  );
}
