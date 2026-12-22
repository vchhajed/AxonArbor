"use client";

/* eslint-disable @next/next/no-img-element -- consultant photos uploaded at runtime */
import { useActionState, useRef, useState, useTransition } from "react";
import {
  changePassword,
  createAttachmentUpload,
  createProfilePhotoUpload,
  deleteAttachment,
  openAttachment,
  saveAttachment,
  requestProfileRemoval,
  saveCompanyProfile,
  saveConsultantProfile,
  type FormState,
} from "@/app/account-actions";
import { Button } from "@/components/ui/Button";
import { ATTACHMENT_KINDS, ATTACHMENT_TYPES, type Attachment, type AttachmentKind } from "@/lib/accounts/attachments";
import type { CompanyProfile, ConsultantProfile } from "@/lib/accounts/data";
import { CITIES, DAY_RATE_BANDS, DELIVERY_MODES, EMPLOYEE_BANDS, EXPERTISE, INDUSTRIES, LANGUAGES } from "@/lib/phase2/options";
import { FILES_BUCKET, MEDIA_BUCKET } from "@/lib/supabase/config";
import { initials } from "@/components/sections/PersonCard";
import { createPublicClient } from "@/lib/supabase/public";
import { CheckboxField, ChoiceField, ComboField, FormMessage, KeepValues, MultiChoiceField, submitWithoutReset, SelectField, PhoneField, TextField } from "./fields";

const initial: FormState = { error: null };

function PhotoField({ initialUrl, name, readOnly = false }: { initialUrl: string | null; name: string; readOnly?: boolean }) {
  const [url, setUrl] = useState(initialUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    const target = await createProfilePhotoUpload({ type: file.type, size: file.size });
    if (!target.ok) {
      setError(target.error);
      setBusy(false);
      return;
    }
    const { error: uploadError } = await createPublicClient()
      .storage.from(MEDIA_BUCKET)
      .uploadToSignedUrl(target.path, target.token, file, { contentType: file.type });
    setBusy(false);
    if (uploadError) setError("Upload failed. Please try again.");
    else setUrl(target.publicUrl);
  }

  return (
    <div>
      <p className="eyebrow text-grey-700">Photo</p>
      <div className="mt-3 flex items-center gap-5">
        <div className="flex size-24 items-center justify-center overflow-hidden bg-grey-100">
          {url ? (
            <img src={url} alt="Your profile photo" className="h-full w-full object-cover grayscale" />
          ) : initials(name) ? (
            <span role="img" aria-label="No photo yet: your initials are shown instead" className="font-serif text-3xl text-grey-600">{initials(name)}</span>
          ) : (
            <span className="text-xs text-grey-600">No photo</span>
          )}
        </div>
        {!readOnly && (
          <div className="space-y-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? "Uploading…" : url ? "Change photo" : "Upload photo"}
            </Button>
            <p className="text-sm text-grey-500">JPG, PNG or WebP, up to 5 MB. Shown in black and white.</p>
            <p className="max-w-md text-sm text-grey-600">
              Companies connect with a face. Use a recent, well-lit head-and-shoulders photo with your face in the centre, on a plain background. Until you add one, your initials are shown.
            </p>
          </div>
        )}
      </div>
      <input type="hidden" name="photo_url" value={url} />
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Profile photo"
        tabIndex={-1}
        className="sr-only"
        onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
      />
      {error && <p className="mt-2 text-sm text-ink">{error}</p>}
    </div>
  );
}

/** The consultant's own profile form; with `admin`, the team edits it (email included) and saves without review. */
export function ConsultantProfileForm({
  profile,
  admin,
}: {
  profile: ConsultantProfile;
  admin?: { email: string; save: (prev: FormState, form: FormData) => Promise<FormState> };
}) {
  const [state, action, pending] = useActionState(admin?.save ?? saveConsultantProfile, initial);
  const fe = state.fieldErrors ?? {};
  return (
    <KeepValues values={state.values}>
      <form action={action} onSubmit={submitWithoutReset(action)} noValidate className="space-y-12">
        <fieldset className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
          <legend className="mb-6 font-serif text-2xl">About you</legend>
          <TextField name="full_name" label="Full name" required defaultValue={profile.full_name} error={fe.full_name} />
          {admin && <TextField name="account_email" label="Email" type="email" required defaultValue={admin.email} error={fe.account_email} />}
          <PhoneField name="phone" label="Mobile number" required defaultValue={profile.phone} error={fe.phone} />
          <ChoiceField
            name="city"
            label="City / base location"
            required
            options={CITIES}
            defaultValue={profile.city}
            error={fe.city}
            hint="Not on the list? Type it in the box and press Enter."
          />
          <TextField
            name="years_experience"
            label="Years of experience"
            type="number"
            required
            defaultValue={profile.years_experience}
            error={fe.years_experience}
          />
          <div className="sm:col-span-2">
            <PhotoField initialUrl={profile.photo_url} name={profile.full_name} readOnly={Boolean(admin)} />
          </div>
        </fieldset>

        <fieldset className="grid gap-x-8 gap-y-7 sm:grid-cols-3">
          <legend className="mb-6 font-serif text-2xl">Expertise</legend>
          <ComboField
            name="expertise"
            label="Areas of expertise"
            required
            multiple
            limit={3}
            options={EXPERTISE}
            defaultValue={profile.expertise}
            error={fe.expertise}
            hint="Choose up to 3; the first one is your main expertise. Not on the list? Type it in the box and press Enter."
            className="sm:col-span-3"
          />
          <MultiChoiceField
            name="industries"
            label="Industries worked with"
            required
            options={INDUSTRIES}
            defaultValue={profile.industries}
            error={fe.industries}
            hint="Tick all that apply."
            className="sm:col-span-3"
          />
          <SelectField name="delivery_mode" label="Delivery mode" required options={DELIVERY_MODES} defaultValue={profile.delivery_mode} error={fe.delivery_mode} />
          <MultiChoiceField
            name="languages"
            label="Languages"
            required
            options={LANGUAGES}
            defaultValue={profile.languages}
            error={fe.languages}
            hint="Tick all you can deliver in."
            otherLabel="e.g. French, Spanish"
            className="sm:col-span-3"
          />
          <TextField
            name="bio"
            label="Short bio"
            required
            multiline
            rows={5}
            maxLength={600}
            defaultValue={profile.bio}
            error={fe.bio}
            hint="Up to about 80 words. Companies see this (without your name) when you match their request."
            className="sm:col-span-3"
          />
        </fieldset>

        <fieldset className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
          <legend className="mb-6 font-serif text-2xl">More detail (optional)</legend>
          <TextField name="linkedin_url" label="LinkedIn URL" type="url" defaultValue={profile.linkedin_url} error={fe.linkedin_url} />
          <TextField name="certifications" label="Certifications" defaultValue={profile.certifications} hint="e.g. ICF-PCC, SHRM-CP" />
          <TextField name="notable_clients" label="Notable clients" defaultValue={profile.notable_clients} hint="Only clients you may name." />
          <TextField name="availability" label="Availability" defaultValue={profile.availability} hint="e.g. 6 days a month" />
          <SelectField
            name="day_rate_band"
            label="Day rate range"
            options={DAY_RATE_BANDS}
            defaultValue={profile.day_rate_band}
            error={fe.day_rate_band}
            hint="Never shown to companies."
          />
        </fieldset>

        <CheckboxField
          name="consent"
          defaultChecked={profile.consent}
          error={fe.consent}
          label={
          <>
            I agree that Axon Arbor may show my profile to verified client companies. Before an introduction, companies see it without my
            name, photo, LinkedIn or contact details, and never see my day rate. I can withdraw this at any time. See the{" "}
            <a href="/privacy" target="_blank" className="text-ink underline decoration-amber decoration-2 underline-offset-4">
              Privacy Policy
            </a>
            .
          </>
        }
        />

        <FormMessage error={state.error} ok={state.ok} />
        {admin ? (
          <Button type="submit" arrow disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" name="intent" value="submit" arrow disabled={pending}>
              {pending ? "Saving…" : "Save and submit for approval"}
            </Button>
            <Button type="submit" name="intent" value="save" variant="outline" disabled={pending}>
              Save draft
            </Button>
          </div>
        )}
      </form>
    </KeepValues>
  );
}

/**
 * CV, certificates, samples of work and testimonials. Each change saves
 * straight away; these are for Axon Arbor's review and never shown to companies.
 */
export function AttachmentsSection({ initial }: { initial: Attachment[] }) {
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState<AttachmentKind | null>(null);
  const [message, setMessage] = useState<{ kind: AttachmentKind; error?: string; ok?: string } | null>(null);
  const [links, setLinks] = useState<Partial<Record<AttachmentKind, string>>>({});

  async function run(kind: AttachmentKind, task: () => Promise<{ ok: true; attachments: Attachment[] } | { ok: false; error: string }>, done: string) {
    setBusy(kind);
    setMessage(null);
    const result = await task().catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Please try again." }));
    setBusy(null);
    if (!result.ok) return setMessage({ kind, error: result.error });
    setItems(result.attachments);
    setMessage({ kind, ok: done });
  }

  async function upload(kind: AttachmentKind, file: File) {
    await run(
      kind,
      async () => {
        const target = await createAttachmentUpload({ kind, name: file.name, type: file.type, size: file.size });
        if (!target.ok) return target;
        const { error } = await createPublicClient().storage.from(FILES_BUCKET).uploadToSignedUrl(target.path, target.token, file, { contentType: file.type });
        if (error) return { ok: false, error: "Upload failed. Please try again." };
        return saveAttachment({ kind, name: file.name, path: target.path });
      },
      "Uploaded.",
    );
  }

  async function open(id: string) {
    const result = await openAttachment(id);
    if (result.ok) window.open(result.url, "_blank", "noopener");
    else setMessage({ kind: items.find((i) => i.id === id)?.kind ?? "cv", error: result.error });
  }

  return (
    <div className="space-y-10">
      <p className="max-w-2xl text-grey-600">
        These help Axon Arbor review your profile. They are never shown to companies. Files can be PDF, Word or images, up to 10 MB each.
      </p>
      {ATTACHMENT_KINDS.map((spec) => {
        const mine = items.filter((i) => i.kind === spec.kind);
        const full = spec.max > 1 && mine.length >= spec.max;
        const note = message?.kind === spec.kind ? message : null;
        return (
          <div key={spec.kind} className="border-t border-grey-100 pt-6">
            <h3 className="font-serif text-xl">{spec.label}</h3>
            <p className="mt-1 text-sm text-grey-500">{spec.hint}</p>
            {mine.length > 0 && (
              <ul className="mt-4 space-y-2">
                {mine.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <button type="button" onClick={() => open(item.id)} className="max-w-full truncate text-left underline decoration-amber decoration-2 underline-offset-4">
                      {item.name}
                      {item.url ? " ↗" : ""}
                    </button>
                    <button
                      type="button"
                      disabled={busy === spec.kind}
                      onClick={() => run(spec.kind, () => deleteAttachment(item.id), "Removed.")}
                      className="text-grey-500 hover:text-ink"
                      aria-label={`Remove ${item.name}`}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap items-end gap-4">
              <label className={`inline-flex ${full ? "pointer-events-none opacity-50" : "cursor-pointer"}`}>
                <span className="sr-only">Upload {spec.label.toLowerCase()}</span>
                <input
                  type="file"
                  accept={Object.keys(ATTACHMENT_TYPES).join(",")}
                  disabled={busy !== null || full}
                  className="peer sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) upload(spec.kind, file);
                  }}
                />
                <span className="inline-flex items-center border border-ink px-5 py-3 text-sm font-medium peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 hover:bg-ink hover:text-paper">
                  {busy === spec.kind ? "Saving…" : spec.max === 1 && mine.length ? `Replace ${spec.label}` : `Upload ${spec.max === 1 ? spec.label : "a file"}`}
                </span>
              </label>
              {spec.links && !full && (
                <form
                  className="flex min-w-64 flex-1 items-end gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const url = (links[spec.kind] ?? "").trim();
                    if (!url) return;
                    run(spec.kind, () => saveAttachment({ kind: spec.kind, name: "", url }), "Link added.").then(() => setLinks((l) => ({ ...l, [spec.kind]: "" })));
                  }}
                >
                  <label className="flex-1">
                    <span className="sr-only">Link for {spec.label.toLowerCase()}</span>
                    {/* Plain text: a link typed without https:// is fine, the server adds it (type="url" would silently block it) */}
                    <input
                      type="text"
                      inputMode="url"
                      autoComplete="url"
                      name={`${spec.kind}_link`}
                      value={links[spec.kind] ?? ""}
                      onChange={(e) => setLinks((l) => ({ ...l, [spec.kind]: e.target.value }))}
                      placeholder="or paste a link, https://…"
                      className="block w-full border-0 border-b border-grey-300 bg-transparent px-0 py-3 text-base text-ink placeholder:text-grey-400 focus:border-ink focus:outline-none"
                    />
                  </label>
                  <Button type="submit" variant="outline" disabled={busy !== null}>
                    Add link
                  </Button>
                </form>
              )}
            </div>
            {note && <FormMessage error={note.error ?? null} ok={note.ok} />}
          </div>
        );
      })}
    </div>
  );
}

export function RemovalButton() {
  const [state, setState] = useState<FormState | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() => {
          if (window.confirm("Ask Axon Arbor to remove your profile? Companies will no longer see it once removal is approved.")) {
            start(async () => setState(await requestProfileRemoval()));
          }
        }}
      >
        Request removal of my profile
      </Button>
      {state && <FormMessage error={state.error} ok={state.ok} />}
    </div>
  );
}

export function CompanyProfileForm({ company }: { company: CompanyProfile }) {
  const [state, action, pending] = useActionState(saveCompanyProfile, initial);
  const fe = state.fieldErrors ?? {};
  return (
    <KeepValues values={state.values}>
      <form action={action} onSubmit={submitWithoutReset(action)} noValidate className="space-y-8">
        <div className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
          <TextField name="company_name" label="Company name" required defaultValue={company.company_name} error={fe.company_name} />
          <TextField name="website" label="Website" type="url" defaultValue={company.website} error={fe.website} />
          <ChoiceField name="industry" label="Industry" options={INDUSTRIES} defaultValue={company.industry} />
          <ChoiceField name="city" label="Head office" options={CITIES} defaultValue={company.city} error={fe.city} />
          <SelectField name="employee_count" label="Number of employees" options={EMPLOYEE_BANDS} defaultValue={company.employee_count} error={fe.employee_count} />
          <TextField name="contact_name" label="Your name" required defaultValue={company.contact_name} error={fe.contact_name} />
          <TextField name="contact_role" label="Your role" defaultValue={company.contact_role} />
          <PhoneField name="phone" label="Phone" defaultValue={company.phone} error={fe.phone} />
        </div>
        <FormMessage error={state.error} ok={state.ok} />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Save company details"}
        </Button>
      </form>
    </KeepValues>
  );
}

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changePassword, initial);
  return (
    <form action={action} onSubmit={submitWithoutReset(action)} noValidate className="max-w-md space-y-6">
      <TextField name="current_password" label="Current password" type="password" autoComplete="current-password" required />
      <TextField name="new_password" label="New password" type="password" autoComplete="new-password" required hint="At least 10 characters, with letters and numbers." />
      <FormMessage error={state.error} ok={state.ok} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Saving…" : "Change password"}
      </Button>
    </form>
  );
}
