/** Files and links a consultant adds for Axon Arbor's review. Never shown to companies. */

export type AttachmentKind = "cv" | "certificate" | "work_sample" | "testimonial";

export type Attachment = {
  id: string;
  kind: AttachmentKind;
  name: string;
  /** A file in the private bucket… */
  path?: string;
  /** …or a link the consultant pasted. */
  url?: string;
  added_at: string;
};

export const ATTACHMENT_KINDS: { kind: AttachmentKind; label: string; hint: string; max: number; links: boolean }[] = [
  { kind: "cv", label: "CV", hint: "One file. A new upload replaces the old one.", max: 1, links: false },
  { kind: "certificate", label: "Certificates", hint: "Copies of the certifications you listed.", max: 10, links: false },
  { kind: "work_sample", label: "Samples of work", hint: "Files, or links to decks, videos or articles.", max: 10, links: true },
  { kind: "testimonial", label: "Client testimonials", hint: "Letters or screenshots, or links to recommendations.", max: 10, links: true },
];

export const ATTACHMENT_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

export const isAttachmentKind = (value: unknown): value is AttachmentKind => ATTACHMENT_KINDS.some((k) => k.kind === value);
