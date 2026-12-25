"use client"

import { useUiI18n } from "@/lib/i18n/ui"
import { rememberInvite, rememberLoginNext } from '@/lib/api/login-return'

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import {
  ChevronRight,
  Clock,
  FileText,
  Globe2,
  GraduationCap,
  Headset,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Radio,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  UserCircle,
  Users,
} from "lucide-react"
import { useAuth } from "@/lib/api/auth-context"
import { Spinner } from "@/components/ui/spinner"
import { Logo } from "@/components/landing/logo"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { resolveMediaUrl } from "@/lib/api/client"
import { localize } from "@/lib/api/i18n"
import { LanguageSwitcher } from "@/components/language-switcher"
import { ThemeToggle } from "@/components/theme-toggle"
import { useSupportHref } from "@/lib/api/support"
import { markSocialSeen, useSocialActivity } from "@/components/social/use-social-activity"
import { useUnreadMessages } from "@/components/social/use-unread"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"

type NavItem = {
  href: string
  label: string
  mobileLabel?: string
  icon: React.ElementType
  primary?: boolean
  /** Custom active-state rule; defaults to a prefix match on `href`. */
  match?: (pathname: string, userId?: string) => boolean
  showUnread?: boolean
  /** Бейдж «ответили / подписались» с прошлого визита в ленту. */
  showActivity?: boolean
}

const isOwnProfile = (pathname: string, userId?: string) =>
  pathname === "/dashboard/profile" || (!!userId && pathname === `/dashboard/profile/${userId}`)
const isOtherProfile = (pathname: string, userId?: string) =>
  pathname.startsWith("/dashboard/profile/") && !isOwnProfile(pathname, userId)
const isFeed = (pathname: string) =>
  pathname === "/dashboard/community" ||
  pathname.startsWith("/dashboard/community/post/") ||
  pathname.startsWith("/dashboard/community/invite/")
const isPeople = (pathname: string, userId?: string) =>
  pathname.startsWith("/dashboard/community/people") || isOtherProfile(pathname, userId)
/** On mobile the community tab covers the whole social area. */
const isCommunityArea = (pathname: string, userId?: string) =>
  isFeed(pathname) ||
  isPeople(pathname, userId) ||
  pathname.startsWith("/dashboard/messages") ||
  pathname === "/dashboard/global-chat"

type NavSection = {
  section: string
  items: NavItem[]
}

const navSections: NavSection[] = [
  {
    section: "Учёба",
    items: [
      { href: "/dashboard", label: "Обзор", mobileLabel: "Обзор", icon: LayoutDashboard, primary: true },
      { href: "/dashboard/exams", label: "Экзамены", mobileLabel: "Тесты", icon: FileText, primary: true },
      { href: "/dashboard/mistakes", label: "Мои ошибки", mobileLabel: "Ошибки", icon: Target, primary: true },
    ],
  },
  {
    section: "Аналитика",
    items: [
      { href: "/dashboard/admission", label: "Шанс поступления", icon: GraduationCap },
      { href: "/dashboard/leaderboard", label: "Лидерборд", icon: Trophy },
      { href: "/dashboard/stats", label: "Статистика", icon: TrendingUp },
      { href: "/dashboard/history", label: "История", icon: Clock },
    ],
  },
  {
    section: "Сообщество",
    items: [
      { href: "/dashboard/community", label: "Лента", mobileLabel: "Лента", icon: Globe2, primary: true, match: isFeed, showActivity: true },
      { href: "/dashboard/community/people", label: "Люди", icon: Users, match: isPeople },
      { href: "/dashboard/messages", label: "Сообщения", icon: MessageCircle, showUnread: true },
      { href: "/dashboard/global-chat", label: "Глобальный чат", icon: Radio },
    ],
  },
  {
    section: "Аккаунт",
    items: [
      { href: "/dashboard/billing", label: "Тарифы", icon: Sparkles },
      { href: "/dashboard/profile", label: "Профиль", icon: UserCircle, match: isOwnProfile },
    ],
  },
]

const navigation = navSections.flatMap((s) => s.items)
const primaryNavigation = navigation.filter((item) => item.primary)
const secondaryNavigation = navigation.filter((item) => !item.primary)

const CHANNEL_GATE_PATH = "/dashboard/channel-gate"

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { locale } = useUiI18n()
  const router = useRouter()
  const pathname = usePathname()
  const { user, isAuthenticated, isLoading, signOut } = useAuth()
  const [moreOpen, setMoreOpen] = useState(false)
  const unread = useUnreadMessages(isAuthenticated && user?.isChannelMember !== false)
  const supportHref = useSupportHref()
  const activity = useSocialActivity(isAuthenticated && user?.isChannelMember !== false)
  useEffect(() => {
    if (pathname.startsWith("/dashboard/community")) markSocialSeen()
  }, [pathname])

  useEffect(() => {
    if (!isLoading && !isAuthenticated) { rememberInvite(pathname); rememberLoginNext(`${pathname}${window.location.search}`); router.replace("/login") }
  }, [isAuthenticated, isLoading, router, pathname])

  useEffect(() => {
    if (
      !isLoading &&
      isAuthenticated &&
      user?.telegramId &&
      user.isChannelMember === false &&
      pathname !== CHANNEL_GATE_PATH
    ) {
      router.replace(CHANNEL_GATE_PATH)
    }
  }, [isAuthenticated, isLoading, pathname, router, user?.isChannelMember, user?.telegramId])

  useEffect(() => {
    setMoreOpen(false)
  }, [pathname])

  if (isLoading || !isAuthenticated) {
    return (
      <div className="min-h-svh flex items-center justify-center">
        <Spinner className="size-6" />
      </div>
    )
  }

  if (user?.telegramId && user.isChannelMember === false && pathname !== CHANNEL_GATE_PATH) {
    return (
      <div className="min-h-svh flex items-center justify-center">
        <Spinner className="size-6" />
      </div>
    )
  }

  const firstLastName = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim()
  const fullNameStr = firstLastName || localize(user?.fullName, locale)
  const displayName =
    fullNameStr || user?.telegramUsername || user?.username || user?.phone || "U"
  const initials = displayName.toString().slice(0, 2).toUpperCase()
  const isActive = (item: NavItem) =>
    item.match
      ? item.match(pathname, user?.id)
      : item.href === "/dashboard"
        ? pathname === "/dashboard"
        : pathname.startsWith(item.href)
  const isPrimaryActive = (item: NavItem) =>
    item.href === "/dashboard/community" ? isCommunityArea(pathname, user?.id) : isActive(item)
  const isMoreRoute = !primaryNavigation.some(isPrimaryActive)
  const unreadLabel = unread > 99 ? "99+" : String(unread)

  return (
    <div className="min-h-svh bg-secondary/30">
      <a
        href="#dashboard-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-foreground focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-background focus:shadow-lg"
      >
        Перейти к содержимому
      </a>
      {/* Mobile app bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border/80 bg-background/85 px-4 backdrop-blur-xl lg:hidden">
        <Link href="/dashboard" className="flex items-center gap-2">
          <Logo />
          <span className="text-base font-semibold lowercase">mytest</span>
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link
            href="/dashboard/profile"
            aria-label="Открыть профиль"
            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <Avatar className="size-9 border border-border">
              <AvatarImage src={resolveMediaUrl(user?.avatarUrl)} alt="" />
              <AvatarFallback className="text-xs font-semibold">{initials}</AvatarFallback>
            </Avatar>
          </Link>
        </div>
      </header>

      <div className="flex">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-svh w-64 shrink-0 flex-col border-r border-border/70 bg-background/80 backdrop-blur-xl lg:flex">
          <div className="flex h-14 items-center border-b border-border/70 px-5">
            <Link href="/dashboard" className="flex items-center gap-2">
              <Logo />
              <span className="text-base font-semibold lowercase">mytest</span>
            </Link>
          </div>

          <nav className="flex-1 overflow-y-auto p-3" aria-label="Основная навигация">
            <div className="flex flex-col gap-4">
              {navSections.map((section) => (
                <div key={section.section}>
                  <p className="mb-1.5 px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {section.section}
                  </p>
                  <ul className="flex flex-col gap-0.5">
                    {section.items.map((item) => {
                      const Icon = item.icon
                      const active = isActive(item)
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                              active
                                ? "border-l-2 border-accent bg-accent/10 text-accent-strong font-semibold shadow-xs"
                                : "text-foreground/70 hover:bg-secondary/80 hover:text-foreground",
                            )}
                          >
                            <Icon className="size-4 shrink-0" aria-hidden="true" />
                            <span className="flex-1">{item.label}</span>
                            {item.showUnread && unread > 0 && (
                              <UnreadBadge label={unreadLabel} />
                            )}
                            {item.showActivity && activity > 0 && (
                              <UnreadBadge label={activity > 99 ? "99+" : String(activity)} />
                            )}
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </nav>

          <div className="border-t border-border/70 p-3">
            <div className="mb-3 flex items-center gap-2">
              <LanguageSwitcher className="flex-1 justify-center rounded-xl" />
              <ThemeToggle showLabel className="flex-1 justify-center" />
            </div>
            <a
              href={supportHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mb-1 flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Headset className="size-4" aria-hidden="true" />
              Написать в поддержку
            </a>
            <Link
              href="/dashboard/profile"
              className="flex items-center gap-3 rounded-xl p-2 transition-all duration-200 hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Avatar className="size-9 border border-border/60">
                <AvatarImage src={resolveMediaUrl(user?.avatarUrl)} alt={initials} />
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm font-medium">
                  {displayName === "U" ? "Профиль" : displayName}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {user?.phone || user?.telegramUsername || ""}
                </p>
              </div>
            </Link>
            <button
              onClick={() => {
                signOut()
                router.replace("/")
              }}
              className="mt-2 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <LogOut className="size-4" aria-hidden="true" />
              Выйти
            </button>
          </div>
        </aside>

        <main id="dashboard-content" className="min-w-0 flex-1 pb-24 lg:pb-0">
          <div className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">{children}</div>
        </main>
      </div>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/90 px-2 pb-[max(0.45rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-12px_35px_-24px_oklch(0.18_0.012_60_/_0.45)] backdrop-blur-xl lg:hidden"
        aria-label="Быстрая навигация"
      >
        <ul className="grid grid-cols-5">
          {primaryNavigation.map((item) => {
            const Icon = item.icon
            const active = isPrimaryActive(item)
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold transition-all duration-200 active:scale-95",
                    active
                      ? "bg-accent/10 text-accent-strong font-bold"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="relative">
                    <Icon className={cn("size-5 transition-transform duration-200", active && "scale-110")} aria-hidden="true" />
                    {item.href === "/dashboard/community" && (unread > 0 || activity > 0) && (
                      <span className="absolute -right-1 -top-0.5 size-2 animate-pop rounded-full bg-accent ring-2 ring-background" aria-label={activity > 0 ? "Новые ответы в ленте" : "Непрочитанные сообщения"} />
                    )}
                  </span>
                  {item.mobileLabel}
                </Link>
              </li>
            )
          })}
          <li>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-expanded={moreOpen}
              aria-controls="dashboard-more-menu"
              className={cn(
                "flex min-h-12 w-full flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold transition-all duration-200 active:scale-95",
                moreOpen || isMoreRoute
                  ? "bg-accent/10 text-accent-strong font-bold"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <MoreHorizontal className={cn("size-5 transition-transform duration-200", (moreOpen || isMoreRoute) && "scale-110")} aria-hidden="true" />
              Ещё
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent
          id="dashboard-more-menu"
          side="bottom"
          className="max-h-[85svh] gap-0 rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden"
        >
          <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-border" aria-hidden="true" />
          <SheetHeader className="border-b border-border px-5 pb-4 pt-3 text-left">
            <SheetTitle>Ещё</SheetTitle>
            <SheetDescription>Аккаунт и дополнительные разделы</SheetDescription>
          </SheetHeader>

          <div className="overflow-y-auto px-3 py-3">
            <Link
              href="/dashboard/profile"
              className="mb-3 flex items-center gap-3 rounded-2xl bg-secondary/70 p-3 transition-colors hover:bg-secondary"
            >
              <Avatar className="size-11 border border-border bg-background">
                <AvatarImage src={resolveMediaUrl(user?.avatarUrl)} alt={initials} />
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="truncate font-semibold">{displayName === "U" ? "Профиль" : displayName}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {user?.phone || user?.telegramUsername || "Открыть профиль"}
                </p>
              </div>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </Link>

            <nav aria-label="Дополнительные разделы">
              <ul className="stagger flex flex-col gap-1">
                {secondaryNavigation
                  .filter((item) => !primaryNavigation.some((primary) => primary.href === item.href))
                  .map((item) => {
                    const Icon = item.icon
                    const active = isActive(item)
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={() => setMoreOpen(false)}
                          className={cn(
                            "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                            active
                              ? "bg-accent/10 text-accent-strong font-semibold"
                              : "text-foreground hover:bg-secondary",
                          )}
                        >
                          <span
                            className={cn(
                              "flex size-8 items-center justify-center rounded-lg",
                              active ? "bg-accent-solid text-accent-foreground" : "bg-secondary text-foreground",
                            )}
                          >
                            <Icon className="size-4" aria-hidden="true" />
                          </span>
                          <span className="flex-1">{item.label}</span>
                          {item.showUnread && unread > 0 && <UnreadBadge label={unreadLabel} />}
                          {item.showActivity && activity > 0 && <UnreadBadge label={activity > 99 ? "99+" : String(activity)} />}
                          <ChevronRight className="size-4 opacity-60" aria-hidden="true" />
                        </Link>
                      </li>
                    )
                  })}
              </ul>
            </nav>

            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5">
              <span className="text-sm font-medium">Язык</span>
              <LanguageSwitcher className="h-9" />
            </div>

            <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5">
              <span className="text-sm font-medium">Тема</span>
              <ThemeToggle showLabel className="h-9" />
            </div>

            <a
              href={supportHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-secondary"
            >
              <Headset className="size-4" aria-hidden="true" />
              Написать в поддержку
            </a>

            <button
              type="button"
              onClick={() => {
                signOut()
                router.replace("/")
              }}
              className="mt-2 flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <LogOut className="size-4" aria-hidden="true" />
              Выйти
            </button>
          </div>
        </SheetContent>
      </Sheet>

    </div>
  )
}

function UnreadBadge({ label }: { label: string }) {
  return (
    <span className="animate-pop min-w-5 rounded-full bg-accent-solid px-1.5 py-0.5 text-center text-xs font-semibold leading-none text-accent-foreground tabular-nums">
      <span className="sr-only">Непрочитанные сообщения: </span>
      {label}
    </span>
  )
}
