import { useEffect, useRef, useState } from "react";
import {
  PlayIcon as Play,
  CheckCircleIcon as CheckCircle,
  CaretDownIcon as CaretDown,
  HeartIcon as Heart,
} from "@phosphor-icons/react";
import { cn } from "@/next/lib/utils";
import { EASE } from "@/next/lib/constants";
import { formatDuration } from "@/next/lib/format";
import type { Section, Lesson } from "@/next/types";
import { ProgressRing } from "@/next/components/ui/progress-ring";

interface SectionAccordionProps {
  section: Section;
  activeLessonId: number | undefined;
  navigationKey?: string;
  /** Last path segment when nested under a folder in the curriculum tree. */
  displayTitle?: string;
  depth?: number;
  expanded?: boolean;
  onExpandedChange?: (open: boolean) => void;
  hideHeader?: boolean;
  onSelectLesson: (lesson: Lesson) => void;
  onToggleComplete: (lessonId: number) => void;
  onToggleFavorite: (lessonId: number) => void;
}

export function SectionAccordion({
  section,
  activeLessonId,
  navigationKey,
  displayTitle,
  depth = 0,
  expanded,
  onExpandedChange,
  hideHeader = false,
  onSelectLesson,
  onToggleComplete,
  onToggleFavorite,
}: SectionAccordionProps) {
  // Rows rendered after first paint are lessons completed during this visit
  const settled = useRef(false);
  useEffect(() => {
    settled.current = true;
  }, []);
  const completedCount = section.lessons.filter((l) => l.completed).length;
  const allComplete =
    completedCount === section.lessons.length && section.lessons.length > 0;
  const hasActiveLesson = section.lessons.some((l) => l.id === activeLessonId);
  const [localOpen, setOpen] = useState(hasActiveLesson);
  const open = expanded ?? localOpen;
  // Don't build hundreds of hidden lesson rows on course entry. Once opened,
  // keep them mounted so closing/reopening retains the existing transitions.
  const [hasOpened, setHasOpened] = useState(hasActiveLesson);
  useEffect(() => {
    if (open) setHasOpened(true);
  }, [open]);

  useEffect(() => {
    if (hasActiveLesson) setHasOpened(true);
    if (hasActiveLesson) setOpen(true);
  }, [hasActiveLesson, activeLessonId, navigationKey]);
  const sectionDuration = section.lessons.reduce(
    (sum, l) => sum + l.duration,
    0,
  );

  const sectionPct = section.lessons.length ? (completedCount / section.lessons.length) * 100 : 0;

  return (
    <div className="py-0.5" data-active-section={hasActiveLesson || undefined}>
      {!hideHeader && <button
        onClick={() => {
          setHasOpened(true);
          if (onExpandedChange) onExpandedChange(!open);
          else setOpen(!open);
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          e.stopPropagation();
          const next = e.key === "ArrowRight";
          if (next) setHasOpened(true);
          if (onExpandedChange) onExpandedChange(next);
          else setOpen(next);
        }}
        aria-expanded={open}
        title={sectionDuration > 0 ? formatDuration(sectionDuration) : undefined}
        className="flex w-full items-center gap-3 rounded-xl py-2.5 pr-3 text-left transition-colors hover:bg-secondary/70"
        style={{ paddingLeft: 12 + depth * 14 }}
      >
        {allComplete ? (
          <CheckCircle className="size-4 shrink-0 text-primary" weight="fill" aria-label="Section complete" />
        ) : (
          <ProgressRing value={sectionPct} size={16} stroke={2.25} />
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-sans text-[13px] font-semibold text-foreground">{displayTitle ?? section.title}</span>
          <span className="font-sans text-xs text-muted-foreground tabular-nums">
            {completedCount} of {section.lessons.length}
            {sectionDuration > 0 && <> · {formatDuration(sectionDuration)}</>}
          </span>
        </div>

        <CaretDown
          className="size-3.5 shrink-0 text-muted-foreground"
          style={{
            transform: open ? "rotate(0deg)" : "rotate(-90deg)",
            transition: `transform 300ms ${EASE}`,
          }}
        />
      </button>}

      <div
        inert={!open}
        className="grid"
        style={{
          gridTemplateRows: open ? "1fr" : "0fr",
          opacity: open ? 1 : 0,
          transition: `grid-template-rows 350ms ${EASE}, opacity 250ms ${EASE}`,
        }}
      >
        <div className="overflow-hidden">
          <div className="flex flex-col gap-px pt-0.5 pb-2">
            {(hasOpened || hasActiveLesson || open) && section.lessons.map((lesson, index) => {
              const isActive = lesson.id === activeLessonId;

              return (
                <div
                  key={lesson.id}
                  data-active-lesson={isActive || undefined}
                  className={cn(
                    "group flex items-center gap-1 rounded-xl pr-2.5 pl-1.5 transition-colors",
                    isActive ? "bg-secondary" : "hover:bg-secondary/60",
                  )}
                  style={{
                    paddingLeft: 12 + (hideHeader ? depth : depth + 1) * 14,
                    opacity: open ? 1 : 0,
                    transform: open ? "translateX(0)" : "translateX(-6px)",
                    transition: `opacity 300ms ${EASE} ${index * 30}ms, transform 300ms ${EASE} ${index * 30}ms, background-color 150ms`,
                  }}
                >
                  <button
                    onClick={() => onToggleComplete(lesson.id)}
                    aria-label={lesson.completed ? `Mark "${lesson.title}" incomplete` : `Mark "${lesson.title}" complete`}
                    aria-pressed={lesson.completed}
                    title={lesson.completed ? "Mark incomplete" : "Mark complete"}
                    className="flex size-7 shrink-0 items-center justify-center rounded-md"
                  >
                    {lesson.completed ? (
                      <CompletionCheck animate={settled.current} />
                    ) : isActive ? (
                      <div className="flex size-4 items-center justify-center">
                        <Play className="size-3.5 text-primary" weight="fill" />
                      </div>
                    ) : (
                      <LessonProgress
                        progress={lesson.duration > 0 ? lesson.lastPosition / (lesson.duration * 60) : 0}
                      />
                    )}
                  </button>

                  <button
                    onClick={() => onSelectLesson(lesson)}
                    aria-current={isActive ? "true" : undefined}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-2 pl-1 text-left"
                  >
                    <span
                      className={cn(
                        "flex-1 font-sans text-[13px] leading-snug",
                        isActive
                          ? "font-medium text-foreground"
                          : lesson.completed
                            ? "text-muted-foreground"
                            : "text-foreground",
                      )}
                    >
                      {lesson.title}
                    </span>
                    {!lesson.favorited && lesson.duration > 0 && (
                      <span className="shrink-0 font-sans text-xs text-muted-foreground tabular-nums transition-opacity group-hover:opacity-0 group-focus-within:opacity-0">
                        {formatDuration(lesson.duration)}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => onToggleFavorite(lesson.id)}
                    aria-label={lesson.favorited ? `Remove "${lesson.title}" from favorites` : `Add "${lesson.title}" to favorites`}
                    aria-pressed={lesson.favorited}
                    title={lesson.favorited ? "Remove from favorites" : "Add to favorites"}
                    className={cn(
                      "relative z-10 flex size-6 shrink-0 items-center justify-center rounded-md transition-[opacity,color]",
                      lesson.favorited
                        ? "text-destructive hover:text-destructive/80"
                        : "-ml-6 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:text-destructive",
                    )}
                  >
                    <Heart className="size-3.5" weight={lesson.favorited ? "fill" : "regular"} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

const CIRCLE_R = 6;
const CIRCLE_C = 2 * Math.PI * CIRCLE_R;

function LessonProgress({ progress }: { progress: number }) {
  const clamped = Math.min(Math.max(progress, 0), 1);
  const hasProgress = clamped > 0.01;

  return (
    <div className="relative flex size-4 items-center justify-center">
      <svg className="absolute size-4" viewBox="0 0 16 16" aria-hidden="true">
        <circle
          cx="8"
          cy="8"
          r={CIRCLE_R}
          fill="none"
          className={cn(
            "transition-colors",
            hasProgress ? "stroke-primary/20" : "stroke-input group-hover:stroke-muted-foreground",
          )}
          strokeWidth="1.5"
        />
        {hasProgress && (
          <circle
            cx="8"
            cy="8"
            r={CIRCLE_R}
            fill="none"
            className="stroke-primary"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray={CIRCLE_C}
            strokeDashoffset={CIRCLE_C * (1 - clamped)}
            transform="rotate(-90 8 8)"
          />
        )}
      </svg>
    </div>
  );
}

/**
 * The lesson checkmark. Lessons that were already done render still; one finished
 * while you watch lands with a spring, the single moment the app says "nice".
 */
function CompletionCheck({ animate }: { animate: boolean }) {
  const [earnedNow] = useState(animate);
  return (
    <CheckCircle
      className={cn("size-4 text-primary", earnedNow && "check-pop")}
      weight="fill"
    />
  );
}
