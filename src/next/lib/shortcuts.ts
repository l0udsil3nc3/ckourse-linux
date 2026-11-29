/** Minimal shape of a keyboard event, so this stays testable outside the DOM. */
export interface ShortcutKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/**
 * Ctrl+Q quits, matching Linux desktop convention. Cmd+Q is accepted too so the
 * same muscle memory works if the app is ever run on macOS. AltGr combinations
 * (Ctrl+Alt) are excluded so they can still type characters.
 */
export function isQuitShortcut(e: ShortcutKeyEvent): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "q";
}
