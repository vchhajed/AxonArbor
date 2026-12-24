"use client";

/* eslint-disable @next/next/no-img-element -- small admin thumbnails */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { convertRoster, deleteRosterEntry, setRosterEmail } from "@/app/admin/import-actions";
import { initials } from "@/components/sections/PersonCard";
import { AdminButton, ConfirmDialog } from "./ui";

/** An imported consultant who has no account yet. */
export type WaitingConsultant = { id: string; name: string; city: string | null; photo: string | null; email: string | null };

const BATCH = 10;
const OFFLINE = "Couldn’t reach the server. Please try again.";

/**
 * Imported consultants without an account, shown on the Consultants page
 * (Richa, 18 Dec: one list). Adding an email creates the account; it then
 * waits for review above like anyone else's, and publishing it emails them.
 */
export function WaitingConsultants({ people }: { people: WaitingConsultant[] }) {
  const router = useRouter();
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState<WaitingConsultant | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  if (people.length === 0) return null;
  const ready = people.filter((p) => p.email);

  async function createAll() {
    setMessage(null);
    let created = 0;
    const problems: string[] = [];
    for (let i = 0; i < ready.length; i += BATCH) {
      setProgress(`Creating ${Math.min(i + BATCH, ready.length)} of ${ready.length}…`);
      const result = await convertRoster(ready.slice(i, i + BATCH).map((p) => p.id)).catch(() => ({ ok: false as const, error: OFFLINE }));
      if (!result.ok) {
        problems.push(result.error);
        break;
      }
      created += result.results.filter((r) => r.created).length;
      problems.push(...result.results.filter((r) => !r.created).map((r) => `${r.name}: ${r.reason}`));
    }
    setProgress(null);
    setMessage(`${created} account${created === 1 ? "" : "s"} created. ${problems.join(" · ")}`.trim());
    router.refresh();
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    const result = await deleteRosterEntry(removing.id).catch(() => ({ ok: false as const, error: OFFLINE }));
    setBusy(false);
    if (!result.ok) return setDialogError(result.error);
    setRemoving(null);
    router.refresh();
  }

  return (
    <section aria-labelledby="waiting-heading" className="mt-6 border border-grey-200 bg-paper p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-56 flex-1">
          <h2 id="waiting-heading" className="font-serif text-xl">
            Added by Axon Arbor, waiting for an email ({people.length})
          </h2>
          <p className="mt-1 text-sm text-grey-600">
            Add each person’s email to create their account. It then shows below, waiting for review. Nobody is emailed until you press Publish.
          </p>
        </div>
        {ready.length > 0 && (
          <AdminButton variant="primary" size="sm" onClick={createAll} disabled={Boolean(progress)}>
            {progress ?? `Create ${ready.length} account${ready.length === 1 ? "" : "s"} with an email`}
          </AdminButton>
        )}
      </div>
      {message && (
        <p role="status" className="mt-3 text-sm">
          {message}
        </p>
      )}
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-medium">Show the list</summary>
        <ul className="mt-3 divide-y divide-grey-200 border-t border-grey-200">
          {people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-4 py-3">
              <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden bg-grey-100">
                {p.photo ? <img src={p.photo} alt="" className="h-full w-full object-cover grayscale" /> : <span className="font-serif text-grey-600">{initials(p.name)}</span>}
              </span>
              <span className="min-w-40 flex-1">
                <span className="block font-medium">{p.name}</span>
                <span className="block text-sm text-grey-600">{p.city}</span>
              </span>
              {p.email ? <CreateOne id={p.id} name={p.name} email={p.email} /> : <RosterEmail id={p.id} name={p.name} />}
              <AdminButton variant="ghost" size="sm" onClick={() => (setDialogError(null), setRemoving(p))}>
                Delete
              </AdminButton>
            </li>
          ))}
        </ul>
      </details>
      <ConfirmDialog open={Boolean(removing)} title={`Delete ${removing?.name ?? ""}?`} confirmLabel="Delete" onConfirm={remove} onCancel={() => setRemoving(null)} busy={busy}>
        <p>They’re removed from the consultant list. Their picture on the About page stays until you remove it under Edit website.</p>
        {dialogError && (
          <p role="alert" className="mt-3 border-l-4 border-amber bg-grey-50 px-3 py-2 text-sm text-ink">
            {dialogError}
          </p>
        )}
      </ConfirmDialog>
    </section>
  );
}

function CreateOne({ id, name, email }: { id: string; name: string; email: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    const result = await convertRoster([id]).catch(() => ({ ok: false as const, error: OFFLINE }));
    setBusy(false);
    const reason = !result.ok ? result.error : result.results[0]?.created ? null : (result.results[0]?.reason ?? "Already has an account. Please refresh.");
    if (reason) setError(reason);
    else router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-sm text-grey-600">{email}</span>
      <AdminButton size="sm" onClick={run} disabled={busy} aria-label={`Create account for ${name}`}>
        {busy ? "Creating…" : "Create account"}
      </AdminButton>
      {error && (
        <p role="alert" className="w-full text-sm text-ink">
          {error}
        </p>
      )}
    </div>
  );
}

function RosterEmail({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const result = await setRosterEmail(id, email).catch(() => ({ ok: false as const, error: OFFLINE }));
    setBusy(false);
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label className="sr-only" htmlFor={`roster-email-${id}`}>
        Email for {name}
      </label>
      <input
        id={`roster-email-${id}`}
        type="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Add their email"
        className="w-60 border border-grey-300 px-3 py-1.5 text-sm text-ink focus:border-ink focus:outline-none"
      />
      <AdminButton size="sm" type="submit" disabled={busy || !email.trim()}>
        {busy ? "Saving…" : "Save and create account"}
      </AdminButton>
      {error && (
        <p role="alert" className="w-full text-sm text-ink">
          {error}
        </p>
      )}
    </form>
  );
}
