"use client";

import { createContext, startTransition, useContext, useEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { splitList } from "@/lib/phase2/options";
import { joinPhone, OTHER_COUNTRY, PHONE_COUNTRIES, phoneLength, splitPhone, typedDigits } from "@/lib/phase2/phone";

/**
 * Submits through the action without React's automatic form reset, so a
 * validation error never wipes what the person typed (passwords included).
 */
export function submitWithoutReset(action: (form: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(form));
  };
}

/** Values sent back by the last submit; when present they replace each field's default. */
const SubmittedValues = createContext<Record<string, string> | undefined>(undefined);

export function KeepValues({ values, children }: { values?: Record<string, string>; children: ReactNode }) {
  return <SubmittedValues.Provider value={values}>{children}</SubmittedValues.Provider>;
}

function useSubmitted(name: string, fallback: string | number | null | undefined) {
  const values = useContext(SubmittedValues);
  return values ? (values[name] ?? "") : (fallback ?? "");
}

const control =
  "mt-2 block w-full rounded-none border-0 border-b bg-transparent px-0 py-3 text-base text-ink placeholder:text-grey-400 focus:border-ink focus:outline-none focus-visible:border-b-2";

type Base = { name: string; label: string; required?: boolean; error?: string; hint?: string; className?: string };

function Wrap({ name, label, required, error, hint, className, children }: Base & { children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={`f-${name}`} className="eyebrow text-grey-700">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      {/* The hint goes under the box, so boxes side by side line up whatever their hints say (Richa, 22 Dec). */}
      {children}
      {error && (
        <p id={`f-${name}-error`} className="mt-2 flex items-start gap-2 text-sm text-error">
          <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 bg-error" />
          {error}
        </p>
      )}
      {hint && (
        <p id={`f-${name}-hint`} className="mt-2 text-sm text-grey-500">
          {hint}
        </p>
      )}
    </div>
  );
}

const describedBy = (name: string, error?: string, hint?: string) =>
  [error && `f-${name}-error`, hint && `f-${name}-hint`].filter(Boolean).join(" ") || undefined;

export function TextField({
  type = "text",
  defaultValue,
  autoComplete,
  maxLength,
  multiline,
  rows = 4,
  ...base
}: Base & {
  type?: string;
  defaultValue?: string | number | null;
  autoComplete?: string;
  maxLength?: number;
  multiline?: boolean;
  rows?: number;
}) {
  const value = useSubmitted(base.name, defaultValue);
  const props = {
    id: `f-${base.name}`,
    name: base.name,
    required: base.required,
    defaultValue: value,
    autoComplete,
    maxLength,
    "aria-invalid": base.error ? true : undefined,
    "aria-describedby": describedBy(base.name, base.error, base.hint),
    className: `${control} ${base.error ? "border-b-2 border-error" : "border-grey-300"}`,
  };
  return (
    <Wrap {...base}>
      {multiline ? (
        <textarea rows={rows} {...props} className={`${props.className} resize-y`} />
      ) : type === "password" ? (
        <PasswordInput {...props} />
      ) : (
        <input type={type} {...props} />
      )}
    </Wrap>
  );
}

/**
 * Country code, then a box that takes digits only, up to that country's length.
 * The form sends both joined in one hidden field, e.g. "+91 9876543210".
 */
export function PhoneField({ defaultValue, ...base }: Base & { defaultValue?: string | null }) {
  const initial = splitPhone(String(useSubmitted(base.name, defaultValue)));
  const [country, setCountry] = useState(initial.country);
  const [digits, setDigits] = useState(initial.digits);
  const { min, max } = phoneLength(country);
  // Side by side, so neither part takes the full width.
  const style = `${control.replace("w-full", "")} ${base.error ? "border-b-2 border-error" : "border-grey-300"}`;
  const hint =
    country === OTHER_COUNTRY
      ? "Type the country code, then the number."
      : (base.hint ?? (min === max ? `${min} digits, no spaces.` : `${min}–${max} digits, no spaces.`));
  return (
    <Wrap {...base} hint={hint}>
      <div className="flex gap-3">
        <select
          aria-label="Country"
          value={country}
          onChange={(e) => {
            setCountry(e.target.value);
            setDigits((d) => typedDigits(d, e.target.value));
          }}
          className={`${style} w-24 shrink-0`}
        >
          {PHONE_COUNTRIES.map((c) => (
            <option key={c.dial} value={c.dial} title={c.name}>
              {c.code} +{c.dial}
            </option>
          ))}
          <option value={OTHER_COUNTRY}>Other</option>
        </select>
        <input
          id={`f-${base.name}`}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          required={base.required}
          value={digits}
          placeholder={country === OTHER_COUNTRY ? "Country code and number" : "9".repeat(min)}
          onChange={(e) => setDigits(typedDigits(e.target.value, country))}
          aria-invalid={base.error ? true : undefined}
          aria-describedby={describedBy(base.name, base.error, hint)}
          className={`${style} min-w-0 flex-1`}
        />
      </div>
      <input type="hidden" name={base.name} value={joinPhone(country, digits)} />
    </Wrap>
  );
}

/** A password box with an eye button to show or hide what's typed. */
export function PasswordInput({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={shown ? "text" : "password"} className={`${className ?? ""} pr-12`} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        aria-controls={props.id}
        className="absolute inset-y-0 right-0 mt-2 flex w-11 items-center justify-center text-grey-600 hover:text-ink focus-visible:text-ink"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {shown && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </div>
  );
}

/** Options are plain values, or { value, label } where they differ (e.g. an id and a name). */
export function SelectField({
  options,
  defaultValue,
  placeholder = "Choose…",
  onValueChange,
  ...base
}: Base & {
  options: readonly (string | { value: string; label: string })[];
  defaultValue?: string | null;
  placeholder?: string;
  onValueChange?: (value: string) => void;
}) {
  const value = useSubmitted(base.name, defaultValue);
  return (
    <Wrap {...base}>
      <select
        id={`f-${base.name}`}
        name={base.name}
        required={base.required}
        defaultValue={value}
        onChange={onValueChange && ((e) => onValueChange(e.target.value))}
        aria-invalid={base.error ? true : undefined}
        aria-describedby={describedBy(base.name, base.error, base.hint)}
        className={`${control} ${base.error ? "border-b-2 border-error" : "border-grey-300"}`}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => {
          const { value: v, label } = typeof o === "string" ? { value: o, label: o } : o;
          return (
            <option key={v} value={v}>
              {label}
            </option>
          );
        })}
      </select>
    </Wrap>
  );
}

/**
 * A dropdown with a box at the top to search the list or add something that
 * isn't on it (type it and press Enter); added values join the list. With
 * `multiple`, tick any number; otherwise choosing one closes it. Posts one
 * hidden field: the value, or for `multiple` the values one per line.
 */
export function ComboField({
  options,
  defaultValue,
  multiple,
  placeholder = "Choose…",
  max = 80,
  limit,
  ...base
}: Base & {
  options: readonly string[];
  defaultValue?: string | readonly string[] | null;
  multiple?: boolean;
  placeholder?: string;
  max?: number;
  /** With `multiple`, the most values that can be chosen. */
  limit?: number;
}) {
  const { name, label, required, error, hint } = base;
  const initial = useSubmitted(name, Array.isArray(defaultValue) ? defaultValue.join("\n") : (defaultValue as string | null | undefined));
  const [values, setValues] = useState(() => String(initial).split("\n").map((v) => v.trim()).filter(Boolean));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const has = (v: string) => values.some((x) => same(x, v));
  const list = [...options, ...values.filter((v) => !options.some((o) => same(o, v)))];
  const typed = query.trim();
  const shown = typed ? list.filter((o) => o.toLowerCase().includes(typed.toLowerCase())) : list;
  const listed = list.find((o) => same(o, typed));
  const full = Boolean(multiple && limit !== undefined && values.length >= limit);
  const fullNote = `You can choose up to ${limit}. Remove one to add another.`;

  function close() {
    setOpen(false);
    setQuery("");
    trigger.current?.focus();
  }
  function pick(v: string) {
    if (!multiple) {
      setValues([v]);
      close();
    } else if (has(v)) setValues((cur) => cur.filter((x) => !same(x, v)));
    else if (!full) setValues((cur) => [...cur, v]);
  }
  function add() {
    if (!typed || full) return;
    const v = listed ?? typed.slice(0, max);
    if (!multiple) return pick(v);
    if (!has(v)) setValues((cur) => [...cur, v]);
    setQuery("");
  }

  const summary = values.length === 0 ? placeholder : multiple ? `${values.length} selected` : values[0];
  return (
    <div
      ref={root}
      className={`relative ${base.className ?? ""}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <Wrap {...base} className={undefined}>
        <button
          ref={trigger}
          type="button"
          id={`f-${name}`}
          aria-expanded={open}
          aria-controls={`f-${name}-list`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(name, error, hint)}
          onClick={() => (open ? close() : setOpen(true))}
          className={`${control} flex items-center justify-between gap-3 text-left ${error ? "border-b-2 border-error" : "border-grey-300"}`}
        >
          <span className={values.length ? "" : "text-grey-500"}>{summary}</span>
          <svg aria-hidden="true" viewBox="0 0 12 12" className={`size-3 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}>
            <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      </Wrap>
      <input type="hidden" name={name} value={values.join("\n")} />
      {open && (
        <div id={`f-${name}-list`} className="absolute inset-x-0 z-30 mt-1 border border-grey-300 bg-paper shadow-lg">
          <div className="border-b border-grey-200 px-3 pt-2 pb-3">
            <label htmlFor={`f-${name}-search`} className="sr-only">
              {label}: search, or type your own and press Enter
            </label>
            <input
              ref={search}
              id={`f-${name}-search`}
              value={query}
              maxLength={max}
              readOnly={full}
              aria-describedby={full ? `f-${name}-full` : undefined}
              autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
              placeholder={full ? "Search the list" : "Search, or type your own and press Enter"}
              className="block w-full border-0 border-b border-grey-300 bg-transparent px-0 py-2 text-base text-ink placeholder:text-grey-400 focus:border-ink focus:outline-none"
            />
            {full && (
              <p id={`f-${name}-full`} className="mt-2 text-sm text-grey-600">
                {fullNote}
              </p>
            )}
            {typed && !listed && !full && (
              <button type="button" onClick={add} className="mt-2 text-sm text-ink underline decoration-amber decoration-2 underline-offset-4">
                Add “{typed}”
              </button>
            )}
          </div>
          <ul className="max-h-64 overflow-y-auto py-1">
            {shown.map((o) => {
              const off = full && !has(o);
              return (
                <li key={o}>
                  <label
                    className={`flex items-center gap-3 px-3 py-2 text-sm ${off ? "cursor-not-allowed text-grey-500" : "cursor-pointer text-grey-700 hover:bg-grey-50"}`}
                  >
                    <input
                      type={multiple ? "checkbox" : "radio"}
                      checked={has(o)}
                      disabled={off}
                      onChange={() => pick(o)}
                      onClick={() => !multiple && has(o) && close()}
                      className="size-4 shrink-0 accent-black"
                    />
                    {o}
                  </label>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-3 py-2 text-sm text-grey-500">Not on the list. Press Enter to add it.</li>}
          </ul>
          {(multiple || (!required && values.length > 0)) && (
            <div className="flex justify-between border-t border-grey-200 px-3 py-2 text-sm">
              {!multiple || values.length > 0 ? (
                <button type="button" onClick={() => setValues([])} className="text-grey-600 underline underline-offset-4 hover:text-ink">
                  Clear
                </button>
              ) : (
                <span />
              )}
              {multiple && (
                <button type="button" onClick={close} className="font-medium text-ink underline decoration-amber decoration-2 underline-offset-4">
                  Done
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {multiple && values.length > 0 && (
        <ul aria-label={`${label}: selected`} className="mt-3 flex flex-wrap gap-2">
          {values.map((v) => (
            <li key={v} className="flex items-center gap-1 border border-grey-300 py-1 pr-1 pl-3 text-sm text-ink">
              {v}
              <button type="button" onClick={() => pick(v)} aria-label={`Remove ${v}`} className="px-1.5 text-grey-500 hover:text-ink">
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Choose one from a list, or type your own: a single-choice ComboField. */
export const ChoiceField = (props: Omit<Parameters<typeof ComboField>[0], "multiple">) => <ComboField {...props} />;

/** Tick any number of options, and type others (comma-separated). Stored as one ", "-joined string. */
export function MultiChoiceField({
  name,
  label,
  options,
  defaultValue,
  required,
  error,
  hint,
  otherLabel = "Others, comma-separated",
  className,
}: Base & { options: readonly string[]; defaultValue?: string | null; otherLabel?: string }) {
  const values = useContext(SubmittedValues);
  const stored = splitList(defaultValue);
  const extras = stored.filter((v) => !options.some((o) => o.toLowerCase() === v.toLowerCase())).join(", ");
  const typed = values ? (values[`${name}_other`] ?? "") : extras;
  return (
    <fieldset className={`${className ?? ""} ${error ? "border-l-2 border-error pl-4" : ""}`} aria-describedby={describedBy(name, error, hint)}>
      <legend className="eyebrow text-grey-700">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </legend>
      {hint && (
        <p id={`f-${name}-hint`} className="mt-1 text-sm text-grey-500">
          {hint}
        </p>
      )}
      <div className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {options.map((o, i) => {
          const checked = values ? values[`${name}_${i}`] === "on" : stored.some((v) => v.toLowerCase() === o.toLowerCase());
          return (
            <label key={o} htmlFor={`f-${name}_${i}`} className="flex items-start gap-3 text-sm text-grey-700">
              <input id={`f-${name}_${i}`} type="checkbox" name={`${name}_${i}`} defaultChecked={checked} className="mt-0.5 size-4 shrink-0 accent-black" />
              <span>{o}</span>
            </label>
          );
        })}
      </div>
      <label htmlFor={`f-${name}_other`} className="mt-4 block text-sm text-grey-600">
        Other
      </label>
      <input
        id={`f-${name}_other`}
        name={`${name}_other`}
        defaultValue={typed}
        maxLength={200}
        placeholder={otherLabel}
        className={`${control} border-grey-300`}
      />
      {error && (
        <p id={`f-${name}-error`} className="mt-2 flex items-start gap-2 text-sm text-error">
          <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 bg-error" />
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function CheckboxField({
  name,
  label,
  defaultChecked,
  error,
}: {
  name: string;
  label: ReactNode;
  defaultChecked?: boolean;
  error?: string;
}) {
  const values = useContext(SubmittedValues);
  const checked = values ? values[name] === "on" : defaultChecked;
  return (
    <div>
      <label htmlFor={`f-${name}`} className="flex items-start gap-3 text-sm leading-relaxed text-grey-700">
        <input
          id={`f-${name}`}
          type="checkbox"
          name={name}
          defaultChecked={checked}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(name, error)}
          className={`mt-1 size-4 shrink-0 accent-black ${error ? "outline-2 outline-offset-2 outline-error" : ""}`}
        />
        <span>{label}</span>
      </label>
      {error && (
        <p id={`f-${name}-error`} className="mt-2 flex items-start gap-2 text-sm text-error">
          <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 bg-error" />
          {error}
        </p>
      )}
    </div>
  );
}

export function FormMessage({ error, ok }: { error?: string | null; ok?: string }) {
  if (!error && !ok) return null;
  return (
    <p
      role={error ? "alert" : "status"}
      className={`flex items-start gap-2 border-l-4 px-4 py-3 text-sm ${error ? "border-error bg-grey-50" : "border-ink bg-grey-50"}`}
    >
      {error ?? ok}
    </p>
  );
}

/** Hidden field that bots fill in and people never see. */
export function Honeypot() {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label>
        Website
        <input type="text" name="website_url" tabIndex={-1} autoComplete="off" />
      </label>
    </div>
  );
}
