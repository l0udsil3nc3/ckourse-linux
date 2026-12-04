import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  MagnifyingGlassIcon as MagnifyingGlass,
  BookOpenIcon as BookOpen,
  FolderOpenIcon as FolderOpen,
  PlayCircleIcon as PlayCircle,
  NotepadIcon as Notepad,
  XIcon as X,
} from "@phosphor-icons/react";
import { cn } from "@/next/lib/utils";
import { searchContent } from "@/next/lib/store";
import { useSettings } from "@/next/hooks/useSettings";
import type { SearchResult } from "@/next/types";
import { spring } from "./constants";
import { courseColor } from "@/next/lib/color";
import { formatTimestamp } from "@/next/lib/format";

const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

interface SidebarSearchProps {
  collapsed: boolean;
}

export function SidebarSearch({ collapsed }: SidebarSearchProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchVersion = useRef(0);
  const itemRefs = useRef(new Map<number, HTMLButtonElement>());
  const navigate = useNavigate();
  const location = useLocation();
  const { settings } = useSettings();

  const openModal = useCallback(() => setOpen(true), []);

  // Invalidate immediately, including while the next query is still debouncing.
  const cancelSearch = useCallback(() => {
    searchVersion.current += 1;
    if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    debounceRef.current = null;
  }, []);

  const updateQuery = useCallback((q: string) => {
    cancelSearch();
    setQuery(q);
    setResults([]);
    setActiveIndex(-1);
    setSearchError(false);
    setSearching(!!q.trim());
    if (!q.trim()) return;

    const version = searchVersion.current;
    debounceRef.current = setTimeout(async () => {
      debounceRef.current = null;
      try {
        const res = await searchContent(q);
        if (version !== searchVersion.current) return;
        setResults(res);
        const visible = res.filter(
          (r) => r.kind === "course" || r.kind === "section" || r.kind === "lesson" || r.kind === "note",
        );
        setActiveIndex(visible.length > 0 ? 0 : -1);
      } catch {
        if (version !== searchVersion.current) return;
        setSearchError(true);
      } finally {
        if (version === searchVersion.current) setSearching(false);
      }
    }, 200);
  }, [cancelSearch]);

  useEffect(() => cancelSearch, [cancelSearch]);

  const closeModal = useCallback(() => {
    // The modal stays mounted but hidden, so without this the input keeps
    // focus and the player's key handler ignores arrows/Space as "typing".
    inputRef.current?.blur();
    setOpen(false);
    updateQuery("");
  }, [updateQuery]);

  // Focus input when modal opens
  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [open]);

  // Keep the keyboard-selected row visible while arrowing through the list.
  useEffect(() => {
    if (activeIndex >= 0) {
      itemRefs.current.get(activeIndex)?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, results]);

  // "/" or ⌘K opens the modal, and typing on the dashboard starts a search
  // with that character (Settings → Interface → Type to search).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        !!target?.isContentEditable;

      // Ctrl/Cmd+F and Ctrl/Cmd+Space toggle search and block WebKit's
      // find-in-page, so they always mean app search.
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "f" || e.key === " ")
      ) {
        e.preventDefault();
        if (open) closeModal();
        else openModal();
        return;
      }

      const isSlash = e.key === "/" && !typing && !e.metaKey && !e.ctrlKey;
      const isCmdK = e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey);
      if (isSlash || isCmdK) {
        e.preventDefault();
        openModal();
        return;
      }
      if (
        settings.type_to_search &&
        !open &&
        location.pathname === "/" &&
        e.key.length === 1 &&
        e.key !== " " &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !typing
      ) {
        e.preventDefault();
        updateQuery(e.key);
        openModal();
        return;
      }
      // Plain "d" goes home (skipped while typing, with modifiers, or while
      // search itself is open).
      if (
        e.key.toLowerCase() === "d" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !open &&
        !typing
      ) {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        navigate("/");
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, location.pathname, openModal, closeModal, navigate, settings.type_to_search, updateQuery]);

  const setItemRef = useCallback(
    (index: number) => (el: HTMLButtonElement | null) => {
      if (el) itemRefs.current.set(index, el);
      else itemRefs.current.delete(index);
    },
    [],
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    updateQuery(e.target.value);
  };

  const navigateToResult = useCallback(
    (result: SearchResult) => {
      // CourseDetail reads the lesson from ?lesson= (same as favorites and
      // notes); router state is ignored, so navigating with it opens the
      // default lesson instead of the one the user clicked.
      if (result.kind === "note") {
        const params = new URLSearchParams({
          lesson: String(result.lessonId),
          note: String(result.noteId),
          from: location.pathname + location.search,
        });
        if (result.timestamp != null) params.set("t", String(result.timestamp));
        navigate(`/course/${result.courseId}?${params}`);
      } else if (
        (result.kind === "lesson" || result.kind === "section") &&
        result.lessonId != null
      ) {
        const from = encodeURIComponent(location.pathname + location.search);
        navigate(`/course/${result.courseId}?lesson=${result.lessonId}&from=${from}`);
      } else {
        navigate(`/course/${result.courseId}`);
      }
      closeModal();
    },
    [navigate, location, closeModal],
  );

  // Group by type, preserving relevance order within each group. Keyboard
  // indices follow this same flattened order rather than the backend ranking.
  const visibleResults = useMemo(
    () => (["course", "section", "lesson", "note"] as const)
      .flatMap((kind) => results.filter((r) => r.kind === kind)),
    [results],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && e.target === inputRef.current && query === "" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
      return;
    }
    // Keep these keys inside the dialog: the player's window-level handler
    // would otherwise treat arrows as seeks when focus is on a result row.
    // Modified Space is the global search toggle, so let it reach the
    // document-level shortcut instead of swallowing it here.
    const modifiedSpace = e.key === " " && (e.ctrlKey || e.metaKey);
    if (
      e.key === "ArrowDown" ||
      e.key === "ArrowUp" ||
      e.key === "Enter" ||
      (e.key === " " && !modifiedSpace) ||
      e.key === "Escape"
    ) {
      e.stopPropagation();
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown"
        ? Math.min(activeIndex + 1, visibleResults.length - 1)
        : Math.max(activeIndex - 1, -1);
      setActiveIndex(next);
      // Keep native button activation and the visual selection in agreement.
      if (next >= 0) itemRefs.current.get(next)?.focus();
      else inputRef.current?.focus();
    } else if (e.key === "Enter" && e.target === inputRef.current && visibleResults.length > 0) {
      e.preventDefault();
      const result = visibleResults[Math.max(activeIndex, 0)];
      if (result) navigateToResult(result);
    } else if (e.key === "Escape") {
      closeModal();
    }
  };

  const hasResults = visibleResults.length > 0;

  return (
    <>
      {/* Sidebar trigger button */}
      <button
        onClick={openModal}
        aria-label="Search courses, lessons, and notes"
        aria-keyshortcuts="/ Meta+K"
        className={cn(
          "flex h-8 w-full items-center rounded-lg text-muted-foreground transition-colors hover:text-sidebar-foreground",
          // Collapsed, a filled field would read as the selected item; it becomes a plain icon button
          collapsed ? "justify-center px-0 hover:bg-sidebar-accent/60" : "gap-3 bg-sidebar-accent px-3",
        )}
      >
        <MagnifyingGlass className="size-4 shrink-0" />
        <div
          className="flex flex-1 items-center overflow-hidden"
          style={{
            opacity: collapsed ? 0 : 1,
            maxWidth: collapsed ? 0 : 200,
            transition: `opacity ${spring()}, max-width ${spring()}`,
          }}
        >
          <span className="font-sans text-[13px]">Search</span>
        </div>
      </button>

      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm"
        style={{
          opacity: open ? 1 : 0,
          pointerEvents: open ? "auto" : "none",
          transition: `opacity 400ms cubic-bezier(0.32, 0.72, 0, 1)`,
        }}
        onPointerDown={closeModal}
      />

      {/* Modal */}
      <div
        className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[20vh]"
        style={{ pointerEvents: open ? "auto" : "none", visibility: open ? "visible" : "hidden", transition: open ? undefined : "visibility 0s 350ms" }}
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        aria-hidden={!open}
        onPointerDown={closeModal}
      >
        <div
          className="relative w-full max-w-xl overflow-hidden rounded-2xl bg-popover shadow-pop"
          style={{
            opacity: open ? 1 : 0,
            transform: open ? "scale(1) translateY(0)" : "scale(0.96) translateY(-8px)",
            transition: `opacity 350ms ${EASE_OUT}, transform 350ms ${EASE_OUT}`,
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={handleKeyDown}
        >
          <div className="relative">
            {/* Search input row */}
            <div className="flex items-center gap-3 px-4 py-3.5 transition-colors focus-within:bg-sidebar-accent/50">
              <MagnifyingGlass className="size-4 shrink-0 text-muted-foreground" />
              <input
                ref={inputRef}
                type="text"
                aria-label="Search courses, lessons, and notes"
                value={query}
                onChange={handleChange}
                placeholder="Search courses, lessons, and notes…"
                className="flex-1 bg-transparent font-sans text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              {query ? (
                <button
                  onClick={() => {
                    updateQuery("");
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              ) : (
                <kbd className="shrink-0 rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  esc
                </kbd>
              )}
            </div>

            {/* Divider + results */}
            {hasResults && (
              <>
                <div className="h-px bg-border" />
                <div className="max-h-80 overflow-y-auto py-2">
                  {visibleResults.map((r, globalIdx) => {
                    const Icon = { course: BookOpen, section: FolderOpen, lesson: PlayCircle, note: Notepad }[r.kind];
                    const label = { course: "Course", section: "Folder", lesson: "Lesson", note: "Note" }[r.kind];
                    const title = r.kind === "note" ? r.excerpt
                      : r.kind === "course" ? r.courseTitle : r.lessonTitle ?? "";
                    return (
                      <div key={r.kind === "note" ? `note-${r.noteId}` : `${r.kind}-${r.courseId}-${r.lessonId}`}>
                        {(globalIdx === 0 || visibleResults[globalIdx - 1].kind !== r.kind) && (
                          <>
                            {globalIdx > 0 && <div className="mx-4 my-1 h-px bg-border" />}
                            <div className="px-4 pb-1 pt-2 font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                              {{ course: "Courses", section: "Folders", lesson: "Lessons", note: "Notes" }[r.kind]}
                            </div>
                          </>
                        )}
                      <button
                        ref={setItemRef(globalIdx)}
                        key={r.kind === "note" ? `note-${r.noteId}` : `${r.kind}-${r.courseId}-${r.lessonId}`}
                        onFocus={() => setActiveIndex(globalIdx)}
                        onClick={() => navigateToResult(r)}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-lg px-4 py-2.5 text-left transition-colors focus-visible:outline-none",
                          activeIndex === globalIdx
                            ? "bg-sidebar-accent font-medium text-sidebar-foreground"
                            : "text-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                        )}
                      >
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg"
                          style={{ backgroundColor: `${courseColor(r.accentColor)}22` }}>
                          <Icon className="size-4" style={{ color: courseColor(r.accentColor) }} weight="bold" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className={cn("font-sans text-sm", r.kind === "note" ? "line-clamp-2 break-words" : "truncate")}>
                            {title}
                          </div>
                          <div className="mt-1 truncate font-sans text-xs text-muted-foreground">
                            {label}{r.kind !== "course" && <> · {r.courseTitle}</>}
                            {r.kind === "note" && <> › {r.lessonTitle}</>}
                          </div>
                        </div>
                        {r.kind === "note" && r.timestamp != null && (
                          <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                            {formatTimestamp(r.timestamp)}
                          </span>
                        )}
                      </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* Search status */}
            {query.trim() && !hasResults && (
              <>
                <div className="h-px bg-border" />
                <div className="px-4 py-8 text-center">
                  <p role="status" className="font-sans text-sm text-muted-foreground">
                    {searching ? "Searching…" : searchError
                      ? "Search failed. Try typing again."
                      : <>No results for <span className="text-foreground">"{query}"</span></>}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
