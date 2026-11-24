import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  MagnifyingGlassIcon as MagnifyingGlass,
  BookOpenIcon as BookOpen,
  FolderOpenIcon as FolderOpen,
  PlayCircleIcon as PlayCircle,
  XIcon as X,
} from "@phosphor-icons/react";
import { cn } from "@/next/lib/utils";
import { searchContent } from "@/next/lib/store";
import { useSettings } from "@/next/hooks/useSettings";
import type { SearchResult } from "@/next/types";
import { spring } from "./constants";
import { courseColor } from "@/next/lib/color";

const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

interface SidebarSearchProps {
  collapsed: boolean;
}

export function SidebarSearch({ collapsed }: SidebarSearchProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemRefs = useRef(new Map<number, HTMLButtonElement>());
  const navigate = useNavigate();
  const location = useLocation();
  const { settings } = useSettings();

  const openModal = useCallback(() => setOpen(true), []);

  const closeModal = useCallback(() => {
    // The modal stays mounted but hidden, so without this the input keeps
    // focus and the player's key handler ignores arrows/Space as "typing".
    inputRef.current?.blur();
    setOpen(false);
    setQuery("");
    setResults([]);
    setActiveIndex(-1);
  }, []);

  // Focus input when modal opens
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50);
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
        setQuery(e.key);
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
  }, [open, location.pathname, openModal, closeModal, navigate, settings.type_to_search]);

  const setItemRef = useCallback(
    (index: number) => (el: HTMLButtonElement | null) => {
      if (el) itemRefs.current.set(index, el);
      else itemRefs.current.delete(index);
    },
    [],
  );

  const runSearch = useCallback((q: string) => {
    if (!q.trim()) {
      setResults([]);
      setActiveIndex(-1);
      return;
    }
    searchContent(q).then((res) => {
      setResults(res);
      // Index against the rows actually rendered (course, folder, lesson) so
      // arrow keys move one visible row at a time.
      const visible = res.filter(
        (r) => r.kind === "course" || r.kind === "section" || r.kind === "lesson",
      );
      setActiveIndex(visible.length > 0 ? 0 : -1);
    });
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setQuery(q);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => runSearch(q), 200);
  };

  const navigateToResult = useCallback(
    (result: SearchResult) => {
      // CourseDetail reads the lesson from ?lesson= (same as favorites and
      // notes); router state is ignored, so navigating with it opens the
      // default lesson instead of the one the user clicked.
      if (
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

  // Backend order is courses, folders, lessons — keep it for keyboard indices.
  const visibleResults = useMemo(
    () => results.filter((r) => r.kind === "course" || r.kind === "section" || r.kind === "lesson"),
    [results],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Keep these keys inside the dialog: the player's window-level handler
    // would otherwise treat arrows as seeks when focus is on a result row.
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === "Escape") {
      e.stopPropagation();
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, visibleResults.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, -1));
    } else if (e.key === "Enter" && visibleResults.length > 0) {
      e.preventDefault();
      navigateToResult(visibleResults[Math.max(activeIndex, 0)]);
    } else if (e.key === "Escape") {
      closeModal();
    }
  };

  const courseResults = visibleResults.filter((r) => r.kind === "course");
  const sectionResults = visibleResults.filter((r) => r.kind === "section");
  const lessonResults = visibleResults.filter((r) => r.kind === "lesson");
  const hasResults = visibleResults.length > 0;

  return (
    <>
      {/* Sidebar trigger button */}
      <button
        onClick={openModal}
        aria-label="Search courses and lessons"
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
                aria-label="Search courses and lessons"
                value={query}
                onChange={handleChange}
                placeholder="Search courses and lessons…"
                className="flex-1 bg-transparent font-sans text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              {query ? (
                <button
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setQuery("");
                    setResults([]);
                    setActiveIndex(-1);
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
                  {courseResults.length > 0 && (
                    <div>
                      <div className="px-4 pb-1 pt-2">
                        <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                          Courses
                        </span>
                      </div>
                      {courseResults.map((r) => {
                        const globalIdx = visibleResults.indexOf(r);
                        return (
                          <button
                            ref={setItemRef(globalIdx)}
                            key={`course-${r.courseId}`}
                            onPointerDown={(e) => {
                              e.preventDefault();
                              navigateToResult(r);
                            }}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-lg px-4 py-2.5 text-left transition-colors",
                              activeIndex === globalIdx
                                ? "bg-sidebar-accent font-medium text-sidebar-foreground"
                                : "text-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                            )}
                          >
                            <span
                              className="flex size-7 shrink-0 items-center justify-center rounded-lg"
                              style={{ backgroundColor: `${courseColor(r.accentColor)}22` }}
                            >
                              <BookOpen
                                className="size-4"
                                style={{ color: courseColor(r.accentColor) }}
                                weight="bold"
                              />
                            </span>
                            <span className="truncate font-sans text-sm">{r.courseTitle}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {sectionResults.length > 0 && (
                    <div className={cn(courseResults.length > 0 && "mt-1")}>
                      {courseResults.length > 0 && (
                        <div className="mx-4 my-1 h-px bg-border" />
                      )}
                      <div className="px-4 pb-1 pt-2">
                        <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                          Folders
                        </span>
                      </div>
                      {sectionResults.map((r) => {
                        const globalIdx = visibleResults.indexOf(r);
                        return (
                          <button
                            ref={setItemRef(globalIdx)}
                            key={`section-${r.courseId}-${r.lessonId}`}
                            onPointerDown={(e) => {
                              e.preventDefault();
                              navigateToResult(r);
                            }}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-lg px-4 py-2.5 text-left transition-colors",
                              activeIndex === globalIdx
                                ? "bg-sidebar-accent font-medium text-sidebar-foreground"
                                : "text-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                            )}
                          >
                            <span
                              className="flex size-7 shrink-0 items-center justify-center rounded-lg"
                              style={{ backgroundColor: `${courseColor(r.accentColor)}22` }}
                            >
                              <FolderOpen
                                className="size-4"
                                style={{ color: courseColor(r.accentColor) }}
                                weight="bold"
                              />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-sans text-sm">{r.lessonTitle}</div>
                              <div className="truncate font-sans text-xs text-muted-foreground">
                                {r.courseTitle}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {lessonResults.length > 0 && (
                    <div className={cn((courseResults.length > 0 || sectionResults.length > 0) && "mt-1")}>
                      {(courseResults.length > 0 || sectionResults.length > 0) && (
                        <div className="mx-4 my-1 h-px bg-border" />
                      )}
                      <div className="px-4 pb-1 pt-2">
                        <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                          Lessons
                        </span>
                      </div>
                      {lessonResults.map((r) => {
                        const globalIdx = visibleResults.indexOf(r);
                        return (
                          <button
                            ref={setItemRef(globalIdx)}
                            key={`lesson-${r.lessonId}`}
                            onPointerDown={(e) => {
                              e.preventDefault();
                              navigateToResult(r);
                            }}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-lg px-4 py-2.5 text-left transition-colors",
                              activeIndex === globalIdx
                                ? "bg-sidebar-accent font-medium text-sidebar-foreground"
                                : "text-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                            )}
                          >
                            <span
                              className="flex size-7 shrink-0 items-center justify-center rounded-lg"
                              style={{ backgroundColor: `${courseColor(r.accentColor)}22` }}
                            >
                              <PlayCircle
                                className="size-4"
                                style={{ color: courseColor(r.accentColor) }}
                                weight="bold"
                              />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-sans text-sm">{r.lessonTitle}</div>
                              <div className="truncate font-sans text-xs text-muted-foreground">
                                {r.courseTitle}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Empty state */}
            {query.trim() && !hasResults && (
              <>
                <div className="h-px bg-border" />
                <div className="px-4 py-8 text-center">
                  <p className="font-sans text-sm text-muted-foreground">
                    No results for <span className="text-foreground">"{query}"</span>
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
