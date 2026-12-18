const NETWORK_PHOTO = /^\/people\/network\/([a-z0-9-]{2,80})\.webp$/;

/** "Dr. Archana Gupta" → "dr-archana-gupta". */
export function nameSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** The About page's portraits are named by slug, so the photo gives the consultant's page address. */
export const photoSlug = (src: string | null | undefined) => (src ? (NETWORK_PHOTO.exec(src)?.[1] ?? null) : null);

export const consultantPath = (slug: string) => `/consultants/${slug}`;
