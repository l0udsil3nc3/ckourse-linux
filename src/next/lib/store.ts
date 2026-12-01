import { invoke } from "@tauri-apps/api/core";
import type {
  Course,
  CourseDetail,
  Note,
  NoteWithCourse,
  FavoriteLesson,
  Subtitle,
  SaveCourseConfig,
  ParsedCourse,
  DashboardStats,
  ProgressData,
  LibraryStats,
  SearchResult,
  ContentSearchResult,
} from "@/next/types";
import { noteSearchResults, rankSearchResults } from "@/next/lib/search";

// The sidebar and the page under it often ask for the same data in the same tick;
// calls made while an identical one is in flight share its result.
const inFlight = new Map<string, Promise<unknown>>();
function shared<T>(command: string): Promise<T> {
  let p = inFlight.get(command) as Promise<T> | undefined;
  if (!p) {
    p = invoke<T>(command).finally(() => inFlight.delete(command));
    inFlight.set(command, p);
  }
  return p;
}

export async function getCourses(): Promise<Course[]> {
  return shared<Course[]>("get_courses");
}

/** Courses you've opened, most recently watched first. */
export function byLastWatched(courses: Course[]): Course[] {
  return courses
    .filter((c) => c.lastWatched)
    .sort((a, b) => new Date(b.lastWatched!).getTime() - new Date(a.lastWatched!).getTime());
}

export async function getCourse(courseId: number): Promise<Course | null> {
  return invoke<Course | null>("get_course", { courseId });
}

export async function getCourseDetail(
  courseId: number,
): Promise<CourseDetail | null> {
  return invoke<CourseDetail | null>("get_course_detail", { courseId });
}

export async function importCourse(
  parsed: ParsedCourse,
  config: SaveCourseConfig,
): Promise<number> {
  return invoke<number>("import_course", { parsed, config });
}

export async function updateCourse(
  courseId: number,
  title: string,
  author: string,
  accentColor: string,
  category: string,
): Promise<void> {
  return invoke("update_course", { courseId, title, author, accentColor, category });
}

export async function resetCourseProgress(courseId: number): Promise<void> {
  return invoke("reset_course_progress", { courseId });
}

export async function deleteCourse(courseId: number): Promise<void> {
  return invoke("delete_course", { courseId });
}

export async function toggleLessonCompleted(
  lessonId: number,
): Promise<boolean> {
  return invoke<boolean>("toggle_lesson_completed", { lessonId });
}

export async function updateLessonDuration(
  lessonId: number,
  duration: number,
): Promise<void> {
  return invoke("update_lesson_duration", { lessonId, duration });
}

export async function saveLessonPosition(
  lessonId: number,
  position: number,
): Promise<void> {
  return invoke("save_lesson_position", { lessonId, position });
}

export async function setLastWatched(
  courseId: number,
  lessonId: number,
): Promise<void> {
  await invoke("set_last_watched", { courseId, lessonId });
  window.dispatchEvent(new Event(PROGRESS_CHANGE_EVENT));
}

export async function getAllNotes(): Promise<NoteWithCourse[]> {
  return invoke<NoteWithCourse[]>("get_all_notes");
}

export async function getCourseNotes(courseId: number): Promise<Note[]> {
  return invoke<Note[]>("get_course_notes", { courseId });
}

export async function addNote(
  courseId: number,
  lessonId: number,
  lessonTitle: string,
  content: string,
): Promise<Note> {
  return invoke<Note>("add_note", { courseId, lessonId, lessonTitle, content });
}

export async function updateNote(
  noteId: number,
  content: string,
): Promise<void> {
  return invoke("update_note", { noteId, content });
}

export async function deleteNote(noteId: number): Promise<void> {
  return invoke("delete_note", { noteId });
}

export async function toggleBookmark(courseId: number): Promise<boolean> {
  return invoke<boolean>("toggle_bookmark", { courseId });
}

export async function toggleFavorite(lessonId: number): Promise<boolean> {
  return invoke<boolean>("toggle_favorite", { lessonId });
}

export async function getAllFavorites(): Promise<FavoriteLesson[]> {
  return invoke<FavoriteLesson[]>("get_all_favorites");
}

export async function getBookmarkedCourses(): Promise<Course[]> {
  return invoke<Course[]>("get_bookmarked_courses");
}

export async function getDashboardStats(): Promise<DashboardStats> {
  return shared<DashboardStats>("get_dashboard_stats");
}

export async function getProgressData(): Promise<ProgressData> {
  return invoke<ProgressData>("get_progress_data");
}

export async function getLessonSubtitles(
  lessonId: number,
): Promise<Subtitle[]> {
  return invoke<Subtitle[]>("get_lesson_subtitles", { lessonId });
}

export async function getSubtitleVtt(path: string): Promise<string> {
  return invoke<string>("get_subtitle_vtt", { path });
}

/** Raw bytes of an imported resource, from whichever source the course lives on. */
export async function readResource(resourceId: number): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("read_resource", { resourceId });
}

/** Open a local resource in the system's default app. */
export async function openResource(resourceId: number): Promise<void> {
  return invoke<void>("open_resource", { resourceId });
}

export async function getAllSettings(): Promise<Record<string, string>> {
  const pairs = await invoke<[string, string][]>("get_all_settings");
  return Object.fromEntries(pairs);
}

export async function setSetting(key: string, value: string): Promise<void> {
  return invoke("set_setting", { key, value });
}

export async function getLibraryStats(): Promise<LibraryStats> {
  return invoke<LibraryStats>("get_library_stats");
}

export async function deleteAllData(): Promise<void> {
  return invoke("delete_all_data");
}

export async function getCustomCategories(): Promise<string[]> {
  return invoke<string[]>("get_custom_categories");
}

export async function addCustomCategory(name: string): Promise<void> {
  return invoke("add_custom_category", { name });
}

export async function deleteCustomCategory(name: string): Promise<void> {
  return invoke("delete_custom_category", { name });
}

export async function searchContent(query: string): Promise<SearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const [content, notes] = await Promise.all([
    invoke<ContentSearchResult[]>("search_content", { query: q }),
    shared<NoteWithCourse[]>("get_all_notes"),
  ]);
  return rankSearchResults([...content, ...noteSearchResults(notes, q)], q);
}

export interface ResumeTarget {
  courseId: number;
  lessonId: number;
}

/** The last-played lesson across the library, if anything was played yet. */
export async function getResumeTarget(): Promise<ResumeTarget | null> {
  return invoke<ResumeTarget | null>("get_resume_target");
}

export interface RecentLesson {
  lessonId: number;
  courseId: number;
  courseTitle: string;
  lessonTitle: string;
  accentColor: string;
  lastPosition: number;
  duration: number;
  lastWatchedAt: string;
}

/** Last played videos across the whole library, newest first. */
export async function getRecentLessons(limit = 3): Promise<RecentLesson[]> {
  return invoke<RecentLesson[]>("get_recent_lessons", { limit });
}

export const PROGRESS_CHANGE_EVENT = "ckourse-progress-change";

export interface CourseFileScan {
  added: { path: string; title: string; sectionTitle: string }[];
  missing: { lessonId: number; title: string; videoPath: string }[];
  unchangedCount: number;
}

export interface RescanSummary {
  lessonsAdded: number;
  lessonsRemoved: number;
}

/** Compare the course folder on disk against lessons in the DB. */
export async function scanCourseFiles(courseId: number): Promise<CourseFileScan> {
  return invoke<CourseFileScan>("scan_course_files", { courseId });
}

/** Apply added/removed files: drop missing lessons, import new ones. */
export async function rescanCourseFiles(courseId: number): Promise<RescanSummary> {
  return invoke<RescanSummary>("rescan_course_files", { courseId });
}
