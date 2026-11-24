import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { FireIcon as Fire, PlayIcon as Play } from "@phosphor-icons/react";
import { cn } from "@/next/lib/utils";
import type { DashboardStats } from "@/next/types";
import {
  byLastWatched,
  getCourseDetail,
  getCourses,
  getDashboardStats,
} from "@/next/lib/store";
import { courseColor } from "@/next/lib/color";
import { getLevelFraction, getLevelInfo } from "@/next/lib/levels";
import { ProgressRing } from "@/next/components/ui/progress-ring";
import { spring } from "./constants";
import { SidebarTooltip } from "./SidebarButton";

/** Pages after which the recent list or the level may have changed. */
const changesProgress = (path: string) => path.startsWith("/course/") || path === "/settings";

export interface RecentLesson {
  id: number;
  courseId: number;
  courseTitle: string;
  title: string;
  accentColor: string;
  position: number;
  duration: number;
}

/**
 * Refreshes when you leave the player (or Settings, which can reset progress), so finishing
 * a lesson shows up the moment you leave, and on Home, where it shares the page's own fetch.
 */
export function useSidebarData() {
  const location = useLocation();
  const [recent, setRecent] = useState<RecentLesson[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const prevPathRef = useRef<string | null>(null);

  useEffect(() => {
    const prev = prevPathRef.current;
    prevPathRef.current = location.pathname;
    if (prev !== null && !changesProgress(prev) && location.pathname !== "/") return;
    let alive = true;
    Promise.all([getCourses(), getDashboardStats()])
      .then(async ([courses, s]) => {
        if (!alive) return;
        const top = byLastWatched(courses ?? []).slice(0, 3);
        const details = await Promise.all(
          top.map((c) => getCourseDetail(c.id).catch(() => null)),
        );
        if (!alive) return;
        const lessons: RecentLesson[] = [];
        top.forEach((course, i) => {
          const all = details[i]?.sections.flatMap((section) => section.lessons) ?? [];
          const lesson =
            all.find((l) => l.isLastWatched) ?? all.find((l) => l.lastPosition > 0);
          if (!lesson) return;
          lessons.push({
            id: lesson.id,
            courseId: course.id,
            courseTitle: course.title,
            title: lesson.title,
            accentColor: course.accentColor,
            position: lesson.lastPosition,
            duration: lesson.duration,
          });
        });
        setRecent(lessons);
        setStats(s);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [location.pathname]);

  return { recent, stats };
}

function Label({ collapsed, children }: { collapsed: boolean; children: string }) {
  return (
    <span
      className="block overflow-hidden whitespace-nowrap px-2.5 font-sans text-[11px] font-medium text-muted-foreground"
      style={{
        opacity: collapsed ? 0 : 1,
        maxHeight: collapsed ? 0 : 20,
        marginBottom: collapsed ? 0 : 4,
        transition: `opacity ${spring()}, max-height ${spring()}, margin ${spring()}`,
      }}
    >
      {children}
    </span>
  );
}

/** The last few lessons you were in — one click back to where you left off. */
export function RecentLessons({ lessons, collapsed }: { lessons: RecentLesson[]; collapsed: boolean }) {
  const location = useLocation();
  const currentLesson = new URLSearchParams(location.search).get("lesson");
  if (lessons.length === 0) return null;

  return (
    <div>
      <Label collapsed={collapsed}>Recent lessons</Label>
      {/* Collapsed, the label's job falls to a hairline, so the rings aren't read as more nav */}
      {collapsed && <div className="mx-auto mb-2 h-px w-4 bg-sidebar-border" />}
      <ul className="flex flex-col gap-1">
        {lessons.map((lesson) => {
          const pct = lesson.duration > 0 ? (lesson.position / lesson.duration) * 100 : 0;
          const active =
            location.pathname === `/course/${lesson.courseId}` &&
            currentLesson === String(lesson.id);
          const color = courseColor(lesson.accentColor);
          const label = `${lesson.title} — ${lesson.courseTitle}`;
          return (
            <li key={lesson.id}>
              <Link
                to={`/course/${lesson.courseId}?lesson=${lesson.id}&from=${encodeURIComponent(location.pathname)}`}
                aria-current={active ? "page" : undefined}
                aria-label={collapsed ? label : undefined}
                className={cn(
                  "group relative flex h-8 items-center rounded-lg font-sans text-[13px] transition-colors duration-150",
                  collapsed ? "justify-center" : "gap-2.5 px-2.5",
                  active
                    ? "bg-sidebar-accent text-sidebar-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                )}
              >
                {/* A play glyph makes the ring read as a lesson, not a course or a spinner */}
                <ProgressRing value={pct} size={collapsed ? 26 : 18} stroke={collapsed ? 2 : 2.5} color={color}>
                  <Play className="size-2.5" weight="fill" style={{ color }} />
                </ProgressRing>
                <span
                  className="truncate"
                  style={{
                    opacity: collapsed ? 0 : 1,
                    maxWidth: collapsed ? 0 : 170,
                    transition: `opacity ${spring()}, max-width ${spring()}`,
                  }}
                >
                  {lesson.title}
                </span>
                {collapsed && <SidebarTooltip label={label} />}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Who you are here: level and streak, always in the corner of your eye. It is the
 * one persistent piece of encouragement in the app, so it is small and quiet —
 * a companion, not a scoreboard.
 */
export function LevelBadge({ stats, collapsed }: { stats: DashboardStats | null; collapsed: boolean }) {
  const location = useLocation();
  if (!stats) return null;
  const { name } = getLevelInfo(stats.userLevel);
  const pct = getLevelFraction(stats.userLevel, stats.lessonsToNextLevel) * 100;
  const active = location.pathname === "/progress";

  return (
    <Link
      to="/progress"
      aria-label={`Level ${stats.userLevel}, ${name}. ${stats.currentStreak}-day streak. View progress`}
      className={cn(
        "group relative flex items-center rounded-xl transition-colors duration-150",
        collapsed ? "justify-center" : "gap-3 p-2",
        active ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60",
      )}
    >
      <ProgressRing value={pct} size={collapsed ? 32 : 34} stroke={3}>
        <span className="font-sans text-xs font-semibold tabular-nums text-sidebar-foreground">{stats.userLevel}</span>
      </ProgressRing>
      <span
        className="flex min-w-0 flex-col overflow-hidden whitespace-nowrap"
        style={{
          opacity: collapsed ? 0 : 1,
          maxWidth: collapsed ? 0 : 170,
          transition: `opacity ${spring()}, max-width ${spring()}`,
        }}
      >
        <span className="truncate font-sans text-[13px] font-medium text-sidebar-foreground">{name}</span>
        <span className="flex items-center gap-1 font-sans text-xs text-muted-foreground tabular-nums">
          {stats.currentStreak > 0 ? (
            <>
              <Fire weight="fill" className="size-3 text-warning" />
              {stats.currentStreak}-day streak
            </>
          ) : stats.lessonsToNextLevel > 0 ? (
            `${stats.lessonsToNextLevel} to level ${stats.userLevel + 1}`
          ) : (
            "Highest level"
          )}
        </span>
      </span>
      {collapsed && <SidebarTooltip label={`Level ${stats.userLevel} · ${name}`} />}
    </Link>
  );
}
