import "server-only";
import type { AdminSession } from "@/lib/admin/auth";
import type { AccountRole } from "./session";
import { ROSTER_TABLE } from "@/lib/admin/roster";
import { ACCOUNT_TABLES, type Account, type CompanyProfile, type ConsultantProfile } from "./data";

export type AdminAccountRow = Account & {
  consultant: ConsultantProfile | null;
  company: CompanyProfile | null;
  /** Added by the Axon Arbor team (imported or added by hand) rather than signed up themselves. */
  added_by_team: boolean;
};

const COLUMNS = "id, email, role, status, created_at, reviewed_at, review_note, last_login_at";

/** Every consultant and company account with its profile, newest first. */
export async function getAllAccounts({ supabase }: AdminSession): Promise<AdminAccountRow[]> {
  const [accounts, consultants, companies, roster] = await Promise.all([
    supabase.from(ACCOUNT_TABLES.accounts).select(COLUMNS).order("created_at", { ascending: false }),
    supabase.from(ACCOUNT_TABLES.consultants).select("*"),
    supabase.from(ACCOUNT_TABLES.companies).select("*"),
    supabase.from(ROSTER_TABLE).select("account_id").not("account_id", "is", null),
  ]);
  if (accounts.error) throw accounts.error;
  const byId = <T extends { account_id: string }>(rows: T[] | null) => new Map((rows ?? []).map((r) => [r.account_id, r]));
  const c = byId(consultants.data as ConsultantProfile[] | null);
  const co = byId(companies.data as CompanyProfile[] | null);
  const team = new Set((roster.data ?? []).map((r) => r.account_id as string));
  return (accounts.data as Account[]).map((a) => ({ ...a, consultant: c.get(a.id) ?? null, company: co.get(a.id) ?? null, added_by_team: team.has(a.id) }));
}

/** Items waiting for an admin decision: new companies, and submitted profiles or removal requests from consultants. */
export async function countPendingApprovals({ supabase }: AdminSession): Promise<{ consultants: number; companies: number }> {
  const [companies, profiles] = await Promise.all([
    supabase.from(ACCOUNT_TABLES.accounts).select("id", { count: "exact", head: true }).eq("role", "company").eq("status", "pending"),
    supabase
      .from(ACCOUNT_TABLES.consultants)
      .select("account_id", { count: "exact", head: true })
      .in("profile_status", ["pending", "removal_requested"]),
  ]);
  return { consultants: profiles.count ?? 0, companies: companies.count ?? 0 };
}

export async function getAccountsByRole(session: AdminSession, role: AccountRole): Promise<AdminAccountRow[]> {
  return (await getAllAccounts(session)).filter((a) => a.role === role);
}
