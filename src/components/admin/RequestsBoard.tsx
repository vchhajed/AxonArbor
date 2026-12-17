"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { refreshSuggestions, updateRequest } from "@/app/admin/request-actions";
import { DEFAULT_ACCOUNT_MANAGER } from "@/lib/phase2/options";
import type { RequestStatus } from "@/lib/requests/data";
import type { AdminRequestRow, NamedConsultant } from "@/lib/requests/admin";
import { MIN_RATING, neededExpertise } from "@/lib/requests/match";
import { AdminButton, formatDate, Toast } from "./ui";

type Tab = "open" | "sourcing" | "done" | "all";

const TABS: { value: Tab; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "sourcing", label: "Needs sourcing" },
  { value: "done", label: "Closed" },
  { value: "all", label: "All" },
];

const STATUS_LABEL: Record<RequestStatus, string> = {
  new: "New",
  sourcing: "Needs sourcing",
  recommended: "Client contacted",
  meeting: "Meeting arranged",
  in_progress: "Decision pending with client",
  on_hold: "On hold",
  closed: "Closed",
  cancelled: "Cancelled by company",
};

function inTab(r: AdminRequestRow, tab: Tab) {
  if (tab === "all") return true;
  if (tab === "sourcing") return r.status === "sourcing";
  const done = r.status === "closed" || r.status === "cancelled";
  return tab === "done" ? done : !done;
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

function Editor({ row, consultants, live, onSaved }: { row: AdminRequestRow; consultants: Record<string, NamedConsultant>; live: NamedConsultant[]; onSaved: (message: string, tone?: "info" | "error") => void }) {
  const router = useRouter();
  const [status, setStatus] = useState<RequestStatus>(row.status);
  const [recommended, setRecommended] = useState(row.recommended_consultant_id ?? "");
  const [noteToCompany, setNoteToCompany] = useState(row.note_to_company ?? "");
  const [adminNote, setAdminNote] = useState(row.admin_note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suggested = row.matches.map((m) => consultants[m.consultant_id]).filter(Boolean);
  const others = live.filter((c) => !row.matches.some((m) => m.consultant_id === c.id));

  async function save() {
    setBusy(true);
    setError(null);
    const result = await updateRequest(row.id, { status, recommended: recommended || null, noteToCompany, adminNote }).catch(() => ({
      ok: false as const,
      error: "Couldn’t reach the server. Please try again.",
    }));
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onSaved("Saved");
    router.refresh();
  }

  async function rematch() {
    setBusy(true);
    const result = await refreshSuggestions(row.id).catch(() => ({ ok: false as const, error: "Couldn’t reach the server." }));
    setBusy(false);
    if (!result.ok) return onSaved(result.error, "error");
    onSaved("Suggestions updated");
    router.refresh();
  }

  const field = "mt-2 block w-full border border-grey-300 bg-paper px-3 py-2 text-sm text-ink focus:border-ink focus:outline-none";
  return (
    <div className="mt-6 grid gap-5 border-t border-grey-100 pt-5 md:grid-cols-2">
      <label className="block">
        <span className="eyebrow text-grey-600">Status</span>
        <select name="status" value={status} onChange={(e) => setStatus(e.target.value as RequestStatus)} className={field}>
          {Object.entries(STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="eyebrow text-grey-600">Recommend</span>
        <select name="recommended" value={recommended} onChange={(e) => setRecommended(e.target.value)} className={field}>
          <option value="">Nobody yet: sourcing needed</option>
          {suggested.length > 0 && (
            <optgroup label="Suggested">
              {suggested.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.label})
                </option>
              ))}
            </optgroup>
          )}
          {others.length > 0 && (
            <optgroup label="Other live consultants">
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}, {c.expertise[0] ?? "—"}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <label className="block">
        <span className="eyebrow text-grey-600">Note to the company</span>
        <textarea name="note_to_company" rows={3} value={noteToCompany} onChange={(e) => setNoteToCompany(e.target.value)} className={field} />
        <span className="mt-1 block text-xs text-grey-500">Shown on their account page and emailed to them when you save. Don’t include the consultant’s name or contact details.</span>
      </label>
      <label className="block">
        <span className="eyebrow text-grey-600">Internal note</span>
        <textarea name="admin_note" rows={3} value={adminNote} onChange={(e) => setAdminNote(e.target.value)} className={field} />
        <span className="mt-1 block text-xs text-grey-500">Only the Axon Arbor team sees this.</span>
      </label>
      {error && (
        <p role="alert" className="border-l-4 border-amber bg-grey-50 px-3 py-2 text-sm text-ink md:col-span-2">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2 md:col-span-2">
        <AdminButton variant="primary" size="sm" onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </AdminButton>
        <AdminButton size="sm" onClick={rematch} disabled={busy}>
          Refresh suggestions
        </AdminButton>
      </div>
    </div>
  );
}

export function RequestsBoard({ rows, consultants, live }: { rows: AdminRequestRow[]; consultants: Record<string, NamedConsultant>; live: NamedConsultant[] }) {
  const [tab, setTab] = useState<Tab>("open");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: "info" | "error" } | null>(null);
  const counts = Object.fromEntries(TABS.map((t) => [t.value, rows.filter((r) => inTab(r, t.value)).length])) as Record<Tab, number>;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) => inTab(r, tab) && (!q || [r.topic, ...neededExpertise(r), r.company?.company_name, r.email, r.city].some((v) => v?.toLowerCase().includes(q))),
    );
  }, [rows, tab, query]);

  function notify(message: string, tone: "info" | "error" = "info") {
    setToast({ message, tone });
    setTimeout(() => setToast(null), 3000);
  }

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Filter requests" className="flex max-w-full overflow-x-auto border border-grey-200 bg-paper">
          {TABS.map((t) => (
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
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search topic, company, area, city…"
          aria-label="Search requests"
          className="min-w-56 flex-1 border border-grey-200 bg-paper px-4 py-2 text-sm focus:border-ink focus:outline-none"
        />
      </div>

      {visible.length === 0 ? (
        <div className="mt-6 border border-dashed border-grey-300 bg-paper px-6 py-16 text-center text-grey-600">
          {tab === "open" ? "No open requests. New ones from companies will appear here." : "Nothing here yet."}
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {visible.map((r) => {
            const open = openId === r.id;
            const fresh = r.status === "new" || r.status === "sourcing";
            return (
              <li key={r.id} className="border border-grey-200 bg-paper">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : r.id)}
                  aria-expanded={open}
                  className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 text-left hover:bg-grey-50"
                >
                  <span className="min-w-0 flex-1 basis-full sm:basis-0">
                    <span className="block truncate font-medium">{r.topic}</span>
                    <span className="block truncate text-sm text-grey-500">
                      {r.company?.company_name ?? r.email} · {neededExpertise(r).join(", ")}
                    </span>
                  </span>
                  <span
                    className={`inline-block px-2 py-0.5 font-label text-[0.65rem] font-bold tracking-[0.08em] uppercase ${fresh ? "bg-amber text-ink" : "bg-grey-100 text-grey-700"}`}
                  >
                    {STATUS_LABEL[r.status]}
                  </span>
                  <span className="text-sm text-grey-500">{formatDate(r.created_at)}</span>
                  <span aria-hidden="true" className="text-grey-400">
                    {open ? "−" : "+"}
                  </span>
                </button>
                {open && (
                  <div className="border-t border-grey-200 px-5 py-6">
                    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                      <Detail label="Company" value={r.company?.company_name} />
                      <Detail label="Contact" value={[r.company?.contact_name, r.company?.contact_role].filter(Boolean).join(", ")} />
                      <Detail label="Email" value={r.email && <a href={`mailto:${r.email}`} className="underline decoration-amber">{r.email}</a>} />
                      <Detail label="Phone" value={r.company?.phone} />
                      <Detail label="Account manager" value={r.company?.account_manager ?? DEFAULT_ACCOUNT_MANAGER} />
                      <Detail label="Company industry" value={r.company?.industry} />
                      <Detail label="Expertise needed" value={neededExpertise(r).join(", ")} />
                      <Detail label="Delivery mode · city" value={[r.delivery_mode, r.city].filter(Boolean).join(" · ")} />
                      <Detail label="Dates" value={r.preferred_dates} />
                      <Detail label="Participants" value={r.participants} />
                      <Detail label="Seniority" value={r.seniority} />
                      <Detail label="Language" value={r.language} />
                      <Detail label="Budget per day" value={r.budget_band} />
                      <div className="sm:col-span-2 lg:col-span-3">
                        <Detail label="Details" value={r.details} />
                      </div>
                    </dl>

                    <h3 className="mt-6 eyebrow text-grey-500">Suggested ({r.matches.length})</h3>
                    {r.matches.length === 0 ? (
                      <p className="mt-2 text-sm text-grey-700">
                        Sourcing needed: nobody rated {MIN_RATING} or above in the network matched. Source someone, add and rate them as a consultant, then refresh the suggestions or recommend them directly.
                      </p>
                    ) : (
                      <ol className="mt-2 space-y-2">
                        {r.matches.map((m, i) => {
                          const c = consultants[m.consultant_id];
                          return (
                            <li key={m.consultant_id} className="flex flex-wrap items-baseline gap-x-3 text-sm">
                              <span className="text-grey-500">{i + 1}.</span>
                              <span className="font-medium">{c?.name ?? "(removed)"}</span>
                              <span className="text-grey-500">{c?.label}</span>
                              {m.source === "ai" && (
                                <span title={`Chosen by AI, fit ${m.score} / 100`} className="border border-grey-300 px-1.5 py-0.5 font-label text-[0.6rem] font-bold tracking-[0.08em] text-grey-700 uppercase">
                                  AI · {m.score}
                                </span>
                              )}
                              <span className="text-grey-700">{m.reason}</span>
                              {m.rating !== undefined && <span className="text-xs text-grey-500">rated {m.rating.toFixed(1)} / 5</span>}
                              {c?.day_rate_band && <span className="text-xs text-grey-500">{c.day_rate_band}</span>}
                              {r.interested_consultant_ids.includes(m.consultant_id) && (
                                <span className="bg-amber px-2 py-0.5 font-label text-[0.6rem] font-bold tracking-[0.08em] text-ink uppercase">Company interested</span>
                              )}
                              {m.note && <span className="basis-full pl-5 text-xs text-grey-600">For you: {m.note}</span>}
                            </li>
                          );
                        })}
                      </ol>
                    )}
                    <Editor key={`${r.id}-${r.updated_at}`} row={r} consultants={{ ...consultants, ...Object.fromEntries(live.map((c) => [c.id, c])) }} live={live} onSaved={notify} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Toast message={toast?.message ?? null} tone={toast?.tone} />
    </div>
  );
}
