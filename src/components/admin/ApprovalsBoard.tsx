"use client";

/* eslint-disable @next/next/no-img-element -- consultant photos uploaded at runtime */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import {
  addAccount,
  deleteAccount,
  openConsultantAttachment,
  resetAccountPassword,
  setAccountManager,
  setConsultantRating,
  reviewCompany,
  resendInvite,
  reviewProfile,
  setAccountSuspended,
} from "@/app/admin/approval-actions";
import { ATTACHMENT_KINDS } from "@/lib/accounts/attachments";
import type { AdminAccountRow } from "@/lib/accounts/admin";
import type { ProfileStatus } from "@/lib/accounts/data";
import { DEFAULT_ACCOUNT_MANAGER } from "@/lib/phase2/options";
import { MIN_RATING } from "@/lib/requests/match";
import { initials } from "@/components/sections/PersonCard";
import { csvCell } from "@/lib/csv";
import { AdminButton, ConfirmDialog, formatDate, Toast } from "./ui";

type Tab = "review" | "active" | "waiting" | "all";

const TABS: Record<"consultant" | "company", { value: Tab; label: string }[]> = {
  consultant: [
    { value: "review", label: "To review" },
    { value: "active", label: "Live" },
    { value: "waiting", label: "Not submitted yet" },
    { value: "all", label: "All" },
  ],
  company: [
    { value: "review", label: "To review" },
    { value: "active", label: "Approved" },
    { value: "all", label: "All" },
  ],
};

function inTab(r: AdminAccountRow, tab: Tab) {
  if (tab === "all") return true;
  if (tab === "review") return needsReview(r);
  const ps = r.consultant?.profile_status;
  if (tab === "active") return r.status !== "suspended" && (r.role === "company" ? r.status === "approved" : ps === "live");
  return r.role === "consultant" && (ps === "draft" || ps === "changes_requested");
}

const PROFILE_LABEL: Record<ProfileStatus, string> = {
  draft: "Not submitted",
  pending: "Waiting for approval",
  live: "Live",
  changes_requested: "Changes requested",
  removal_requested: "Removal requested",
  removed: "Removed",
};
const ACCOUNT_LABEL = { pending: "Waiting for approval", approved: "Approved", rejected: "Rejected", suspended: "Paused" };

type Pending =
  | { kind: "company"; row: AdminAccountRow; decision: "approve" | "reject" }
  | { kind: "profile"; row: AdminAccountRow; decision: "approve" | "changes" | "remove" | "keep" }
  | { kind: "suspend"; row: AdminAccountRow; suspended: boolean }
  | { kind: "reset"; row: AdminAccountRow }
  | { kind: "delete"; row: AdminAccountRow }
  | { kind: "manager"; row: AdminAccountRow }
  | { kind: "invite"; row: AdminAccountRow };

type Column = { key: string; get: (r: AdminAccountRow) => unknown };

/** Spreadsheet columns; consultant ones match the Excel template. Admins choose which to download. */
const CSV_COLUMNS: Record<"consultant" | "company", Column[]> = {
  consultant: [
    { key: "full_name", get: (r) => r.consultant?.full_name },
    { key: "email", get: (r) => r.email },
    { key: "phone", get: (r) => r.consultant?.phone },
    { key: "city", get: (r) => r.consultant?.city },
    { key: "expertise_1", get: (r) => r.consultant?.expertise[0] },
    { key: "expertise_2", get: (r) => r.consultant?.expertise[1] },
    { key: "expertise_3", get: (r) => r.consultant?.expertise.slice(2).join("; ") }, // and any beyond, so an export imports back whole
    { key: "years_experience", get: (r) => r.consultant?.years_experience },
    { key: "industries", get: (r) => r.consultant?.industries },
    { key: "delivery_mode", get: (r) => r.consultant?.delivery_mode },
    { key: "languages", get: (r) => r.consultant?.languages },
    { key: "bio", get: (r) => r.consultant?.bio },
    { key: "linkedin_url", get: (r) => r.consultant?.linkedin_url },
    { key: "certifications", get: (r) => r.consultant?.certifications },
    { key: "notable_clients", get: (r) => r.consultant?.notable_clients },
    { key: "day_rate_band", get: (r) => r.consultant?.day_rate_band },
    { key: "availability", get: (r) => r.consultant?.availability },
    { key: "photo", get: (r) => r.consultant?.photo_url },
    { key: "rating", get: (r) => r.consultant?.rating },
    { key: "consent", get: (r) => (r.consultant?.consent ? "Yes" : "No") },
    { key: "profile_status", get: (r) => r.consultant?.profile_status },
    { key: "account_status", get: (r) => r.status },
    { key: "signed_up", get: (r) => r.created_at },
    { key: "last_sign_in", get: (r) => r.last_login_at },
  ],
  company: [
    { key: "company_name", get: (r) => r.company?.company_name },
    { key: "website", get: (r) => r.company?.website },
    { key: "industry", get: (r) => r.company?.industry },
    { key: "city", get: (r) => r.company?.city },
    { key: "employee_count", get: (r) => r.company?.employee_count },
    { key: "contact_name", get: (r) => r.company?.contact_name },
    { key: "contact_role", get: (r) => r.company?.contact_role },
    { key: "email", get: (r) => r.email },
    { key: "email_confirmed", get: (r) => (r.company?.email_confirmed_at ? "Yes" : "No") },
    { key: "phone", get: (r) => r.company?.phone },
    { key: "email_domain", get: (r) => r.company?.email_domain },
    { key: "account_manager", get: (r) => r.company?.account_manager },
    { key: "account_status", get: (r) => r.status },
    { key: "signed_up", get: (r) => r.created_at },
    { key: "last_sign_in", get: (r) => r.last_login_at },
  ],
};

const columnLabel = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function toCsv(rows: AdminAccountRow[], columns: Column[]) {
  const lines = rows.map((r) => columns.map((c) => csvCell(c.get(r))).join(","));
  return [columns.map((c) => c.key).join(","), ...lines].join("\n");
}

const needsReview = (r: AdminAccountRow) =>
  (r.role === "company" && r.status === "pending") ||
  (r.role === "consultant" && (r.consultant?.profile_status === "pending" || r.consultant?.profile_status === "removal_requested"));

function name(r: AdminAccountRow) {
  return r.role === "consultant" ? (r.consultant?.full_name ?? r.email) : (r.company?.company_name ?? r.email);
}

function statusLabel(r: AdminAccountRow) {
  if (r.status === "suspended") return "Paused";
  if (r.role === "consultant") return r.consultant ? PROFILE_LABEL[r.consultant.profile_status] : "—";
  return ACCOUNT_LABEL[r.status];
}

function Badge({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return (
    <span
      className={`inline-block px-2 py-0.5 font-label text-[0.65rem] font-bold tracking-[0.08em] uppercase ${
        strong ? "bg-amber text-ink" : "bg-grey-100 text-grey-700"
      }`}
    >
      {children}
    </span>
  );
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div>
      <dt className="eyebrow text-grey-500">{label}</dt>
      <dd className="mt-1 text-sm whitespace-pre-line text-ink">{value}</dd>
    </div>
  );
}

function Details({ row }: { row: AdminAccountRow }) {
  const c = row.consultant;
  const co = row.company;
  return (
    <div className="grid gap-6 md:grid-cols-[auto_1fr]">
      {c?.photo_url ? (
        <img src={c.photo_url} alt={`Photo of ${c.full_name}`} className="size-28 object-cover grayscale" />
      ) : (
        c && initials(c.full_name) && (
          <span role="img" aria-label="No photo" className="flex size-28 items-center justify-center bg-grey-100 font-serif text-4xl text-grey-600">{initials(c.full_name)}</span>
        )
      )}
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <Detail label="Email" value={<a href={`mailto:${row.email}`} className="underline decoration-amber">{row.email}</a>} />
        <Detail label="Signed up" value={formatDate(row.created_at)} />
        <Detail label="Last sign-in" value={row.last_login_at ? formatDate(row.last_login_at) : "Never"} />
        {c && (
          <>
            <div className="sm:col-span-2 lg:col-span-3">
              <Rating accountId={row.id} name={c.full_name} rating={c.rating} />
            </div>
            <Detail label="Phone" value={c.phone} />
            <Detail label="City" value={c.city} />
            <Detail label="Years of experience" value={c.years_experience} />
            <Detail label="Expertise" value={c.expertise.join(", ")} />
            <Detail label="Industries" value={c.industries} />
            <Detail label="Delivery" value={c.delivery_mode} />
            <Detail label="Languages" value={c.languages} />
            <Detail label="Certifications" value={c.certifications} />
            <Detail label="Notable clients" value={c.notable_clients} />
            <Detail label="Day rate" value={c.day_rate_band} />
            <Detail label="Availability" value={c.availability} />
            <Detail
              label="LinkedIn"
              value={c.linkedin_url && <a href={c.linkedin_url} target="_blank" rel="noreferrer" className="underline decoration-amber">Open profile ↗</a>}
            />
            <Detail label="Consent to share" value={c.consent ? "Yes" : "No"} />
            <div className="sm:col-span-2 lg:col-span-3">
              <Detail label="Bio" value={c.bio} />
            </div>
            <Detail label="Last note to consultant" value={c.review_note} />
            {(c.attachments ?? []).length > 0 && (
              <div className="sm:col-span-2 lg:col-span-3">
                <Files accountId={row.id} attachments={c.attachments ?? []} />
              </div>
            )}
          </>
        )}
        {co && (
          <>
            <Detail label="Contact" value={[co.contact_name, co.contact_role].filter(Boolean).join(", ")} />
            <Detail label="Phone" value={co.phone} />
            <Detail label="Email domain" value={co.email_domain} />
            <Detail label="Email confirmed" value={co.email_confirmed_at ? formatDate(co.email_confirmed_at) : "Not yet"} />
            <Detail
              label="Website"
              value={co.website && <a href={co.website} target="_blank" rel="noreferrer" className="underline decoration-amber">{co.website} ↗</a>}
            />
            <Detail label="Industry" value={co.industry} />
            <Detail label="Head office" value={co.city} />
            <Detail label="Employees" value={co.employee_count} />
            <Detail label="Account manager" value={co.account_manager ?? "Not assigned"} />
            <Detail label="Decision note" value={row.review_note} />
          </>
        )}
      </dl>
    </div>
  );
}

const RATINGS = Array.from({ length: 41 }, (_, i) => (5 - i / 10).toFixed(1));

/** Axon Arbor's own rating out of 5: what the shortlist is based on (Richa, 10 Dec). */
function Rating({ accountId, name, rating }: { accountId: string; name: string; rating: number | null | undefined }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (rating === undefined) return null; // the 20261211 migration hasn't run
  async function save(value: string) {
    setBusy(true);
    setMessage(null);
    const result = await setConsultantRating(accountId, value ? Number(value) : null).catch(() => ({ ok: false as const, error: "Couldn’t reach the server." }));
    setBusy(false);
    setMessage(result.ok ? "Saved" : result.error);
    if (result.ok) router.refresh();
  }
  return (
    <label className="block max-w-md">
      <span className="eyebrow text-grey-500">Axon Arbor rating</span>
      <span className="mt-1 flex items-center gap-3">
        <select
          aria-label={`Rating for ${name}`}
          value={rating === null ? "" : Number(rating).toFixed(1)}
          disabled={busy}
          onChange={(e) => save(e.target.value)}
          className="border border-grey-300 bg-paper px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
        >
          <option value="">Not rated</option>
          {RATINGS.map((r) => (
            <option key={r} value={r}>
              {r} / 5
            </option>
          ))}
        </select>
        {message && <span role="status" className="text-sm text-grey-600">{message}</span>}
      </span>
      <span className="mt-1 block text-xs text-grey-500">
        Your score for seniority, expertise and testimonials. Only consultants rated {MIN_RATING} or above are suggested to companies.
      </span>
    </label>
  );
}

/** The consultant's CV, certificates, samples and testimonials, opened through short-lived links. */
function Files({ accountId, attachments }: { accountId: string; attachments: NonNullable<NonNullable<AdminAccountRow["consultant"]>["attachments"]> }) {
  const [error, setError] = useState<string | null>(null);
  async function open(id: string) {
    setError(null);
    const result = await openConsultantAttachment(accountId, id).catch(() => ({ ok: false as const, error: "Couldn’t reach the server." }));
    if (result.ok) window.open(result.url, "_blank", "noopener");
    else setError(result.error);
  }
  return (
    <div>
      <dt className="eyebrow text-grey-500">Files and links</dt>
      <dd className="mt-2 grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        {ATTACHMENT_KINDS.map((spec) => {
          const mine = attachments.filter((x) => x.kind === spec.kind);
          if (!mine.length) return null;
          return (
            <div key={spec.kind}>
              <p className="text-xs font-semibold text-grey-700">{spec.label}</p>
              <ul className="mt-1 space-y-1">
                {mine.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => open(x.id)} className="max-w-full truncate text-left text-sm underline decoration-amber">
                      {x.name} ↗
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {error && <p role="alert" className="text-sm text-ink sm:col-span-2 lg:col-span-4">{error}</p>}
      </dd>
    </div>
  );
}

export function ApprovalsBoard({ rows, role }: { rows: AdminAccountRow[]; role: "consultant" | "company" }) {
  const tabs = TABS[role];
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("review");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<"all" | "team" | "self">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "info" | "error" } | null>(null);
  const [tempPassword, setTempPassword] = useState<{ email: string; password: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [newAccount, setNewAccount] = useState({ name: "", email: "", companyName: "" });
  const [exporting, setExporting] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(CSV_COLUMNS[role].map((c) => c.key)));

  const counts = Object.fromEntries(tabs.map((t) => [t.value, rows.filter((r) => inTab(r, t.value)).length])) as Record<Tab, number>;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (!inTab(r, tab)) return false;
      if (source !== "all" && r.added_by_team !== (source === "team")) return false;
      if (!q) return true;
      return [r.email, name(r), r.consultant?.city, r.company?.industry, r.company?.contact_name, ...(r.consultant?.expertise ?? [])].some((v) => v?.toLowerCase().includes(q));
    });
  }, [rows, tab, query, source]);

  function ask(p: Pending, initialNote = "") {
    setNote(initialNote);
    setDialogError(null);
    setPending(p);
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    const p = pending;
    const run = () =>
      p.kind === "company"
        ? reviewCompany(p.row.id, p.decision, note)
        : p.kind === "profile"
          ? reviewProfile(p.row.id, p.decision, note)
          : p.kind === "suspend"
            ? setAccountSuspended(p.row.id, p.suspended)
            : p.kind === "delete"
              ? deleteAccount(p.row.id)
              : p.kind === "manager"
                ? setAccountManager(p.row.id, note)
                : p.kind === "invite"
                  ? resendInvite(p.row.id)
                  : resetAccountPassword(p.row.id);
    const result = await run().catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Please try again." }));
    setBusy(false);
    if (!result.ok) {
      setDialogError(result.error);
      return;
    } else {
      setPending(null);
      if (p.kind === "reset" && result.password) setTempPassword({ email: p.row.email, password: result.password });
      else setToast({ message: "Saved", tone: "info" });
      router.refresh();
    }
    setTimeout(() => setToast(null), 3000);
  }

  const dialog = pending && describe(pending);

  async function add() {
    setBusy(true);
    const result = await addAccount({ role, ...newAccount }).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Please try again." }));
    setBusy(false);
    if (!result.ok) {
      setDialogError(result.error);
      return;
    }
    setAdding(false);
    if (result.password) setTempPassword({ email: newAccount.email.trim().toLowerCase(), password: result.password });
    setNewAccount({ name: "", email: "", companyName: "" });
    router.refresh();
  }

  function download() {
    const columns = CSV_COLUMNS[role].filter((c) => chosen.has(c.key));
    if (columns.length === 0) return;
    setExporting(false);
    const blob = new Blob(["﻿" + toCsv(visible, columns)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `axon-arbor-${role === "consultant" ? "consultants" : "companies"}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label={role === "consultant" ? "Filter consultants" : "Filter companies"} className="flex max-w-full overflow-x-auto border border-grey-200 bg-paper">
          {tabs.map((t) => (
            <button
              key={t.value}
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => setTab(t.value)}
              className={`flex shrink-0 items-center gap-2 px-4 py-2 text-sm whitespace-nowrap ${tab === t.value ? "bg-ink text-paper" : "text-grey-700 hover:bg-grey-100"}`}
            >
              {t.label}
              <span className={`text-xs ${tab === t.value ? "text-grey-300" : "text-grey-500"}`}>{counts[t.value]}</span>
            </button>
          ))}
        </div>
        {role === "consultant" && (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-grey-600">Show</span>
            <select
              value={source}
              onChange={(e) => setSource(e.target.value as typeof source)}
              aria-label="Who added them"
              className="border border-grey-200 bg-paper px-3 py-2 text-sm focus:border-ink focus:outline-none"
            >
              <option value="all">All consultants</option>
              <option value="team">Added by Axon Arbor</option>
              <option value="self">Signed up themselves</option>
            </select>
          </label>
        )}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={role === "consultant" ? "Search name, email, expertise, city…" : "Search company, contact, email, industry…"}
          aria-label="Search accounts"
          className="min-w-56 flex-1 border border-grey-200 bg-paper px-4 py-2 text-sm focus:border-ink focus:outline-none"
        />
        <AdminButton size="sm" onClick={() => setExporting(true)} disabled={visible.length === 0}>
          Download CSV
        </AdminButton>
        <AdminButton variant="dark" size="sm" onClick={() => {
            setDialogError(null);
            setAdding(true);
          }}
        >
          {role === "consultant" ? "Add consultant" : "Add company"}
        </AdminButton>
      </div>

      {visible.length === 0 ? (
        <div className="mt-6 border border-dashed border-grey-300 bg-paper px-6 py-16 text-center text-grey-600">
          {tab === "review"
            ? role === "consultant"
              ? "No profiles waiting. Submitted profiles and removal requests will appear here."
              : "No companies waiting. New registrations will appear here."
            : "Nothing here yet."}
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {visible.map((r) => {
            const open = openId === r.id;
            const ps = r.consultant?.profile_status;
            return (
              <li key={r.id} className="border border-grey-200 bg-paper">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : r.id)}
                  aria-expanded={open}
                  className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 text-left hover:bg-grey-50"
                >
                  <span className="min-w-0 flex-1 basis-full sm:basis-0">
                    <span className="block truncate font-medium">{name(r)}</span>
                    <span className="block truncate text-sm text-grey-500">
                      {r.role === "consultant" ? (r.consultant?.expertise.slice(0, 2).join(", ") || "No expertise yet") : (r.company?.contact_name ?? "")} · {r.email}
                    </span>
                  </span>
                  <Badge strong={needsReview(r)}>{statusLabel(r)}</Badge>
                  <span className="text-sm text-grey-500">{formatDate(r.created_at)}</span>
                  <span aria-hidden="true" className="text-grey-400">
                    {open ? "−" : "+"}
                  </span>
                </button>
                {open && (
                  <div className="border-t border-grey-200 px-5 py-6">
                    <Details row={r} />
                    <div className="mt-6 flex flex-wrap gap-2 border-t border-grey-100 pt-5">
                      {r.role === "company" && r.status === "pending" && (
                        <>
                          <AdminButton variant="primary" size="sm" onClick={() => ask({ kind: "company", row: r, decision: "approve" })}>
                            Approve company
                          </AdminButton>
                          <AdminButton size="sm" onClick={() => ask({ kind: "company", row: r, decision: "reject" })}>
                            Reject
                          </AdminButton>
                        </>
                      )}
                      {r.role === "company" && r.status === "rejected" && (
                        <AdminButton size="sm" onClick={() => ask({ kind: "company", row: r, decision: "approve" })}>
                          Approve after all
                        </AdminButton>
                      )}
                      {ps === "pending" && (
                        <>
                          <AdminButton variant="primary" size="sm" onClick={() => ask({ kind: "profile", row: r, decision: "approve" })}>
                            {r.added_by_team && !r.last_login_at ? "Publish" : "Approve profile"}
                          </AdminButton>
                          <AdminButton size="sm" onClick={() => ask({ kind: "profile", row: r, decision: "changes" })}>
                            Ask for changes
                          </AdminButton>
                        </>
                      )}
                      {ps === "removal_requested" && (
                        <>
                          <AdminButton variant="primary" size="sm" onClick={() => ask({ kind: "profile", row: r, decision: "remove" })}>
                            Remove profile
                          </AdminButton>
                          <AdminButton size="sm" onClick={() => ask({ kind: "profile", row: r, decision: "keep" })}>
                            Keep it live
                          </AdminButton>
                        </>
                      )}
                      {ps === "live" && (
                        <AdminButton size="sm" onClick={() => ask({ kind: "profile", row: r, decision: "remove" })}>
                          Take profile down
                        </AdminButton>
                      )}
                      {ps === "live" && !r.last_login_at && (
                        <AdminButton size="sm" onClick={() => ask({ kind: "invite", row: r })}>
                          Resend invite
                        </AdminButton>
                      )}
                      {r.role === "company" && (
                        <AdminButton size="sm" onClick={() => ask({ kind: "manager", row: r }, r.company?.account_manager ?? "")}>
                          {r.company?.account_manager ? "Change account manager" : "Assign account manager"}
                        </AdminButton>
                      )}
                      {r.role === "consultant" && (
                        <Link
                          href={`/admin/consultants/${r.id}`}
                          className="inline-flex items-center justify-center gap-2 border border-grey-300 bg-paper px-3 py-2 font-label text-[0.65rem] font-semibold tracking-[0.12em] text-ink uppercase transition-colors hover:border-ink"
                        >
                          Edit details
                        </Link>
                      )}
                      <span className="flex-1" />
                      <AdminButton variant="ghost" size="sm" onClick={() => ask({ kind: "reset", row: r })}>
                        Reset password
                      </AdminButton>
                      {(r.status === "approved" || r.status === "suspended") && (
                        <AdminButton variant="ghost" size="sm" onClick={() => ask({ kind: "suspend", row: r, suspended: r.status !== "suspended" })}>
                          {r.status === "suspended" ? "Restore access" : "Pause account"}
                        </AdminButton>
                      )}
                      <AdminButton variant="ghost" size="sm" onClick={() => ask({ kind: "delete", row: r })}>
                        Delete account
                      </AdminButton>
                    </div>
                    <ActionGuide role={r.role} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(pending)}
        title={dialog?.title ?? ""}
        confirmLabel={dialog?.confirm ?? "Confirm"}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
        busy={busy}
      >
        <p>{dialog?.body}</p>
        {pending && dialogError && (
          <p role="alert" className="mt-3 border-l-4 border-amber bg-grey-50 px-3 py-2 text-sm text-ink">
            {dialogError}
          </p>
        )}
        {dialog?.note && (
          <label className="mt-4 block">
            <span className="eyebrow text-grey-600">{dialog.note}</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              className="mt-2 block w-full border border-grey-300 px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
            />
          </label>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={adding}
        title={role === "consultant" ? "Add a consultant" : "Add a company"}
        confirmLabel="Add"
        onConfirm={add}
        onCancel={() => setAdding(false)}
        busy={busy}
      >
        <p>
          {role === "consultant"
            ? "They’ll get an account with a draft profile to complete and submit."
            : "The company is approved straight away, as you’re adding it yourself."}{" "}
          You’ll get a temporary password to send them.
        </p>
        {dialogError && (
          <p role="alert" className="mt-3 border-l-4 border-amber bg-grey-50 px-3 py-2 text-sm text-ink">
            {dialogError}
          </p>
        )}
        <div className="mt-4 space-y-3">
          {role === "company" && (
            <label className="block">
              <span className="eyebrow text-grey-600">Company name</span>
              <input
                name="add_company_name"
                value={newAccount.companyName}
                onChange={(e) => setNewAccount({ ...newAccount, companyName: e.target.value })}
                className="mt-2 block w-full border border-grey-300 px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
              />
            </label>
          )}
          <label className="block">
            <span className="eyebrow text-grey-600">{role === "consultant" ? "Full name" : "Contact name"}</span>
            <input
              name="add_name"
              value={newAccount.name}
              onChange={(e) => setNewAccount({ ...newAccount, name: e.target.value })}
              className="mt-2 block w-full border border-grey-300 px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="eyebrow text-grey-600">Email</span>
            <input
              name="add_email"
              type="email"
              value={newAccount.email}
              onChange={(e) => setNewAccount({ ...newAccount, email: e.target.value })}
              className="mt-2 block w-full border border-grey-300 px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none"
            />
          </label>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={exporting}
        title="Download CSV"
        confirmLabel="Download"
        onConfirm={download}
        onCancel={() => setExporting(false)}
      >
        <p>
          Choose the columns to include. The file has the {visible.length} {visible.length === 1 ? "row" : "rows"} shown in the list.
        </p>
        <div className="mt-3 flex gap-4 text-sm">
          <button type="button" className="underline decoration-amber" onClick={() => setChosen(new Set(CSV_COLUMNS[role].map((c) => c.key)))}>
            Select all
          </button>
          <button type="button" className="underline decoration-amber" onClick={() => setChosen(new Set())}>
            Clear
          </button>
        </div>
        <fieldset className="mt-3 grid max-h-72 gap-x-4 gap-y-2 overflow-y-auto sm:grid-cols-2">
          <legend className="sr-only">Columns</legend>
          {CSV_COLUMNS[role].map((c) => (
            <label key={c.key} className="flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                name={`col_${c.key}`}
                checked={chosen.has(c.key)}
                onChange={(e) => {
                  const next = new Set(chosen);
                  if (e.target.checked) next.add(c.key);
                  else next.delete(c.key);
                  setChosen(next);
                }}
                className="size-4 accent-black"
              />
              {columnLabel(c.key)}
            </label>
          ))}
        </fieldset>
        {chosen.size === 0 && <p className="mt-3 text-sm text-ink">Choose at least one column.</p>}
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(tempPassword)}
        title="New temporary password"
        confirmLabel="Done"
        onConfirm={() => setTempPassword(null)}
        onCancel={() => setTempPassword(null)}
      >
        <p>
          Send this to <strong className="text-ink">{tempPassword?.email}</strong>. It is shown only once; they can change it from their account page.
        </p>
        <p className="mt-4 bg-grey-100 px-4 py-3 font-mono text-lg text-ink select-all">{tempPassword?.password}</p>
      </ConfirmDialog>

      <Toast message={toast?.message ?? null} tone={toast?.tone} />
    </div>
  );
}

/** What the less obvious actions do, so pausing, taking down and deleting aren't confused. */
function ActionGuide({ role }: { role: AdminAccountRow["role"] }) {
  const items: [string, string][] = [
    ["Pause account", "Temporary: they can’t sign in until you restore access, e.g. a consultant travelling for two months. Nothing is lost."],
    ...(role === "consultant"
      ? ([
          ["Publish", "For consultants Axon Arbor added: the page goes live and they get an email with a link to set their password."],
          ["Take profile down", "Hides the profile from companies while something is fixed. They can still sign in, edit and resubmit."],
        ] as [string, string][])
      : []),
    ["Delete account", "Permanent: erases the account, profile and files. Only when someone asks for their data to be deleted."],
  ];
  return (
    <dl className="mt-4 grid gap-x-6 gap-y-2 text-xs text-grey-600 sm:grid-cols-3">
      {items.map(([term, text]) => (
        <div key={term}>
          <dt className="font-semibold text-grey-700">{term}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function describe(p: Pending): { title: string; body: string; confirm: string; note?: string } {
  const who = name(p.row);
  switch (p.kind) {
    case "company":
      return p.decision === "approve"
        ? {
            title: `Approve ${who}?`,
            body: `They’ll get full access to their company account.${p.row.company?.email_confirmed_at ? "" : " They haven’t confirmed their email address, so check it’s genuine first."}`,
            confirm: "Approve",
            note: `Account manager (${DEFAULT_ACCOUNT_MANAGER} if left blank)`,
          }
        : { title: `Reject ${who}?`, body: "They won’t be able to log in, and are told the registration wasn’t approved if they try.", confirm: "Reject", note: "Internal note (optional)" };
    case "profile":
      return {
        approve: {
          title: p.row.added_by_team && !p.row.last_login_at ? `Publish ${who}’s profile?` : `Approve ${who}’s profile?`,
          body: p.row.last_login_at
            ? "The profile goes live and can be matched to company requests."
            : "The profile goes live and can be matched to company requests. They haven’t signed in yet, so they’ll get an email that their page is live, with a link to set their password.",
          confirm: p.row.added_by_team && !p.row.last_login_at ? "Publish" : "Approve",
        },
        changes: { title: `Ask ${who} for changes`, body: "The consultant sees your note on their account page.", confirm: "Send request", note: "What needs changing?" },
        remove: p.row.consultant?.profile_status === "removal_requested"
          ? { title: `Remove ${who}’s profile?`, body: "Companies will no longer see it. The consultant keeps their account.", confirm: "Remove profile", note: "Internal note (optional)" }
          : {
          title: `Take ${who}’s profile down?`,
          body: "Companies will no longer see it. The consultant keeps their account and can sign in, edit and resubmit it.",
          confirm: "Take profile down",
          note: "Internal note (optional)",
        },
        keep: { title: `Keep ${who}’s profile live?`, body: "This declines the removal request.", confirm: "Keep live", note: "Note to the consultant (optional)" },
      }[p.decision];
    case "suspend":
      return p.suspended
        ? { title: `Pause ${who}?`, body: "They’ll be signed out and can’t sign in until you restore access.", confirm: "Pause account" }
        : { title: `Restore ${who}?`, body: "They’ll be able to sign in again, with an approved account.", confirm: "Restore access" };
    case "manager":
      return { title: `Account manager for ${who}`, body: "The company sees this name on its account page. Leave it blank to clear it.", confirm: "Save", note: "Account manager’s name" };
    case "delete":
      return {
        title: `Delete ${who} permanently?`,
        body: "This erases the account, profile and any photos. It can’t be undone. Use this when someone asks for their data to be deleted.",
        confirm: "Delete permanently",
      };
    case "invite":
      return { title: `Email ${who} again?`, body: "They get the “Your Axon Arbor page is live” email again, with a new link to set their password.", confirm: "Send email" };
    case "reset":
      return { title: `Reset ${who}’s password?`, body: "Their current password stops working. You’ll get a temporary one to send them.", confirm: "Reset password" };
  }
}
