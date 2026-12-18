import type { Metadata } from "next";
import { AddRequest } from "@/components/admin/AddRequest";
import { RequestsBoard } from "@/components/admin/RequestsBoard";
import { getAccountsByRole } from "@/lib/accounts/admin";
import { requireAdmin } from "@/lib/admin/auth";
import { getAdminRequests } from "@/lib/requests/admin";
import { aiMatchingOn } from "@/lib/requests/ai-match";

export const metadata: Metadata = { title: "Requests" };

export default async function RequestsPage() {
  const session = await requireAdmin();
  const [data, companies] = await Promise.all([getAdminRequests(session).catch(() => undefined), getAccountsByRole(session, "company").catch(() => [])]);
  const companyOptions = companies
    .filter((c) => c.status === "approved" && c.company)
    .map((c) => ({ id: c.id, name: `${c.company!.company_name} (${c.company!.contact_name})` }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-serif text-4xl tracking-tight">Requests</h1>
      <p className="mt-2 text-grey-600">
        What companies have asked for, with the platform’s suggested top 3. Call the company, recommend one consultant, and arrange the introduction.
      </p>
      <p className="mt-2 text-sm text-grey-500">
        {aiMatchingOn()
          ? "Suggestions: chosen by AI (Gemini), with the matching rules as the backup."
          : "Suggestions: the matching rules (expertise, how alike the request and profile read, rating, city, budget). AI is off."}
      </p>
      {data === null ? (
        <p className="mt-8 border-l-4 border-amber bg-paper px-5 py-4 text-grey-700">
          Requests aren’t switched on yet: run the <code>20261208000000_axon_arbor_requests.sql</code> migration in Supabase.
        </p>
      ) : data ? (
        <>
          <AddRequest companies={companyOptions} />
          <RequestsBoard rows={data.rows} consultants={data.consultants} live={data.live} tags={data.tags} />
        </>
      ) : (
        <p className="mt-8 border-l-4 border-amber bg-paper px-5 py-4 text-grey-700">Couldn’t load the requests. Please refresh the page.</p>
      )}
    </div>
  );
}
