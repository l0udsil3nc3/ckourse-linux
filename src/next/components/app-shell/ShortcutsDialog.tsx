import { useState, useEffect, useCallback } from "react";
import {
  KeyboardIcon as Keyboard,
  XIcon as X,
} from "@phosphor-icons/react";
import { cn } from "@/next/lib/utils";

interface ShortcutGroup {
  title: string;
  items: { keys: string[]; action: string }[];
}

// Keep this in sync with the handlers in SidebarSearch, Dashboard, CourseDetail
// and VideoPlayer. Single-letter player shortcuts use lowercase keys; modifiers
// are shown with Ctrl/⌘ because the same bindings work on Linux and macOS.
const GROUPS: ShortcutGroup[] = [
  {
    title: "General",
    items: [
      { keys: ["/"], action: "Open search" },
      { keys: ["Ctrl/⌘", "F"], action: "Toggle search" },
      { keys: ["Ctrl/⌘", "Space"], action: "Toggle search" },
      { keys: ["Ctrl/⌘", "K"], action: "Open search" },
      { keys: ["D"], action: "Go to library" },
      { keys: ["Ctrl/⌘", "N"], action: "Start a new note in this course" },
      { keys: ["Ctrl/⌘", "\\"], action: "Toggle sidebar" },
      { keys: ["Ctrl/⌘", "Q"], action: "Quit app" },
      { keys: ["Esc"], action: "Close dialogs" },
    ],
  },
  {
    title: "Dashboard",
    items: [
      { keys: ["type"], action: "Start searching directly" },
      { keys: ["↑", "↓", "←", "→"], action: "Move between courses" },
      { keys: ["Enter"], action: "Open the highlighted course" },
      { keys: ["Space"], action: "Resume last-played lesson" },
    ],
  },
  {
    title: "Search",
    items: [
      { keys: ["↑", "↓"], action: "Move through results" },
      { keys: ["Tab"], action: "Focus the highlighted result" },
      { keys: ["Enter"], action: "Open the highlighted result" },
      { keys: ["Backspace"], action: "Close when the input is empty" },
      { keys: ["Esc"], action: "Close search" },
    ],
  },
  {
    title: "Player",
    items: [
      { keys: ["Space", "K"], action: "Play / pause" },
      { keys: ["J", "L"], action: "Back / forward" },
      { keys: ["←", "→"], action: "Seek" },
      { keys: ["0", "–", "9"], action: "Jump to 0%–90% of the video" },
      { keys: ["↑", "↓"], action: "Volume" },
      { keys: ["N", "P"], action: "Next / previous lesson" },
      { keys: ["Shift", ","], action: "Slower playback" },
      { keys: ["Shift", "."], action: "Faster playback" },
      { keys: ["F"], action: "Fullscreen" },
      { keys: ["M"], action: "Mute" },
      { keys: ["C"], action: "Subtitles" },
      { keys: ["V"], action: "Picture-in-picture" },
      { keys: ["Esc"], action: "Leave fullscreen" },
    ],
  },
];

const OVERLAY = "opacity 300ms cubic-bezier(0.16, 1, 0.3, 1)";
const PANEL =
  "opacity 300ms cubic-bezier(0.16, 1, 0.3, 1), transform 300ms cubic-bezier(0.16, 1, 0.3, 1)";

export function ShortcutsDialog({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Keyboard shortcuts"
        aria-label="Keyboard shortcuts"
        className={cn(
          "flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground [&_svg]:size-4",
          className,
        )}
      >
        <Keyboard />
      </button>

      <div
        className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm"
        style={{ opacity: open ? 1 : 0, pointerEvents: open ? "auto" : "none", transition: OVERLAY }}
        onPointerDown={close}
      />

      <div
        className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]"
        style={{ pointerEvents: open ? "auto" : "none" }}
        onPointerDown={close}
      >
        <div
          className="w-full max-w-md"
          style={{
            opacity: open ? 1 : 0,
            transform: open ? "scale(1) translateY(0)" : "scale(0.97) translateY(-8px)",
            transition: PANEL,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            className="max-h-[70vh] overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-pop"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-heading text-lg font-semibold text-foreground">
                Keyboard shortcuts
              </h2>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <p className="mb-4 font-sans text-xs text-muted-foreground">
              Shortcuts pause while you're typing.
            </p>

            {GROUPS.map((group) => (
              <div key={group.title} className="mb-4 last:mb-0">
                <span className="font-sans text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60">
                  {group.title}
                </span>
                <div className="mt-1">
                  {group.items.map((item) => (
                    <div
                      key={`${item.action} — ${item.keys.join(" + ")}`}
                      className="flex items-center justify-between gap-3 py-1.5"
                    >
                      <span className="font-sans text-[13px] text-muted-foreground">
                        {item.action}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {item.keys.map((key, i) => (
                          <kbd
                            key={`${key}-${i}`}
                            className="min-w-5 rounded-md border border-border bg-secondary px-1.5 py-0.5 text-center font-sans text-[11px] font-medium text-foreground"
                          >
                            {key}
                          </kbd>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
