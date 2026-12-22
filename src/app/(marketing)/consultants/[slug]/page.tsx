import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Container } from "@/components/layout/Container";
import { initials } from "@/components/sections/PersonCard";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { getConsultantPage, type ConsultantPage } from "@/lib/consultants/pages";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await getConsultantPage((await params).slug);
  if (!page) return { title: "Consultant not found" };
  return {
    title: page.name,
    description: [page.role, page.city].filter(Boolean).join(" · ") || `${page.name}, part of the Axon Arbor network.`,
  };
}

function Detail({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="border-t border-grey-200 pt-4">
      <dt className="eyebrow text-grey-600">{label}</dt>
      <dd className="mt-2 leading-relaxed whitespace-pre-line text-grey-800">{value}</dd>
    </div>
  );
}

function Profile({ page }: { page: ConsultantPage }) {
  return (
    <>
      <header className="border-b border-grey-200">
        <Container className="grid gap-10 pt-20 pb-16 sm:pt-28 sm:pb-20 lg:grid-cols-12 lg:items-end">
          <div className="relative aspect-[4/5] w-48 overflow-hidden bg-grey-100 sm:w-56 lg:col-span-3 lg:w-full">
            {page.photo ? (
              <Image src={page.photo} alt={`Portrait of ${page.name}`} fill priority sizes="(min-width: 1024px) 22vw, 224px" className="object-cover grayscale" />
            ) : (
              <div aria-hidden="true" className="flex h-full items-center justify-center">
                <span className="font-serif text-7xl text-grey-400">{initials(page.name)}</span>
              </div>
            )}
          </div>
          <div className="lg:col-span-9">
            <Eyebrow>Axon Arbor network</Eyebrow>
            <h1 className="mt-6 font-serif text-5xl leading-[1.02] tracking-[-0.02em] text-balance sm:text-6xl">{page.name}</h1>
            {page.role && <p className="eyebrow mt-4 text-grey-600">{page.role}</p>}
            {page.city && <p className="mt-2 text-grey-600">{page.city}</p>}
          </div>
        </Container>
      </header>
      <Container className="grid gap-12 py-16 sm:py-20 lg:grid-cols-12">
        <div className="lg:col-span-7">
          {page.bio && <p className="text-lg leading-relaxed text-grey-800">{page.bio}</p>}
          {page.expertise.length > 0 && (
            <ul className="mt-8 flex flex-wrap gap-2" aria-label="Areas of expertise">
              {page.expertise.map((e) => (
                <li key={e} className="border border-grey-300 px-3 py-1 text-sm">
                  {e}
                </li>
              ))}
            </ul>
          )}
        </div>
        <dl className="space-y-5 lg:col-span-5">
          <Detail label="Experience" value={page.years_experience ? `${page.years_experience}+ years` : null} />
          <Detail label="Certifications" value={page.certifications} />
          <Detail label="Clients" value={page.notable_clients} />
          <Detail label="Industries" value={page.industries} />
          <Detail label="Languages" value={page.languages} />
          <Detail label="Delivery" value={page.delivery_mode} />
        </dl>
      </Container>
      <Container className="pb-20">
        <p className="border-t border-grey-200 pt-8 text-grey-700">
          Looking for someone like {page.name.split(" ")[0]} for your team?{" "}
          <Link href="/contact" className="underline underline-offset-4">
            Talk to Axon Arbor
          </Link>
          .
        </p>
      </Container>
    </>
  );
}

// The page depends on who is live right now, so it renders on request; the header's active link needs the real path.
export const instant = false;

export default async function Page({ params }: Props) {
  const page = await getConsultantPage((await params).slug);
  if (!page) notFound();
  return <Profile page={page} />;
}
