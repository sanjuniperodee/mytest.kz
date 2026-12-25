/**
 * The palette of apps/web/app/globals.css, converted from oklch: React Native has no oklch.
 * colors.test.mjs fails when the two drift apart and prints the expected values.
 *
 * `accent` is for shapes, borders and icons only: as text it has 3.2:1. `accentStrong` is for text,
 * `accentSolid` for a fill under `accentForeground` text.
 */
export const lightColors = {
  background: "#F7F3EB",
  foreground: "#16100C",
  card: "#FFFFFF",
  cardForeground: "#16100C",
  mutedForeground: "#5B544D",
  secondary: "#ECE7DF",
  secondaryForeground: "#1A1511",
  border: "#DCD7CD",
  accent: "#E75C3A",
  accentStrong: "#B8330D",
  accentSolid: "#C93B14",
  accentForeground: "#FEFBF8",
  destructive: "#BB0916",
  destructiveForeground: "#FCFCFC",
  ring: "#E75C3A",
}

export const darkColors = {
  background: "#110C08",
  foreground: "#F4F1EC",
  card: "#1A1511",
  cardForeground: "#F4F1EC",
  mutedForeground: "#A59D95",
  secondary: "#29231E",
  secondaryForeground: "#F4F1EC",
  border: "#2D2823",
  accent: "#F96C4A",
  accentStrong: "#F96C4A",
  accentSolid: "#F96C4A",
  accentForeground: "#110C08",
  destructive: "#FD736F",
  destructiveForeground: "#110C08",
  ring: "#F96C4A",
}

export type ThemeColors = typeof lightColors
