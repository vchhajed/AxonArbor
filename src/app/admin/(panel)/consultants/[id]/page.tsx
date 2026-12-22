import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { adminSaveConsultantProfile } from "@/app/admin/approval-actions";
import { ConsultantProfileForm } from "@/components/accounts/AccountForms";
import { ACCOUNT_TABLES, type ConsultantProfile } from "@/lib/accounts/data";
import { requireAdmin } from "@/lib/admin/auth";

export const metadata: Metadata = { title: "Edit consultant" };

export default async function EditConsultantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireAdmin();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [{ data: account }, { data: profile }] = await Promise.all([
    session.supabase.from(ACCOUNT_TABLES.accounts).select("email").eq("id", id).eq("role", "consultant").maybeSingle(),
    session.supabase.from(ACCOUNT_TABLES.consultants).select("*").eq("account_id", id).maybeSingle(),
  ]);
  if (!account || !profile) notFound();
  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/admin/consultants" className="text-sm text-grey-600 underline underline-offset-4">
        Back to consultants
      </Link>
      <h1 className="mt-4 font-serif text-4xl tracking-tight">Edit {profile.full_name}</h1>
      <p className="mt-2 mb-10 text-grey-600">Changes save straight away and don’t go back for review. Live profiles must stay complete.</p>
      <ConsultantProfileForm profile={profile as ConsultantProfile} admin={{ email: account.email, save: adminSaveConsultantProfile.bind(null, id) }} />
    </div>
  );
}
