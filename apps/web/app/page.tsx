import type { Metadata } from "next"
import { PromoBar } from "@/components/landing/promo-bar"
import { SiteHeader } from "@/components/landing/site-header"
import { Hero } from "@/components/landing/hero"
import { HowItWorks } from "@/components/landing/how-it-works"
import { Subjects } from "@/components/landing/subjects"
import { Pricing } from "@/components/landing/pricing"
import { FamiliesAndSchools } from "@/components/landing/families-and-schools"
import { FAQ, faqs } from "@/components/landing/faq"
import { SiteFooter } from "@/components/landing/site-footer"
import { MobileStickyCta } from "@/components/landing/mobile-sticky-cta"
import { ScoreCheck } from "@/components/seo/grant/score-check"
import { loadGrantData, programName } from "@/lib/seo/grant-cutoffs"
import { GRANT_ROUTES } from "@/lib/seo/grant-routes"
import { landingQuestions } from "@/lib/seo/landing-questions"

// Проходные баллы для «хватит ли на грант» — как на страницах /prohodnoj-ball-ent.
export const revalidate = 21600

export const metadata: Metadata = {
  // No hreflang here: the Kazakh counterpart of /uat is /probnyy-ent (they point at
  // each other), and a one-way "/" → "/uat" pair is ignored by Google anyway.
  alternates: {
    canonical: "/",
  },
}

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: { "@type": "Answer", text: item.a },
  })),
}

export default async function Page() {
  const grants = await loadGrantData()
  return (
    <main className="min-h-screen bg-background text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <PromoBar />
      <SiteHeader />
      <Hero questions={landingQuestions()} />
      <section id="grant" className="scroll-mt-20 border-b border-border/60 bg-secondary/40">
        <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 sm:py-20">
          <ScoreCheck
            items={grants.programOverview().map(({ program, lowest, grants: count }) => ({
              key: program.code,
              label: programName(program, "ru"),
              href: GRANT_ROUTES.ru.program(program.slug),
              min: lowest,
              grants: count,
            }))}
            kind="program"
            lang="ru"
            source="landing"
            latestYear={grants.latestYear}
          />
        </div>
      </section>
      <HowItWorks />
      <Subjects />
      <Pricing />
      <FamiliesAndSchools />
      <FAQ />
      <SiteFooter />
      <MobileStickyCta />
    </main>
  )
}
