import "server-only";
import { ACCOUNT_TABLES, type ConsultantProfile } from "@/lib/accounts/data";
import { getContent } from "@/lib/content";
import { ROSTER_TABLE } from "@/lib/admin/roster";
import { createServiceClient } from "@/lib/supabase/admin";
import { nameSlug, photoSlug } from "./slug";

/*
 * Each consultant's public page, /consultants/<slug> (Richa, 18 Dec). A live,
 * consented profile shows its own details; until then a consultant from the
 * About page shows what the About page already says about them. Contact
 * details, rates and availability are never shown.
 */

/** The page shown for a consultant: public details only. */
export type ConsultantPage = {
  slug: string;
  name: string;
  role: string | null;
  photo: string | null;
  bio: string | null;
  expertise: string[];
  years_experience: number | null;
  city: string | null;
  languages: string | null;
  industries: string | null;
  certifications: string | null;
  notable_clients: string | null;
  delivery_mode: string | null;
};

const db = () => createServiceClient();

type RosterLink = { slug: string; photo_path: string | null; account_id: string | null };

/** The address of a consultant's page: the About page's one for the imported network, otherwise from the name. */
export async function consultantSlug(accountId: string, fullName: string): Promise<string> {
  const { data } = await db().from(ROSTER_TABLE).select("slug, photo_path, account_id").eq("account_id", accountId).maybeSingle();
  const roster = data as RosterLink | null;
  return roster ? (photoSlug(roster.photo_path) ?? roster.slug) : nameSlug(fullName);
}

/** A profile that may be shown: live, consented, on an approved account. */
async function liveProfile(accountId: string): Promise<ConsultantProfile | null> {
  const [{ data: profile }, { data: account }] = await Promise.all([
    db().from(ACCOUNT_TABLES.consultants).select("*").eq("account_id", accountId).eq("profile_status", "live").eq("consent", true).maybeSingle(),
    db().from(ACCOUNT_TABLES.accounts).select("id").eq("id", accountId).eq("status", "approved").maybeSingle(),
  ]);
  return profile && account ? (profile as ConsultantProfile) : null;
}

export async function getConsultantPage(slug: string): Promise<ConsultantPage | null> {
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) return null;
  const [about, roster] = await Promise.all([
    getContent("about"),
    db().from(ROSTER_TABLE).select("slug, photo_path, account_id").or(`slug.eq.${slug},photo_path.eq./people/network/${slug}.webp`).limit(1),
  ]);
  const listed = about.facilitators.people.find((p) => photoSlug(p.image?.src) === slug);
  const link = ((roster.data ?? []) as RosterLink[])[0];

  let profile = link?.account_id ? await liveProfile(link.account_id) : null;
  if (!profile && !link) {
    // Someone who joined on their own: found by name.
    const { data } = await db().from(ACCOUNT_TABLES.consultants).select("account_id, full_name").eq("profile_status", "live").eq("consent", true);
    const match = (data ?? []).find((p) => nameSlug(p.full_name as string) === slug);
    if (match) profile = await liveProfile(match.account_id as string);
  }

  if (profile) {
    return {
      slug,
      name: profile.full_name,
      role: profile.expertise.slice(0, 2).join(" & ") || (listed?.role ?? null),
      photo: profile.photo_url ?? listed?.image?.src ?? link?.photo_path ?? null,
      bio: profile.bio || listed?.bio || null,
      expertise: profile.expertise,
      years_experience: profile.years_experience,
      city: profile.city,
      languages: profile.languages,
      industries: profile.industries,
      certifications: profile.certifications,
      notable_clients: profile.notable_clients,
      delivery_mode: profile.delivery_mode,
    };
  }
  if (!listed) return null;
  return {
    slug,
    name: listed.name,
    role: listed.role ?? null,
    photo: listed.image?.src ?? null,
    bio: listed.bio || null,
    expertise: [],
    years_experience: null,
    city: null,
    languages: null,
    industries: null,
    certifications: null,
    notable_clients: null,
    delivery_mode: null,
  };
}
