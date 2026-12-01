import { firstTimestamp, noteText } from "@/next/lib/notes";
import type { NoteSearchResult, NoteWithCourse, SearchResult } from "@/next/types";

export function searchWords(query: string): string[] {
  return [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))];
}

function normalise(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Exact title, prefix, phrase, then all words anywhere (in any order). */
export function titleRelevance(text: string, query: string): number {
  const title = normalise(text), q = normalise(query);
  const words = searchWords(q);
  if (!words.length || !words.every((word) => title.includes(word))) return 0;
  if (title === q) return 4;
  if (title.startsWith(q)) return 3;
  if (title.includes(q)) return 2;
  return 1;
}

/** Stable ties preserve backend recency; apply per-kind limits only after ranking. */
export function rankSearchResults(results: SearchResult[], query: string): SearchResult[] {
  const score = (r: SearchResult) => r.kind === "note" ? 0
    : titleRelevance(r.kind === "course" ? r.courseTitle : r.lessonTitle ?? "", query);
  const limits = { course: 5, section: 5, lesson: 10, note: 10 };
  const counts = { course: 0, section: 0, lesson: 0, note: 0 };
  return results
    .filter((r) => r.kind === "note" || score(r) > 0)
    .sort((a, b) => score(b) - score(a))
    .filter((r) => ++counts[r.kind] <= limits[r.kind]);
}

/** Keep excerpts centred on the match, including matches deep inside long notes. */
export function noteSearchResults(notes: NoteWithCourse[], query: string): NoteSearchResult[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const matches: NoteSearchResult[] = [];
  // get_all_notes returns newest edits first. Each note appears only once, even
  // when its video is shared by several courses.
  for (const note of notes) {
    // Preserve block boundaries before extracting text from the stored rich HTML.
    const text = noteText(note.content.replace(/<br\b[^>]*>|<\/(?:p|div|li|h[1-6])>/gi, " "))
      .replace(/\s+/g, " ").trim();
    const lower = text.toLowerCase();
    if (!words.every((word) => lower.includes(word))) continue;
    const index = Math.min(...words.map((word) => lower.indexOf(word)));
    const matchLength = Math.max(...words.map((word) => word.length));
    const start = Math.max(0, index - 45);
    const end = Math.min(text.length, Math.max(start + 160, index + matchLength + 45));
    matches.push({
      kind: "note",
      courseId: note.courseId,
      courseTitle: note.courseTitle,
      accentColor: note.accentColor,
      lessonId: note.lessonId,
      lessonTitle: note.lessonTitle,
      noteId: note.id,
      excerpt: `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`,
      timestamp: firstTimestamp(note.content)?.seconds ?? null,
    });
    if (matches.length === 10) break;
  }
  return matches;
}
