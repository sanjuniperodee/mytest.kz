"use client"

import { useLandingSettings } from "./landing"

const DEFAULT_WHATSAPP_DIGITS = "77775932124"
const WHATSAPP_HOSTS = new Set(["wa.me", "api.whatsapp.com", "www.whatsapp.com"])

function isWhatsAppUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "https:" && WHATSAPP_HOSTS.has(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

/** WhatsApp support chat: the address from the admin settings, else the number built into the site. */
export function useSupportHref(): string {
  const { data } = useLandingSettings()
  const configured = data?.whatsappUrl?.trim()
  if (configured && isWhatsAppUrl(configured)) return configured
  const digits = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? "").replace(/\D/g, "")
  return `https://wa.me/${digits.length >= 10 ? digits : DEFAULT_WHATSAPP_DIGITS}`
}
