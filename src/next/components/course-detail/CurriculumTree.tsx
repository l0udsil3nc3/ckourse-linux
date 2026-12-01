import { useEffect, useMemo, useState } from "react";
import {
  CaretDownIcon as CaretDown,
  CheckCircleIcon as CheckCircle,
} from "@phosphor-icons/react";
import { SectionAccordion } from "@/next/components/course-detail/SectionAccordion";
import { ProgressRing } from "@/next/components/ui/progress-ring";
import { formatDuration } from "@/next/lib/format";
import { EASE } from "@/next/lib/constants";
import { buildCurriculumTree, collectBranchIds, revealLessonPath, type CurriculumNode } from "@/next/lib/curriculumTree";
import type { Lesson, Section } from "@/next/types";

interface CurriculumTreeProps {
  sections: Section[];
  folderPath?: string;
  activeLessonId: number | undefined;
  navigationKey?: string;
  onSelectLesson: (lesson: Lesson) => void;
  onToggleComplete: (lessonId: number) => void;
  onToggleFavorite: (lessonId: number) => void;
}

/**
 * Folder tree from local video directories (parser titles for remote/older data).
 * Only folders on the active lesson's path start open; every level can collapse.
 */
export function CurriculumTree({
  sections,
  folderPath,
  activeLessonId,
  navigationKey,
  onSelectLesson,
  onToggleComplete,
  onToggleFavorite,
}: CurriculumTreeProps) {
  const nodes = useMemo(() => buildCurriculumTree(sections, folderPath), [sections, folderPath]);
  const branchIds = useMemo(() => collectBranchIds(nodes), [nodes]);
  const [manual, setManual] = useState<Record<string, boolean>>(
    () => revealLessonPath(nodes, activeLessonId, {}),
  );
  const [visited, setVisited] = useState<Record<string, boolean>>(
    () => revealLessonPath(nodes, activeLessonId, {}),
  );
  useEffect(() => {
    setManual((previous) => revealLessonPath(nodes, activeLessonId, previous));
    setVisited((previous) => revealLessonPath(nodes, activeLessonId, previous));
  }, [activeLessonId, navigationKey]);

  const isOpen = (node: CurriculumNode): boolean =>
    manual[node.id] ?? false;

  const setOpen = (node: CurriculumNode, open: boolean) => {
    setManual((prev) => ({ ...prev, [node.id]: open }));
    if (open) setVisited((prev) => ({ ...prev, [node.id]: true }));
  };

  const setAll = (open: boolean) => {
    setManual(Object.fromEntries([...branchIds].map((id) => [id, open])));
    if (open) setVisited(Object.fromEntries([...branchIds].map((id) => [id, true])));
  };

  const renderNode = (node: CurriculumNode) => {
    if (!node.children.length && node.section) {
      return (
        <SectionAccordion
          key={node.id}
          section={node.section}
          activeLessonId={activeLessonId}
          navigationKey={navigationKey}
          displayTitle={node.title}
          depth={node.depth}
          expanded={isOpen(node)}
          onExpandedChange={(open) => setOpen(node, open)}
          onSelectLesson={onSelectLesson}
          onToggleComplete={onToggleComplete}
          onToggleFavorite={onToggleFavorite}
        />
      );
    }

    const open = isOpen(node);
    const completed = node.lessons.filter((lesson) => lesson.completed).length;
    const allComplete = node.lessons.length > 0 && completed === node.lessons.length;
    const pct = node.lessons.length ? (completed / node.lessons.length) * 100 : 0;
    const duration = node.lessons.reduce((sum, lesson) => sum + lesson.duration, 0);

    return (
      <div key={node.id} data-tree-branch={node.id}>
        <button
          onClick={() => setOpen(node, !open)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(node, e.key === "ArrowRight");
            }
          }}
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${node.title}`}
          title={duration > 0 ? formatDuration(duration) : undefined}
          className="flex w-full items-center gap-3 rounded-xl py-2.5 pr-3 text-left transition-colors hover:bg-secondary/70"
          style={{ paddingLeft: 12 + node.depth * 14 }}
        >
          {allComplete ? (
            <CheckCircle className="size-4 shrink-0 text-primary" weight="fill" aria-label="Folder complete" />
          ) : (
            <ProgressRing value={pct} size={16} stroke={2.25} />
          )}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-sans text-[13px] font-semibold text-foreground">
              {node.title}
            </span>
            <span className="font-sans text-xs text-muted-foreground tabular-nums">
              {completed} of {node.lessons.length}
              {duration > 0 && <> · {formatDuration(duration)}</>}
            </span>
          </span>
          <CaretDown
            className="size-3.5 shrink-0 text-muted-foreground"
            style={{ transform: open ? "rotate(0deg)" : "rotate(-90deg)", transition: `transform 300ms ${EASE}` }}
          />
        </button>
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
            {(open || visited[node.id]) && (
              <>
                {node.section && (
                  <SectionAccordion
                    section={node.section}
                    activeLessonId={activeLessonId}
                    navigationKey={navigationKey}
                    depth={node.depth + 1}
                    hideHeader
                    expanded={open}
                    onSelectLesson={onSelectLesson}
                    onToggleComplete={onToggleComplete}
                    onToggleFavorite={onToggleFavorite}
                  />
                )}
                {node.children.map(renderNode)}
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div>
      {branchIds.size > 0 && (
        <div className="flex items-center gap-1 px-3 pb-1">
          <button
            onClick={() => setAll(true)}
            className="rounded-md px-2 py-1 font-sans text-[11px] text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground"
          >
            Expand all
          </button>
          <span className="text-muted-foreground/50">·</span>
          <button
            onClick={() => setAll(false)}
            className="rounded-md px-2 py-1 font-sans text-[11px] text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground"
          >
            Collapse all
          </button>
        </div>
      )}
      {nodes.map(renderNode)}
    </div>
  );
}
