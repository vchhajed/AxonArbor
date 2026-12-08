import type { Metadata } from "next";
import { RequestsBoard } from "@/components/admin/RequestsBoard";
import { requireAdmin } from "@/lib/admin/auth";
import { getAdminRequests } from "@/lib/requests/admin";

export const metadata: Metadata = { title: "Requests" };

export default async function RequestsPage() {
  const session = await requireAdmin();
  const data = await getAdminRequests(session).catch(() => undefined);
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-serif text-4xl tracking-tight">Requests</h1>
      <p className="mt-2 text-grey-600">
        What companies have asked for, with the platform’s suggested top 3. Call the company, recommend one consultant, and arrange the introduction.
      </p>
      {data === null ? (
        <p className="mt-8 border-l-4 border-amber bg-paper px-5 py-4 text-grey-700">
          Requests aren’t switched on yet: run the <code>20261208000000_axon_arbor_requests.sql</code> migration in Supabase.
        </p>
      ) : data ? (
        <RequestsBoard rows={data.rows} consultants={data.consultants} live={data.live} />
      ) : (
        <p className="mt-8 border-l-4 border-amber bg-paper px-5 py-4 text-grey-700">Couldn’t load the requests. Please refresh the page.</p>
      )}
    </div>
  );
}
