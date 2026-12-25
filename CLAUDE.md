# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Bilimland is a Kazakh ENT (Единое Национальное Тестирование) exam-prep platform — my-test.kz (note: mytest.kz without the hyphen is an unrelated site, Miras Academy). It's a monorepo serving a Next.js web app, a Vite admin SPA, an Expo mobile app, and a Telegram Mini App, all backed by one NestJS API.

## Stack

- **Monorepo**: npm workspaces + Turbo (`turbo.json`). ⚠️ The root `package.json` is **not checked in** — see Commands.
- **API** (`apps/api`): NestJS 11, Prisma 5 → PostgreSQL, Redis (ioredis), JWT (passport-jwt), Telegraf Telegram bot, FreedomPay billing.
- **Web** (`apps/web`): Next.js 16 App Router, React 19, Tailwind v4, shadcn/ui (Radix), SWR. Package name is `mytest-v2`. **This is the current main frontend.**
- **Admin** (`apps/admin`): Vite + React 18 + Ant Design + TanStack Query + axios.
- **Mobile** (`apps/mobile`): Expo 54 / React Native 0.81, expo-router, EAS builds.
- **Shared** (`packages/shared`): framework-agnostic TS — ENT scoring, admission DTOs, validators, i18n types. Imported as `@bilimland/shared`, must be built (`dist/`) before consumers compile.
- **`apps/old_apps/`**: the **legacy Vite web app** (the LandingV3/V4 + React Router SPA that older docs describe). Kept for reference; not in the active build.

## Commands

⚠️ **There is no root `package.json`, so root-level scripts and `npx turbo` from the repo root currently fail.** Run commands inside each workspace:

```bash
# Web (Next.js) — http://localhost:3000
cd apps/web && npm run dev        # next dev
cd apps/web && npm run build      # next build

# API (NestJS) — http://localhost:${API_PORT:-3000}, global prefix /api/v1
cd apps/api && npm run dev        # nest start --watch
cd apps/api && npm run build      # nest build  (prebuild: prisma generate + build shared)
cd apps/api && npm run lint       # eslint --fix
cd apps/api && npm run test:api   # Jest e2e (test/jest-e2e.json, --runInBand)

# Admin (Vite) — http://localhost:5173
cd apps/admin && npm run dev
cd apps/admin && npm run lint     # tsc --noEmit (typecheck-only)

# Shared — build before API/admin compile
cd packages/shared && npm run build   # tsc
cd packages/shared && npm run dev     # tsc --watch

# Mobile
cd apps/mobile && npm run start   # expo start
```

> API default port and Next dev port both default to 3000 — set `API_PORT` to avoid the collision when running both.

### Database (Prisma) — run from `apps/api`

```bash
npx prisma migrate dev            # create/apply migration in dev
npm run migrate:deploy:safe       # check-migrations-safe.ts gate, then prisma migrate deploy
npx prisma generate               # regenerate client (also runs on postinstall/prebuild)
npx prisma db seed                # full seed (prisma/seed.ts)
npx prisma studio                 # DB browser
# Topic seeders: seed:math-sauat, seed:reading-sauat,
#   seed:history-kz-ent-{kk,ru}, seed:geo-ent, seed:grant-admission
```

Postgres + Redis for local dev come from `docker-compose.yml` (`docker compose up -d`).

### E2E (Playwright, repo root)

```bash
npx playwright test               # config: playwright.config.ts
npx playwright test e2e/foo.spec.ts            # single file
npx playwright test -g "name substring"        # single test by title
```

## Architecture

### Request flow

```
Web (Next.js) / Mobile (Expo) / Admin (Vite) / Telegram Mini App
        │
        ├─ Web: browser calls same-origin "/api/v1/*" → Next route handler
        │       apps/web/app/api/v1/[...path]/route.ts  (thin proxy, no business logic)
        │       forwards to NEXT_PUBLIC_API_BASE_URL (prod: https://api.my-test.kz)
        │       apps/web/app/api/media/[...path]/route.ts proxies uploaded media
        │
        └─→ NestJS API (global prefix /api/v1) → Prisma → Postgres
                                               ↕ Redis (auth OTP codes, rate limit, throttling)
                                               ↕ Telegraf (bot + channel-membership checks)
```

All clients speak the same JSON contract. The web app's `lib/api/client.ts` uses a fetch wrapper with `BASE = "/api/v1"` so the browser stays same-origin (the Next proxy avoids CORS); debugging the API directly means hitting the Nest server, not the proxy.

### apps/web (Next.js — main frontend)

- **Routing**: App Router under `app/` — route groups `(auth)/login`, `admission/`, `dashboard/`, `exam/`, `payment/`, `paywall/`, `mobile/`, plus `sitemap.ts`/`robots.ts`. Most pages are `"use client"` and fetch via SWR.
- **API layer** (`lib/api/`): `client.ts` (fetch + `ApiError` + token refresh), `auth-context.tsx`, `swr.ts`, `i18n.ts` (`localize`/`localizeDeep`), `types.ts` (API contract types), `storage.ts`, `test-session.ts`, `analytics.ts`.
- **i18n**: `lib/i18n/ui.tsx` (UI strings) + `lib/api/i18n.ts` (localizes `{ kk, ru, en }` objects coming from the API). Kazakh/Russian/English.
- **Admission/Chance**: `app/admission/page.tsx` — interactive grant estimator hitting `/admission/*`.

### apps/api (NestJS)

- **Modules** (`src/modules/`): `admission`, `admin`, `analytics`, `auth`, `billing`, `bulk-import`, `db-snapshot`, `exams`, `leaderboard`, `leads`, `notifications`, `question-appeals`, `questions`, `settings`, `subscriptions`, `telegram`, `tests`, `users`.
- **`admission` is the reference architecture**: pure domain logic in `domain/chance-cutoffs.ts` (`resolveDisplayedCutoff`, `resolveChanceRows`), persistence isolated in `infrastructure/admission.repository.ts`, and `admission.service.ts` as a thin orchestrator. Other modules don't yet follow this layering — match it for new work in `admission`.
- **Common** (`src/common/`): `guards/` (e.g. `AdminGuard`, `channel-member.guard.ts`), `interceptors/` (i18n response localization), `decorators/`, `filters/`, `config/`.
- **Endpoints**: admission → `/admission/cycles|universities|programs|cutoffs|chance/*`; public landing config → `GET /public/landing-settings`.
- **Prisma schema**: `apps/api/prisma/schema.prisma` (`User`, `Session`, `Attempt`, `GrantCutoff`, `University`, `Program`, `AdmissionCycle`, subscriptions/entitlements, etc.).

### packages/shared

Built TS package; `src/index.ts` re-exports everything. Key files: `entGrantModel.ts` (`ENT_MAX`, `ENT_THRESHOLD_2026`, `ENT_TOTAL_MAX`, `totalEntScore()`, `passesThresholds()`, `grantTierHint()`), `entQuestionScoring.ts`, `admissionCompare.ts`, `admissionApiTypes.ts`, `landingTypes.ts`, `validators/`, `constants/`.

## Key Patterns

- **ENT scoring** = 5 subjects: mathLit (max 10), readingLit (max 10), history (max 20), profile1 (max 50), profile2 (max 50) → 140 total. Use `totalEntScore()` from `@bilimland/shared` (it clamps inputs); do **not** re-sum the five fields inline — that's a recurring duplication/bug source across clients. Шектік балл thresholds live in `ENT_THRESHOLD_2026`.
- **Passing scores (проходные баллы)**: `GET /admission/cutoffs?cycleSlug=<slug>&quotaType=GRANT` → rows with `universityCode`, `programId`, `minScore`/`maxScore`/`avgScore`/`grantCount`, `quotaType`. Cycles `2023-2024`…`2026-2027` (slug = academic year, `admissionYear` = ЕНТ year). Data is computed from the official МНВО grant-holder lists — pipeline in `apps/api/prisma/data/grant-admission/README.md` (`parse_grant_holders_pdf.py` → `results/*.csv` → `npm run import:grant-admission` → `npm run seed:grant-admission`). Rural applicants are shown `min(RURAL, GRANT)` (they compete in both pools).
- **Public topic tests** (`/ent/<subject>/<topic>`, SEO): free questions with answers/explanations, no login. Data is a committed snapshot `apps/web/lib/seo/practice-tests.data.json`, rendered server-side (KaTeX in `lib/seo/practice-tests.ts`), not from the DB. `cd apps/web && npm run seo:practice-data` rebuilds it from the banks in git, `apps/api/prisma/ent-banks` (RU, single-choice, 5–10 per topic) — today that is math/physics/chemistry/biology from the OpenStax banks (`osx-*`, CC BY 4.0); re-run it after editing the banks. The other six subjects have **no bank in git**: the build carries them over from the committed snapshot unchanged (dropping one is an owner decision: `--drop=<subject-slug>`). Topic URLs are indexed — pin a renamed topic to its old slug in `TOPIC_SLUGS` in the build script; a topic that disappears is added to `lib/seo/practice-redirects.json` (308 to the subject page via `next.config.mjs`). OpenStax questions carry `source: "openstax"` and **must show the credit** (`components/exam/question-source.tsx` → `/istochniki#openstax`) wherever they appear: topic page, question of the day, Telegram post.
- **Question of the day** (`/api/qotd`, `QuestionOfDayCard`, daily Telegram quiz in `qotd-channel.service.ts`): picked deterministically by Almaty date from the snapshot — only OpenStax questions of the four subjects (`apps/web/lib/seo/qotd.ts`, tested by `cd apps/web && npm test`). Dates before `QOTD_SINCE` return 404 (their threads `qotd:<date>` discussed questions from the previous pool).
- **JWT `isAdmin` is a UI hint only** — `AdminGuard` re-reads `User.isAdmin` from the DB on every request, so privilege changes take effect immediately. Never treat the JWT claim as the security boundary.
- **Email ownership is proven by Google sign-in or by a code mailed to the address — nothing else.** Email/password signup (May–June 2026) never verified addresses and is closed (`POST /auth/register` → 400); accounts it left behind have a `passwordHash` and/or `emailVerified = false`, which proves nothing about who owns them (`hasUnprovenEmailAccess` in `common/email-ownership.ts`). The first proof takes the account back in `AuthService.signInExistingAccount` — one method for both proofs, so they always clear the same things: same user id (results and purchases stay), but password, all sessions, Telegram link + phone, push subscriptions and the parent-report link are dropped. The mailed-code proof (`POST /auth/email/request-code|verify-code`, `EmailCodeService`, off unless `AUTH_EMAIL_CODE_ENABLED=1`) is recovery only, not signup: it mails a 6-digit code (10 min, 5 tries, single use, HMAC in Redis) only to an existing account **without** a Google link, answers `{ ok: true }` for every well-formed address, and counts limits per address before the lookup so nobody can tell which addresses have accounts; passwords never come back, the code is the login. Its mail has its own daily budget (`MAIL_AUTH_DAILY_CAP`, default 20) carved out of `MAIL_DAILY_CAP` while the feature is on, so campaigns get the rest. Until a proof, such an account gets no new way in: password login is refused and `POST /notifications/telegram/link` returns 403 `GOOGLE_SIGN_IN_REQUIRED`. If you add another login factor or another long-lived per-user link, add it to that take-back and refuse it for unproven accounts. Design and trade-offs: `docs/auth-email-code-proposal.md`. Tests: `apps/api/test/auth-email-google-takeover.http.spec.ts`, `apps/api/test/auth-email-code.http.spec.ts`.
- **i18n on the wire**: the API returns `{ kk, ru, en }` objects; an interceptor localizes responses server-side and the client `localize()` handles the rest. The interceptor skips some subtrees (e.g. `/exams/`, bulk endpoints) via URL heuristics — be careful adding routes that should/shouldn't be localized.
- **Hero slides / landing config from API**: landing pages fetch `heroSlides`, `instructionVideoUrl`, social URLs from `/public/landing-settings` — not hardcoded. Slides carry `desktopImageUrl`/`tabletImageUrl`/`mobileImageUrl` (or a legacy `image` fallback).
- **Media URLs** resolve differently per app (web proxies via `/api/media`, mobile/admin use the API/files origin) — check the app's client before assuming a `/uploads/...` path renders identically everywhere.
- **Client IP / rate limits**: `@Throttle` buckets are keyed by `req.ip`, which Express derives from `X-Forwarded-For` per `trust proxy` (`apps/api/src/common/http/trust-proxy.ts`, env `TRUST_PROXY`, default `loopback`) — never read `x-forwarded-for` by hand (its first entry is browser-controlled). The web proxy (`app/api/v1/[...path]/route.ts`) drops every client-sent address header and forwards ONE `X-Forwarded-For` taken from what our nginx wrote (`lib/client-ip.ts`), and should call the API at `API_INTERNAL_URL` (e.g. `http://127.0.0.1:3001`, server-only env, set on the server): via the public `api.my-test.kz` the request re-enters from the server's own IP and every visitor shares one bucket. `apps/api/test/web-proxy-client-ip.http.spec.ts` covers it.
- **Channel membership**: several auth/users paths reconcile Telegram channel membership via the Telegraf bot; the check is duplicated across call sites — keep them consistent if you touch one.
- **SEO pages** (public server components; landing pages static, cutoff pages ISR): landing clusters `/probnyy-ent`, `/uat` (KK), `/podgotovka-k-ent`, `/ent-2027`, `/ent/[subject]`, plus real grant-cutoff pages — hubs `/prohodnoj-ball-ent` (RU) ↔ `/ubt-otu-baly` (KK) and per-university / per-program pages `/prohodnoj-ball-ent/vuz|specialnost/[slug]` ↔ `/ubt-otu-baly/zhoo|mamandyk/[slug]` (hreflang pairs, in `sitemap.ts`). They render inside `components/seo/seo-shell.tsx` (server header, breadcrumbs + BreadcrumbList, footer). Cutoff pages read prod data from `GET /admission/seo-dataset` (built by `apps/api/src/modules/admission/domain/seo-dataset.ts`, Redis-cached per admission cache version) via `loadGrantData()` in `apps/web/lib/seo/grant-cutoffs.ts`, ISR every 6 h. If the API is down **at build**, the committed snapshot `apps/web/lib/seo/grant-cutoffs.data.json` is used (regenerate with `cd apps/web && npm run seo:grant-data`; an API test asserts it equals the API output for the seed); if it is down during ISR, the error keeps the last good page. URLs resolve by code (`kaznu-27`, `b057-…`); a changed name 308-redirects the old slug. Don't decline university names in Russian copy automatically — phrase around them (short names, colons).
- **Monetization is one config, edited in admin** (`/monetization`, «Тарифы и доступ»): `site_settings.key = "monetization"` holds the free tier (N full ENT per day, default 1), which features need a subscription (`aiCoach`, `explanations`, `mistakesPractice`, `retake`), the plan catalog and AdSense settings. Types, defaults and validation live in `packages/shared/src/monetization.ts`; the API side is `MonetizationService` (`apps/api/src/modules/subscriptions/`, 15 s in-process cache) with `GET /public/monetization`, `GET|PUT /admin/monetization`. There is **no hardcoded plan list** any more — don't reintroduce one; read plans via `MonetizationService`.
- **Plan codes are stable IDs** (`PaymentOrder.planCode`, `Subscription.planType`): sold plans can only be taken off sale, not deleted/renamed. Orders and subscriptions store `planSnapshot` (price/duration/limits at purchase) — limits come from the snapshot first (`MonetizationService.planTerms`), the catalog only for legacy rows.
- **Express ENT** (`entScope: 'express'`, counts/duration in `ENT_CONFIG.express`): 4 + 4 + 8 + 2 × 8 = 32 single-choice questions, ~50 min, every item 1 point (`maxScore` 32). The review endpoint adds `entEstimate: { score, max: 140, sections }` (`estimateEntScoreFromExpress` in shared: share correct per subject × its ENT max). It is the web default for users with no finished ENT session. Express rows are **not** full ENT results — leaderboard, profile stats and the goal/score projection only take 120-question / 140-point sessions; keep that filter if you touch those queries.
- **Free daily ENT** is a `free_daily` `UserExamEntitlement` (tier `free`, daily limit = config, no total) handled by `AccessService` in every engine mode (LEGACY/DUAL/V2). Paid attempts are spent first; the free attempt is a deterministic "test of the day" (seed includes the Almaty date). `POST /tests/start` pre-checks access before generating; denials are 400 `{ message/code: DAILY_LIMIT_REACHED | TOTAL_LIMIT_EXHAUSTED | NO_ENTITLEMENT, nextAllowedAt }` — the web shows `AttemptLimitDialog` (wait-or-pay) from it.
- **Daily practice & study plan** (`apps/api/src/modules/study`, layered like `admission`): `POST /study/daily` + `/study/daily/:id/answer`, `GET /study/overview`, `PATCH /study/profile` (`users.study_profile`: profile pair, ENT date). Mistakes return after 1/3/7 days (`domain/review-schedule.ts`). A set is a `test_sessions` row with status **`practice`** (`modules/tests/session-status.ts`): it is not a test — any new query over sessions without a status filter must exclude it; only mistakes, reviews and streaks read it. Set sizes come from the monetization config (`dailyPractice`).
- **Answer options keep their ids**: past answers reference them. Edit a question through `planAnswerOptionChanges` (`questions/domain/answer-options.ts`), never delete-and-recreate. After a key fix the admin runs «Пересчитать прошлые тесты» (`POST /admin/questions/:id/rescore`).
- **Exam answers on the web** go through the device outbox (`apps/web/lib/exam/answer-outbox.ts`, `use-exam-session.ts`): the screen shows server answers with unsent ones on top. Don't copy answers into component state.
- **First express ENT is free** (does not consume the attempt), later ones are not.
- **Design tokens** (`apps/web/app/globals.css`): `accent` is for shapes only, coral text is `accent-strong`, coral fills under text `accent-solid`, statuses `success|warning|info|destructive`. Raw palette classes and `font-serif` fail `npm test`; so does a Russian UI string without a Kazakh translation. Font is Onest: Manrope has no Қ Ғ Ң Ұ Ә. `ScoreScale` («шкала 140») is the shared way to show an ENT score.
- **Premium gating**: put `@UseGuards(PremiumGuard)` + `@PremiumFeature('<key>')` on paid routes; the guard lets everyone through when admin made that feature free. On the web use `usePremiumAccess().can(key)` instead of checking `hasActiveSubscription` directly.
- **Lifecycle notifications** (`apps/api/src/modules/notifications/`): campaigns in `notification-campaigns.ts` (array order = run priority), audiences in `notifications.service.ts`, scheduler every `NOTIFICATIONS_POLL_INTERVAL_MINUTES`. Channels: web push (VAPID, `push_subscriptions`), Telegram, email (nodemailer SMTP, `MAIL_DAILY_CAP`/day in Redis) — each user gets **one** channel per campaign, preference push → telegram → email; deliveries have `channel`, dedupe key gets `:push`/`:email` (Telegram keeps the bare key). Channels without env (`VAPID_*`, `SMTP_HOST`) are off. Email only to Google-verified emails, never after `users.email_opt_out_at` (signed `GET|POST /notifications/unsubscribe?t=` + `List-Unsubscribe`). New campaigns are seeded **inactive** (`defaultActive: false`) — admins switch them on in «Рассылки». 24 h cross-campaign cooldown except event-driven ones (`bypassGlobalCooldown`); per-campaign `frequencyCap`. Audiences have age ceilings — keep them, otherwise a new channel mass-mails old accounts.
- **Telegram connect for web accounts**: `POST /notifications/telegram/link` → `t.me/<bot>?start=link_<signed token>`; the bot's `/start` links the chat to that account and sets `users.telegram_linked_at`. Such accounts are **exempt from the channel gate** (`common/channel-gate.ts` — use `isChannelGateExempt` in every membership check).
- **Parent pays by link** (`/pay/<token>`): a student shares a 30-day link (`POST /billing/parent-pay-link`, buttons in the billing modal → «Родитель» and on the Kaspi invoice page); the parent opens it without login, picks a plan and creates the Kaspi payment themself (`/public/parent-pay/:token[/checkout|/orders/:id]`, `apps/api/src/modules/billing/parent-pay/`, DTOs in `packages/shared/src/parentPay.ts`). Never hand a parent the Kaspi QR link itself — it lives 5 minutes. The token is an HMAC over the user id + expiry (`PARENT_PAY_SECRET`, falls back to `JWT_SECRET`); the page is `noindex` + `no-referrer` and the public DTO exposes only first name, plan, amount, masked phone and a `*.kaspi.kz` link. Abuse guard is IP-independent: Redis daily limits per student (12 checkouts, 4 distinct phones per Almaty day).
- **Kaspi order lifetime**: `createKaspiCheckout` reuses only a *fresh* pending order of the same plan and method (invoice ≤ 30 min, QR with ≥ 60 s left) and cancels the user's other pending invoices (`superseded`); an invoice nobody paid is cancelled in Kaspi after 48 h and closed locally after 7 days; orders without a numeric `provider_order_id` are cancelled locally instead of blocking the plan.
- **Ads**: `components/ads/ad-slot.tsx` (`<AdSlot placement="results|dashboard|content" />`) renders nothing until AdSense is configured in admin; hidden for subscribers when `hideForPremium`; lazy-loaded; never inside the exam or in dialogs (AdSense policy). `/ads.txt` (also used for AdSense site verification) is generated from the same config — don't add a fetch to the root layout for it, that turns every static page into ISR.
- **Parent report** (`/progress/<token>`, «Отправить отчёт родителям»): the student shares a private link from the dashboard card / result page (`components/parent-report/send-to-parent.tsx`); the parent sees aggregates only (first name, last 8 ENT attempts, full-ENT best/latest/change, 7-day count, top-3 lost-point subjects of the latest full ENT, goal gap, paid yes/no). API module `parent-report` (admission-style layering): `POST|GET|DELETE /users/me/parent-report-link`, public `GET /public/parent-report/:token` (throttled, 60 s Redis cache). Token = HMAC (key `PARENT_REPORT_SECRET` or `JWT_SECRET`, purpose-separated) over user id + a random per-user version kept in Redis `parent-report:link:<userId>`; revoke = delete the key (fails closed if Redis is wiped). «Full ENT» = `statisticsFormat(...) === 'exam'` (120 questions, 140 points, `entScope` full) — never mix partial/remediation sessions into those figures. Analytics paths strip the token (`analyticsPath`).

## CI

`.github/workflows/checks.yml` runs on PRs and before every deploy: API types + Jest on Postgres/Redis, web `npm run typecheck` + `npm test`, and `e2e/student-journey.spec.ts` (sign-in → express → leave/return → offline → result → practice). DB-backed specs need `EXAM_TEST_DATABASE_URL` / `SOCIAL_TEST_DATABASE_URL`. Prod runs the access engine in DUAL (`SUBSCRIPTION_ENGINE_V2`); set it locally too, the default is LEGACY.

## Notes

- `AGENTS.md` is a parallel (Codex) instruction file and is currently **out of date** (still describes the old Vite web app). Update it alongside CLAUDE.md if you change project facts.
- `docs/architecture-review.md` is a detailed senior-engineer refactoring review (duplication, mega-services, perf hot paths). Useful context for larger refactors.
- Dev/test auth shortcuts (fixed OTP) exist in `auth.service.ts` — verify they're disabled in production before relying on auth behavior.
