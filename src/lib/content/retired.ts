import type { ContentKey } from "@/content/registry";

/**
 * Earlier code defaults of sections whose default copy has since changed.
 *
 * Publishing saves every section, so an untouched section is stored with the
 * old default text and would hide the new one. When a stored section still
 * equals one of these exactly, the new default is used instead. Sections an
 * admin actually edited never match, so their edits always win.
 */
export const RETIRED_DEFAULTS: Partial<
  Record<ContentKey, Record<string, unknown[]>>
> = {
  home: {
    meta: [
      {
        title: "Learning & Development Solutions",
        description:
          "Axon Arbor replaces 8–10 fragmented L&D vendors with one partner: assessment, capability building, leadership journeys, coaching and culture, designed and delivered as one ecosystem.",
        path: "/",
      },
      {
        title: "Curated people development experts",
        description:
          "Axon Arbor brings all your people development needs under one roof: a curated list of trainers, facilitators, coaches and speakers with two decades of experience or more, matched to your brief. Join the waitlist.",
        path: "/",
      },
    ],
    problem: [
      {
        eyebrow: "The problem",
        heading: "The Hidden Cost of Fragmented Learning",
        lede: "Most CLOs and CHROs juggle eight to ten learning vendors at once. Each one solves a slice of the problem. None of them sees the whole.",
        stat: { value: "8–10", label: "vendors on a typical CLO’s roster" },
        resolvedStat: {
          value: "1",
          label: "partner. One connected ecosystem.",
        },
        vendors: [
          "Leadership",
          "Compliance",
          "POSH",
          "Culture",
          "Coaching",
          "Assessments",
          "E-learning",
          "Speakers",
          "Offsites",
          "DEI&B",
        ],
        painPoints: [
          {
            title: "The silo effect",
            body: "Every vendor works in isolation, with its own brief, its own calendar and its own idea of success.",
            vendors: [4, 6, 7, 8],
          },
          {
            title: "No single view of impact",
            body: "Data sits with each provider in a different format, so no one can say what learning is doing for the business.",
            vendors: [5, 6, 4],
          },
          {
            title: "Uneven vendor quality",
            body: "Standards vary from one partner to the next, and so does the experience of your people.",
            vendors: [1, 2, 7, 9],
          },
          {
            title: "Weak integration",
            body: "Leadership, compliance and culture programmes rarely connect, so one never reinforces another.",
            vendors: [0, 1, 3],
          },
        ],
        resolution:
          "Axon Arbor exists to turn learning into a business advantage: a strategic driver of organisational success, not a reactive function.",
        hubLabel: "Axon Arbor",
      },
    ],
    // Before the 22 Dec call: waitlist wording, Woman-owned in the hero, repeated headings.
    hook: [
      {
        eyebrow: ["Learning", "Leadership", "Belonging"],
        heading: ["Not crowded.", "Curated."],
        lede: "Axon Arbor brings all your people development needs under one roof: a curated list of trainers, facilitators, coaches and speakers with two decades of experience or more, matched to your brief.",
        backdrop: {
          video: "/video/hero-close-16x9.mp4",
          videoMobile: "/video/hero-close-9x16.mp4",
          poster: "/video/hero-close-16x9.jpg",
          posterMobile: "/video/hero-close-9x16.jpg",
        },
        hire: {
          eyebrow: "For organisations",
          label: "I want to hire a coach or facilitator",
          href: "/join/company",
          backdrop: {
            video: "/video/hero-relief-16x9.mp4",
            videoMobile: "/video/hero-relief-9x16.mp4",
            poster: "/video/hero-relief-16x9.jpg",
            posterMobile: "/video/hero-relief-9x16.jpg",
          },
        },
        work: {
          eyebrow: "For experts",
          label: "I want to join as an expert",
          href: "/join/consultant",
          backdrop: {
            video: "",
            videoMobile: "",
            poster: "",
            posterMobile: "",
          },
        },
        waitlist: {
          label: "Join the waitlist",
          href: "#join",
        },
        trust: ["Woman-owned"],
      },
    ],
    curated: [
      {
        eyebrow: "Not crowded but curated",
        heading:
          "One partner. A curated network. The right expert for every brief.",
        lede: "A handpicked network of domain and subject matter experts who have spent decades honing their knowledge and skills. We understand your need, recommend the right expert, and stay accountable through delivery.",
        tiles: [
          {
            title: "Curated, not crowded",
            body: "Every expert is reviewed by people who know this market. No 1,000-name LinkedIn search.",
            icon: "",
          },
          {
            title: "The Axon Arbor promise",
            body: "One standard of excellence on every engagement, and one team accountable for it.",
            icon: "",
          },
          {
            title: "Outside-in perspective",
            body: "Fresh expertise beyond the three to five consultants you always use.",
            icon: "",
          },
          {
            title: "Supplier diversity",
            body: "A woman-owned business with more women than men in our network, supporting your ESG and DEI goals.",
            icon: "",
          },
          {
            title: "Local experts, lower cost",
            body: "A facilitator in your city means no flights or hotel stays.",
            icon: "",
          },
          {
            title: "One partner, every need",
            body: "Assessments, workshops, coaching, speakers, offsites and DEI: one partner instead of ten.",
            icon: "",
          },
        ],
        stats: [
          {
            value: "20+",
            label: "years: the minimum experience of our experts",
            show: true,
          },
          {
            value: "",
            label: "lower cost per programme",
            show: false,
          },
          {
            value: "",
            label: "hours of L&D admin saved per request",
            show: false,
          },
          {
            value: "",
            label: "days to a shortlist",
            show: false,
          },
        ],
        programmesLink: {
          label: "See all programmes",
          href: "/programmes",
        },
      },
    ],
    howItWorks: [
      {
        eyebrow: "How it works",
        heading: "From brief to the right expert, with one partner throughout.",
        lede: "For organisations. Five steps, and Axon Arbor stays with you at every step.",
        steps: [
          {
            title: "Tell us about your organisation",
            body: "Your team size, location and what you’re looking to solve.",
            icon: "",
          },
          {
            title: "Describe what you need",
            body: "In your own words, for example “team building for 40 mid-level managers in Pune”.",
            icon: "",
          },
          {
            title: "We shortlist three relevant experts",
            body: "From our reviewed network, with why each could be a good fit.",
            icon: "",
          },
          {
            title: "An Axon Arbor expert helps you choose",
            body: "A free 30-minute discovery call to find the right one.",
            icon: "",
          },
          {
            title: "Meet, decide, deliver",
            body: "A three-way call with you, the expert and Axon Arbor, then delivery and feedback from both sides.",
            icon: "",
          },
        ],
        note: "Contact always goes through Axon Arbor, so quality and accountability stay with us.",
      },
    ],
    demo: [
      {
        show: true,
        eyebrow: "See it in action",
        heading: "See how it works in one minute.",
        lede: "",
        media: {
          video: "/video/demo-16x9.mp4",
          videoMobile: "/video/demo-9x16.mp4",
          poster: "/video/demo-16x9.jpg",
          posterMobile: "/video/demo-9x16.jpg",
          captions: "",
        },
        cta: {
          label: "Join the waitlist",
          href: "#join",
        },
      },
    ],
    join: [
      {
        heading: "Be among the first.",
        body: "Join the waitlist and we’ll be in touch before launch.",
        doors: [
          {
            eyebrow: "For organisations",
            label: "Register your organisation",
            body: "Company email only. We verify every organisation, usually within one working day.",
            href: "/join/company",
          },
          {
            eyebrow: "For experts",
            label: "Join as an expert",
            body: "Create your profile. Our team reviews it before it goes live, and your identity stays private.",
            href: "/join/consultant",
          },
        ],
        secondary: {
          label: "Rather talk now? Schedule a consultation",
          href: "/contact",
        },
      },
    ],
  },
  site: {
    // Before the 22 Dec call: the header button said "Join the waitlist".
    headerCta: [
      {
        label: "Join the waitlist",
        href: "/#join",
      },
    ],
  },
};
