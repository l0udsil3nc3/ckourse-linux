import { hexToOklch, oklchToHex } from "@/next/lib/color";
import { getThemePreference, THEME_CHANGE_EVENT, type Theme } from "@/next/lib/theme";

/** Saved as hue degrees — one number covers light and dark variants. */
export const ACCENT_KEY = "ckourse-accent-hue";
export const ACCENT_CHANGE_EVENT = "ckourse-accent-change";
export const DEFAULT_ACCENT = "#CDF426";

export function hexToHue(hex: string): number {
  const lch = hexToOklch(hex);
  if (!lch) return 0;
  return ((lch[2] * 180) / Math.PI + 360) % 360;
}

export function getAccentHue(): number {
  try {
    const raw = localStorage.getItem(ACCENT_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n)) return ((n % 360) + 360) % 360;
    }
  } catch {
    /* storage unavailable */
  }
  return hexToHue(DEFAULT_ACCENT);
}

/** The hue slider's swatch for a given theme — what you pick is what you get. */
export function accentAtHue(hue: number, theme: Theme): string {
  const h = (hue * Math.PI) / 180;
  // Dark canvas wants a bright accent; on light surfaces it needs to be
  // darker to stay legible as text and as a progress stroke.
  return oklchToHex(theme === "dark" ? 0.86 : 0.62, theme === "dark" ? 0.17 : 0.16, h);
}

function inkAtHue(hue: number, theme: Theme, primary: string): string {
  if (theme === "dark") return primary;
  // Light mode's primary-ink is a darker version of the same hue, used where
  // the accent is text rather than fill.
  return oklchToHex(0.42, 0.11, (hue * Math.PI) / 180);
}

function ringAtHue(hue: number, theme: Theme, primary: string): string {
  if (theme === "dark") return primary;
  return oklchToHex(0.52, 0.14, (hue * Math.PI) / 180);
}

function luminance(hex: string): number {
  const n = parseInt(hex.replace("#", ""), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function currentTheme(): Theme {
  // THEME_CHANGE_EVENT is dispatched before the DOM class flips, so read the
  // saved preference (which is already updated) rather than the old class.
  const pref = getThemePreference();
  if (pref === "system") {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return pref;
}

/** Recolor the accent tokens that carry meaning: progress, selection, rings. */
export function applyAccent(hue = getAccentHue()) {
  const theme = currentTheme();
  const primary = accentAtHue(hue, theme);
  const foreground = luminance(primary) > 0.45 ? "#0B0B0D" : "#FFFFFF";
  const ink = inkAtHue(hue, theme, primary);
  const ring = ringAtHue(hue, theme, primary);

  const vars: Record<string, string> = {
    "--primary": primary,
    "--primary-foreground": foreground,
    "--primary-ink": ink,
    "--ring": ring,
    "--chart-1": primary,
    "--sidebar-primary": primary,
    "--sidebar-primary-foreground": foreground,
    "--sidebar-ring": ring,
  };
  for (const [name, value] of Object.entries(vars)) {
    document.documentElement.style.setProperty(name, value);
  }
}

export function setAccentHue(hue: number) {
  const normalized = ((hue % 360) + 360) % 360;
  try {
    localStorage.setItem(ACCENT_KEY, String(Math.round(normalized)));
  } catch {
    /* storage unavailable */
  }
  applyAccent(normalized);
  window.dispatchEvent(new Event(ACCENT_CHANGE_EVENT));
}

/** Apply the saved accent before first paint and recolour it when the theme flips. */
export function initAccent() {
  applyAccent();
  window.addEventListener(THEME_CHANGE_EVENT, () => applyAccent());
}
