import type { Lesson, Section } from "@/next/types";

export interface CurriculumNode {
  id: string;
  title: string;
  depth: number;
  children: CurriculumNode[];
  /** Lessons directly in this directory, not in its children. */
  section?: Section;
  /** All descendant lessons, for aggregate progress. */
  lessons: Lesson[];
}

function folderParts(section: Section, root?: string): string[] {
  const base = root?.replace(/\/+$/, "");
  if (base?.startsWith("/") && section.lessons.length) {
    const directories = section.lessons.map((lesson) => {
      if (!lesson.videoPath.startsWith(`${base}/`)) return null;
      return lesson.videoPath.slice(base.length + 1).split("/").slice(0, -1);
    });
    const first = directories[0];
    if (first && directories.every((parts) => parts?.join("/") === first.join("/"))) {
      // Root-level videos still need a visible group; never split literal dashes.
      return first.length ? first : [section.title || "Lessons"];
    }
  }
  // Older/remote data has no reliable directory identity. Use only the parser's
  // exact separator, not bare em dashes inside names.
  return section.title.split(" — ").filter(Boolean).length
    ? section.title.split(" — ").filter(Boolean) : [section.title || "Lessons"];
}

export function buildCurriculumTree(sections: Section[], root?: string): CurriculumNode[] {
  const roots: CurriculumNode[] = [];
  const nodes = new Map<string, CurriculumNode>();
  for (const section of sections) {
    const titles = folderParts(section, root);
    let siblings = roots;
    const ancestors: CurriculumNode[] = [];
    for (let depth = 0; depth < titles.length; depth++) {
      const id = JSON.stringify(titles.slice(0, depth + 1));
      let node = nodes.get(id);
      if (!node) {
        node = { id, title: titles[depth], depth, children: [], lessons: [] };
        nodes.set(id, node);
        siblings.push(node);
      }
      ancestors.push(node);
      siblings = node.children;
    }
    const leaf = ancestors[ancestors.length - 1];
    leaf.section = leaf.section
      ? { ...leaf.section, lessons: [...leaf.section.lessons, ...section.lessons] }
      : section;
    for (const node of ancestors) node.lessons.push(...section.lessons);
  }
  return roots;
}

export function nodeContainsLesson(node: CurriculumNode, lessonId: number | undefined): boolean {
  return lessonId != null && node.lessons.some((lesson) => lesson.id === lessonId);
}

export function collectBranchIds(nodes: CurriculumNode[], ids = new Set<string>()): Set<string> {
  for (const node of nodes) {
    ids.add(node.id); // Leaf folders have expandable lesson lists too.
    collectBranchIds(node.children, ids);
  }
  return ids;
}

/** Reveal the active path without closing folders the user already opened. */
export function revealLessonPath(
  nodes: CurriculumNode[], lessonId: number | undefined, previous: Record<string, boolean>,
): Record<string, boolean> {
  const next = { ...previous };
  const visit = (items: CurriculumNode[]) => {
    for (const node of items) {
      if (nodeContainsLesson(node, lessonId)) next[node.id] = true;
      visit(node.children);
    }
  };
  visit(nodes);
  return next;
}
