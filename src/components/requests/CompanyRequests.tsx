"use client";

import { useActionState, useState, useTransition } from "react";
import type { FormState } from "@/app/account-actions";
import { cancelRequest, postRequest, toggleInterest } from "@/app/request-actions";
import { ChoiceField, FormMessage, KeepValues, MultiChoiceField, SelectField, submitWithoutReset, TextField } from "@/components/accounts/fields";
import { Button } from "@/components/ui/Button";
import { CITIES, DAY_RATE_BANDS, DELIVERY_MODES, EXPERTISE, LANGUAGES, PARTICIPANT_BANDS, SENIORITY } from "@/lib/phase2/options";
import type { AnonymousConsultant, CompanyRequest, RequestStatus } from "@/lib/requests/data";

const initial: FormState = { error: null };

export function RequestForm() {
  const [state, action, pending] = useActionState(postRequest, initial);
  const fe = state.fieldErrors ?? {};
  return (
    // A posted request resets the form (KeepValues gets no values back), so the next one starts clean.
    <KeepValues values={state.values}>
      <form key={state.ok ?? "form"} action={action} onSubmit={submitWithoutReset(action)} noValidate className="space-y-10">
        <fieldset className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
          <legend className="mb-6 font-serif text-2xl">What do you need?</legend>
          <ChoiceField name="expertise" label="Area" required options={EXPERTISE} error={fe.expertise} otherLabel="What you need, e.g. Storytelling" />
          <TextField name="topic" label="The programme in a line" required maxLength={160} error={fe.topic} hint="e.g. Two-day leadership offsite for new managers" />
          <TextField
            name="details"
            label="Anything else we should know (optional)"
            multiline
            rows={4}
            maxLength={1500}
            hint="Goals, the group, what has or hasn’t worked before."
            className="sm:col-span-2"
          />
        </fieldset>
        <fieldset className="grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
          <legend className="mb-6 font-serif text-2xl">Format</legend>
          <SelectField name="delivery_mode" label="Delivery" options={DELIVERY_MODES} error={fe.delivery_mode} placeholder="Either is fine" />
          <ChoiceField name="where" label="Where (for in person)" options={CITIES} error={fe.where} otherLabel="City, e.g. Indore or Dubai" />
          <TextField name="preferred_dates" label="Preferred dates" maxLength={120} hint="e.g. Second half of January" />
          <SelectField name="participants" label="Number of participants" options={PARTICIPANT_BANDS} error={fe.participants} />
          <ChoiceField name="language" label="Language" options={LANGUAGES} error={fe.language} placeholder="Any" otherLabel="Language" />
          <SelectField name="budget_band" label="Budget for the facilitator" options={DAY_RATE_BANDS} error={fe.budget_band} hint="Per day. Only Axon Arbor sees this." />
          <MultiChoiceField name="seniority" label="Participants’ seniority" options={SENIORITY} otherLabel="Other, e.g. Sales team" className="sm:col-span-2 lg:col-span-3" />
        </fieldset>
        <FormMessage error={state.error} ok={state.ok} />
        <Button type="submit" arrow disabled={pending}>
          {pending ? "Finding consultants…" : "Find consultants"}
        </Button>
      </form>
    </KeepValues>
  );
}

const STATUS: Record<RequestStatus, { label: string; text: string }> = {
  new: { label: "Shortlist ready", text: "Here are the closest matches from our network. Your account manager will call you to recommend the best fit." },
  sourcing: { label: "Finding the right person", text: "Nobody in our network is an exact fit yet. Axon Arbor is finding the right person and will be in touch." },
  in_progress: { label: "With your account manager", text: "Your account manager is reviewing the shortlist with you." },
  recommended: { label: "Recommendation ready", text: "Axon Arbor has recommended a consultant. Your account manager will set up an introduction." },
  meeting: { label: "Introduction arranged", text: "A three-way meeting with the consultant is being arranged through Axon Arbor." },
  closed: { label: "Closed", text: "This request is closed." },
  cancelled: { label: "Cancelled", text: "You cancelled this request." },
};

function Fact({ label, value }: { label: string; value: string | number | null }) {
  if (value === null || value === "") return null;
  return (
    <div>
      <dt className="eyebrow text-grey-500">{label}</dt>
      <dd className="mt-1 text-sm text-ink">{value}</dd>
    </div>
  );
}

function ConsultantCard({ request, c }: { request: CompanyRequest; c: AnonymousConsultant }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const interested = request.interested_consultant_ids.includes(c.id);
  const recommended = request.recommended_consultant_id === c.id;
  const open = !["closed", "cancelled"].includes(request.status);
  return (
    <li className={`border bg-paper p-6 ${recommended ? "border-amber border-l-4" : "border-grey-200"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-serif text-xl">{c.label}</h4>
        {recommended && <span className="bg-amber px-2 py-0.5 font-label text-[0.65rem] font-bold tracking-[0.08em] text-ink uppercase">Recommended by Axon Arbor</span>}
      </div>
      <p className="mt-2 text-sm text-grey-700">{c.reason}</p>
      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <Fact label="Expertise" value={c.expertise.join(", ")} />
        <Fact label="Experience" value={c.years_experience !== null ? `${c.years_experience} years` : null} />
        <Fact label="Industries" value={c.industries} />
        <Fact label="Delivers" value={[c.delivery_mode, c.city].filter(Boolean).join(" · ")} />
        <Fact label="Languages" value={c.languages} />
        <Fact label="Certifications" value={c.certifications} />
      </dl>
      {c.bio && <p className="mt-4 text-sm leading-relaxed whitespace-pre-line text-grey-700">{c.bio}</p>}
      {open && (
        <div className="mt-5">
          <Button
            type="button"
            variant={interested ? "primary" : "outline"}
            aria-pressed={interested}
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await toggleInterest(request.id, c.id);
                setError(result.ok ? null : result.error);
              })
            }
          >
            {interested ? "✓ You’d like to know more" : "I’d like to know more"}
          </Button>
          {error && <p className="mt-2 text-sm text-ink">{error}</p>}
        </div>
      )}
    </li>
  );
}

function CancelButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="text-sm text-grey-500 underline decoration-grey-300 underline-offset-4 hover:text-ink"
      onClick={() => {
        if (window.confirm("Cancel this request?")) start(async () => void (await cancelRequest(id)));
      }}
    >
      Cancel request
    </button>
  );
}

export function RequestList({ items }: { items: { request: CompanyRequest; suggestions: AnonymousConsultant[] }[] }) {
  if (!items.length) return <p className="text-grey-600">You haven’t posted a request yet.</p>;
  return (
    <ul className="space-y-12">
      {items.map(({ request, suggestions }) => {
        const status = STATUS[request.status];
        return (
          <li key={request.id} aria-label={request.topic} className="border-t border-grey-200 pt-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="eyebrow text-grey-500">
                  {request.expertise} · posted {new Date(request.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                </p>
                <h3 className="mt-2 font-serif text-2xl">{request.topic}</h3>
              </div>
              <span className="shrink-0 border border-ink px-3 py-1 text-sm">{status.label}</span>
            </div>
            <p className="mt-3 max-w-2xl text-grey-700">{status.text}</p>
            {request.note_to_company && (
              <p className="mt-3 max-w-2xl border-l-4 border-amber bg-grey-50 px-4 py-3 text-sm text-grey-700">
                <span className="font-semibold text-ink">From your account manager:</span> {request.note_to_company}
              </p>
            )}
            {suggestions.length > 0 && request.status !== "cancelled" && (
              <ul className="mt-6 grid gap-5 lg:grid-cols-3">
                {suggestions.map((c) => (
                  <ConsultantCard key={c.id} request={request} c={c} />
                ))}
              </ul>
            )}
            {!["closed", "cancelled"].includes(request.status) && (
              <div className="mt-5">
                <CancelButton id={request.id} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
