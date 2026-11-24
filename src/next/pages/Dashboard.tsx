import { useState, useMemo, useEffect, useCallback, useRef, useContext } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { usePageVisible, ActivePathContext } from "@/next/hooks/usePageVisible";
import { toast } from "sonner";
import { useSettings } from "@/next/hooks/useSettings";
import { getLevelInfo } from "@/next/lib/levels";
import {
  MagnifyingGlassIcon as MagnifyingGlass,
  PlusIcon as Plus,
  CaretUpDownIcon as CaretUpDown,
} from "@phosphor-icons/react";
import { cn } from "@/next/lib/utils";
import { CourseCard } from "@/next/components/dashboard/CourseCard";
import { FeaturedCourse } from "@/next/components/dashboard/FeaturedCourse";
import { EmptyLibrary } from "@/next/components/dashboard/EmptyLibrary";
import { SearchInput } from "@/next/components/ui/search-input";
import { Button } from "@/next/components/ui/button";
import { EmptyState } from "@/next/components/ui/empty-state";
import type { Course, DashboardStats, CourseCategory, CourseStatus } from "@/next/types";
import { byLastWatched, getCourses, getDashboardStats, getResumeTarget } from "@/next/lib/store";
import { SegmentedControl } from "@/next/components/ui/segmented-control";
import { Menu, MenuContent, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/next/components/ui/menu";

type SortOption = "recent" | "progress" | "title";

const builtinCategoryLabels: Record<CourseCategory | "all", string> = {
  all: "All",
  frontend: "Frontend",
  backend: "Backend",
  devops: "DevOps",
  database: "Database",
  design: "Design",
  other: "Other",
};

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Up late";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

/** One encouraging, true sentence — never a guilt trip. */
function encouragement(stats: DashboardStats | null, inProgress: number): string {
  if (stats && stats.currentStreak >= 2) return `${stats.currentStreak} days in a row. Keep the thread going.`;
  if (stats && stats.currentStreak === 1) return "You learned something today.";
  if (inProgress > 0) return `${inProgress} ${inProgress === 1 ? "course" : "courses"} in progress.`;
  return "What will you learn today?";
}

/** The course most worth resuming: latest-watched unfinished one, else the first unfinished. */
function pickFeatured(courses: Course[]): Course | null {
  return byLastWatched(courses).find((c) => c.status !== "completed") ?? courses.find((c) => c.status !== "completed") ?? courses[0] ?? null;
}

function getCategoryLabel(cat: string): string {
  return builtinCategoryLabels[cat as CourseCategory | "all"] ?? cat;
}

const statusLabels: Record<CourseStatus | "all", string> = {
  all: "All",
  "in-progress": "In progress",
  "not-started": "Not started",
  completed: "Completed",
};

const sortLabels: Record<SortOption, string> = {
  recent: "Recently watched",
  progress: "Most progress",
  title: "Title",
};

interface DashboardProps {
  className?: string;
}

export function Dashboard({ className }: DashboardProps) {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const [searchParams, setSearchParams] = useSearchParams();
  const [courses, setCourses] = useState<Course[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const gridRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  // Keep-alive leaves this page mounted in the background; its keys must stay
  // dead while another page is showing.
  const isActive = useContext(ActivePathContext) === "/";

  // Derive filter state from URL search params
  const search = searchParams.get("q") ?? "";
  const category = (searchParams.get("cat") ?? "all") as CourseCategory | "all";
  const status = (searchParams.get("status") ?? "all") as CourseStatus | "all";
  const sort = (searchParams.get("sort") ?? "recent") as SortOption;

  const updateParam = useCallback(
    (key: string, value: string, remove?: boolean) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (remove || !value || value === "all" || value === "recent") {
          next.delete(key);
        } else {
          next.set(key, value);
        }
        return next;
      }, { replace: true });
    },
    [setSearchParams],
  );

  const setSearch = useCallback((v: string) => updateParam("q", v), [updateParam]);
  const setCategory = useCallback((v: CourseCategory | "all") => updateParam("cat", v), [updateParam]);
  const setStatus = useCallback((v: CourseStatus | "all") => updateParam("status", v), [updateParam]);
  const setSort = useCallback((v: SortOption) => updateParam("sort", v), [updateParam]);

  const loadCourses = useCallback((showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setLoadError(false);
    Promise.all([getCourses(), getDashboardStats()])
      .then(([c, s]) => {
        setCourses(c ?? []);
        setStats(s);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadCourses(true);
  }, [loadCourses]);

  // The library's old "saved only" filter is the Saved page now
  const legacyBookmarkFilter = searchParams.get("bm") === "1";
  useEffect(() => {
    if (legacyBookmarkFilter) navigate("/bookmarks", { replace: true });
  }, [legacyBookmarkFilter, navigate]);

  // Refresh data when page becomes visible again (keep-alive)
  // Silent refresh so returning to the page doesn't flash a spinner
  usePageVisible("/", () => loadCourses());

  const filteredCourses = useMemo(() => {
    let result = courses;

    if (search) {
      const q = search.toLowerCase();
      result = result.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.author.toLowerCase().includes(q)
      );
    }

    if (category !== "all") {
      result = result.filter((c) => c.category === category);
    }

    if (status !== "all") {
      result = result.filter((c) => c.status === status);
    }

    result = [...result].sort((a, b) => {
      switch (sort) {
        case "recent": {
          if (!a.lastWatched && !b.lastWatched) return 0;
          if (!a.lastWatched) return 1;
          if (!b.lastWatched) return -1;
          return new Date(b.lastWatched).getTime() - new Date(a.lastWatched).getTime();
        }
        case "progress": {
          const pA = a.totalLessons ? a.completedLessons / a.totalLessons : 0;
          const pB = b.totalLessons ? b.completedLessons / b.totalLessons : 0;
          return pB - pA;
        }
        case "title":
          return a.title.localeCompare(b.title);
        default:
          return 0;
      }
    });

    return result;
  }, [courses, search, category, status, sort]);

  // Reset the keyboard selection whenever the visible set changes.
  useEffect(() => {
    setSelectedIndex(-1);
  }, [search, category, status, sort]);

  // Arrow keys move a selection across the course grid; Enter opens it and
  // Space resumes the last-played lesson.
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (
        t instanceof HTMLInputElement ||
        t instanceof HTMLTextAreaElement ||
        t instanceof HTMLSelectElement ||
        t.isContentEditable
      ) {
        return;
      }
      if (e.key === " ") {
        // Focused buttons/links handle space natively — don't steal it.
        if (t instanceof HTMLButtonElement || t instanceof HTMLAnchorElement) return;
        e.preventDefault();
        getResumeTarget()
          .then((target) => {
            if (target) {
              navigate(
                `/course/${target.courseId}?lesson=${target.lessonId}&from=${encodeURIComponent(location.pathname + location.search)}`,
              );
            } else {
              toast.info("Nothing to resume yet — play any lesson first.");
            }
          })
          .catch(() => {});
        return;
      }
      if (
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight"
      ) {
        e.preventDefault();
        const el = gridRef.current;
        const cols = el
          ? Math.max(1, window.getComputedStyle(el).gridTemplateColumns.split(" ").length)
          : 1;
        setSelectedIndex((i) => {
          const len = filteredCourses.length;
          if (len === 0) return -1;
          if (i === -1) return 0;
          let next = i;
          if (e.key === "ArrowDown") next = i + cols;
          else if (e.key === "ArrowUp") next = i - cols;
          else if (e.key === "ArrowRight") next = i + 1;
          else next = i - 1;
          return Math.min(Math.max(next, 0), len - 1);
        });
      } else if (e.key === "Enter" && selectedIndex >= 0) {
        const course = filteredCourses[selectedIndex];
        if (course) {
          e.preventDefault();
          navigate(
            `/course/${course.id}?from=${encodeURIComponent(location.pathname + location.search)}`,
          );
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isActive, filteredCourses, selectedIndex, navigate, location]);

  useEffect(() => {
    if (selectedIndex < 0) return;
    gridRef.current
      ?.querySelector(`[data-course-index="${selectedIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const availableCategories = useMemo(() => {
    const cats = new Set(courses.map((c) => c.category));
    return ["all" as const, ...Array.from(cats)] as (CourseCategory | "all")[];
  }, [courses]);

  const featured = useMemo(() => pickFeatured(courses), [courses]);

  const handleImport = () => {
    navigate("/import");
  };

  if (loading) {
    // Hold the space quietly; a spinner for a local database read is mostly noise
    return <div className={cn("min-h-[60vh]", className)} aria-busy="true" />;
  }

  if (loadError) {
    return (
      <div className={cn("px-10", className)}>
        <EmptyState
          icon={MagnifyingGlass}
          size="page"
          title="Your library didn't load"
          description="Nothing is lost — this is usually a hiccup reading the database."
          action={
            <Button variant="outline" size="sm" onClick={() => loadCourses(true)}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  if (courses.length === 0) {
    return (
      <div className={cn("px-6 lg:px-10", className)}>
        <EmptyLibrary onImport={handleImport} />
      </div>
    );
  }

  const inProgress = courses.filter((c) => c.status === "in-progress").length;
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

  return (
    <div className={cn("mx-auto flex w-full max-w-[1400px] flex-col gap-12 px-6 pt-12 pb-20 lg:px-10", className)}>
      <div className="flex flex-col gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-sans text-[13px] font-medium text-muted-foreground">{today}</p>
            <h1 className="mt-1 font-heading text-[34px] leading-tight font-semibold text-foreground">{greeting()}</h1>
            <p className="mt-1 font-sans text-[15px] text-muted-foreground">{encouragement(stats, inProgress)}</p>
          </div>
          <Button onClick={handleImport}>
            <Plus className="size-4" weight="bold" />
            Add course
          </Button>
        </header>

        {stats && settings.show_stats && (
          <section aria-label="Library stats" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Courses", value: String(stats.totalCourses) },
              { label: "Lessons done", value: `${stats.completedLessons}/${stats.totalLessons}` },
              { label: "Day streak", value: String(stats.currentStreak) },
              { label: "Level", value: getLevelInfo(stats.userLevel).name },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-border bg-card px-4 py-3"
              >
                <p className="font-sans text-xs font-medium text-muted-foreground">{item.label}</p>
                <p className="mt-1 font-heading text-xl font-semibold text-foreground tabular-nums">
                  {item.value}
                </p>
              </div>
            ))}
          </section>
        )}
      </div>

      {featured && (
        <section aria-label="Up next">
          <FeaturedCourse course={featured} />
        </section>
      )}

      <section aria-labelledby="library-title" className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="library-title" className="mr-2 font-heading text-[22px] font-semibold text-foreground">
            Library
          </h2>
          <SegmentedControl
            aria-label="Filter by status"
            value={status}
            onChange={setStatus}
            options={(Object.keys(statusLabels) as (CourseStatus | "all")[]).map((s) => ({
              value: s,
              label: statusLabels[s],
            }))}
          />

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {availableCategories.length > 2 && (
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="ghost" size="sm" className={cn(category !== "all" && "bg-secondary text-foreground")}>
                    {category === "all" ? "All topics" : getCategoryLabel(category)}
                    <CaretUpDown className="size-3.5" />
                  </Button>
                </MenuTrigger>
                <MenuContent>
                  <MenuLabel>Topic</MenuLabel>
                  <MenuRadioGroup value={category} onValueChange={(v) => setCategory(v as CourseCategory | "all")}>
                    {availableCategories.map((cat) => (
                      <MenuRadioItem key={cat} value={cat}>
                        {cat === "all" ? "All topics" : getCategoryLabel(cat)}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuContent>
              </Menu>
            )}

            <Menu>
              <MenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label={`Sort: ${sortLabels[sort]}`}>
                  {sortLabels[sort]}
                  <CaretUpDown className="size-3.5" />
                </Button>
              </MenuTrigger>
              <MenuContent>
                <MenuLabel>Sort by</MenuLabel>
                <MenuRadioGroup value={sort} onValueChange={(v) => setSort(v as SortOption)}>
                  {(Object.keys(sortLabels) as SortOption[]).map((s) => (
                    <MenuRadioItem key={s} value={s}>
                      {sortLabels[s]}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
                <MenuSeparator />
                <MenuLabel>{courses.length} courses in your library</MenuLabel>
              </MenuContent>
            </Menu>

            <SearchInput value={search} onChange={setSearch} placeholder="Search library" className="w-full sm:w-56" />
          </div>
        </div>

        {filteredCourses.length > 0 ? (
          <div
            ref={gridRef}
            className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-x-6 gap-y-8"
          >
            {filteredCourses.map((course, index) => (
              <div
                key={course.id}
                data-course-index={index}
                className={cn(
                  "rounded-xl",
                  selectedIndex === index &&
                    "ring-2 ring-primary ring-offset-2 ring-offset-background",
                )}
              >
                <CourseCard course={course} onBookmarkChange={loadCourses} />
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={MagnifyingGlass}
            title="Nothing matches"
            description={search ? `No course matches "${search}" with these filters.` : "No courses match these filters."}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchParams({}, { replace: true });
                }}
              >
                Show everything
              </Button>
            }
          />
        )}
      </section>
    </div>
  );
}
