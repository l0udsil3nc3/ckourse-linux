import { toast } from "sonner";
import { reportError } from "@/next/lib/posthog";
import {
  addNote,
  deleteCourse,
  getCourse,
  getCourseDetail,
  getCourseNotes,
  getLessonSubtitles,
  importCourse,
  saveLessonPosition,
  setLastWatched,
  toggleBookmark,
  toggleFavorite,
  toggleLessonCompleted,
} from "@/next/lib/store";
import type {
  Course,
  CourseDetail,
  Lesson,
  Note,
  ParsedCourse,
  ParsedResource,
  ResourceType,
  SaveCourseConfig,
  Subtitle,
} from "@/next/types";

export interface DeletedCourseSnapshot {
  course: Course;
  detail: CourseDetail;
  /** Notes owned by the removed course, not notes shared from another course. */
  notes: Note[];
  subtitles: Record<number, Subtitle[]>;
}

/**
 * Remove a course with a short undo window. The snapshot is taken before any
 * deletion so a failed capture never costs the user their notes.
 */
export async function removeCourseWithUndo(
  course: Course,
  backTo: string,
  navigate: (path: string) => void,
): Promise<boolean> {
  let captured: DeletedCourseSnapshot | null = null;
  try {
    captured = await captureCourseSnapshot(course.id);
  } catch (err) {
    reportError(err, "CourseDetail.captureForUndo", { courseId: course.id });
    toast.error("Couldn't prepare the removal", {
      description: "Nothing was deleted. Please try again.",
    });
    return false;
  }

  const snapshot = captured;
  await deleteCourse(course.id);
  navigate(backTo);
  toast("Course removed", {
    description: snapshot
      ? `${course.title} can be restored for a short time.`
      : `${course.title} was removed from your library.`,
    duration: 10000,
    action: snapshot ? {
      label: "Undo",
      onClick: async () => {
        try {
          const restoredId = await restoreDeletedCourse(snapshot);
          toast.success("Course restored");
          navigate(`/course/${restoredId}`);
        } catch (err) {
          reportError(err, "CourseDetail.undoDelete", { courseId: course.id });
          toast.error("Couldn't restore the course", {
            description: "Its files may have moved. Import the folder again to recover it.",
          });
        }
      },
    } : undefined,
  });
  return true;
}

/** Capture everything needed to recreate the course before it is removed. */
export async function captureCourseSnapshot(
  courseId: number,
): Promise<DeletedCourseSnapshot | null> {
  const [course, detail, courseNotes] = await Promise.all([
    getCourse(courseId),
    getCourseDetail(courseId),
    getCourseNotes(courseId),
  ]);
  if (!course || !detail) return null;

  const subtitles: Record<number, Subtitle[]> = {};
  for (const lesson of detail.sections.flatMap((section) => section.lessons)) {
    subtitles[lesson.id] = await getLessonSubtitles(lesson.id).catch(() => []);
  }

  // getCourseNotes also returns notes from other courses that share a video.
  // Those still belong elsewhere; duplicating them here would create orphans.
  return {
    course,
    detail,
    notes: courseNotes.filter((note) => note.courseId === courseId),
    subtitles,
  };
}

const RESOURCE_TYPES = new Set(["pdf", "document", "text", "archive", "image", "code", "link", "other"]);
function parsedResource(resource: { title: string; path: string; type: string }): ParsedResource {
  return {
    title: resource.title,
    path: resource.path,
    type: RESOURCE_TYPES.has(resource.type) ? resource.type as ResourceType : "other",
  };
}

/**
 * Recreate a removed course from the snapshot using existing commands.
 * Lesson IDs change on import; video paths are the stable identity for
 * restoring notes, positions, completion, favourites and watch history.
 */
export async function restoreDeletedCourse(snapshot: DeletedCourseSnapshot): Promise<number> {
  const { course, detail, notes, subtitles } = snapshot;
  const oldLessons = detail.sections.flatMap((section) => section.lessons);

  const parsed: ParsedCourse = {
    title: course.title,
    description: course.description,
    thumbnailPath: course.thumbnailPath,
    folderPath: course.folderPath,
    confidence: "high",
    confidenceReasons: ["Restored from undo"],
    totalVideoCount: oldLessons.length,
    sections: detail.sections.map((section, sectionOrder) => ({
      title: section.title,
      order: sectionOrder,
      lessons: section.lessons.map((lesson, lessonOrder) => ({
        title: lesson.title,
        order: lessonOrder,
        videoPath: lesson.videoPath,
        durationSecs: lesson.duration,
        subtitles: (subtitles[lesson.id] ?? []).map((track) => ({
          path: track.path,
          language: track.language,
          isPositionalMatch: false,
        })),
        resources: detail.resources
          .filter((resource) => resource.lessonId === lesson.id)
          .map(parsedResource),
      })),
    })),
    resources: detail.resources.filter((resource) => resource.lessonId === null).map(parsedResource),
  };

  const config: SaveCourseConfig = {
    title: course.title,
    author: course.author,
    accentColor: course.accentColor,
    category: course.category,
  };
  const newCourseId = await importCourse(parsed, config);

  const fresh = await getCourseDetail(newCourseId);
  if (!fresh) throw new Error("Restored course could not be loaded.");
  const byPath = new Map<string, number>();
  for (const lesson of fresh.sections.flatMap((section) => section.lessons)) {
    if (!byPath.has(lesson.videoPath)) byPath.set(lesson.videoPath, lesson.id);
  }
  const oldById = new Map<number, Lesson>(oldLessons.map((lesson) => [lesson.id, lesson]));
  const lessonIdFor = (old: Lesson | undefined): number | undefined =>
    old ? byPath.get(old.videoPath) : undefined;

  let lastWatchedLessonId: number | null = null;
  for (const lesson of oldLessons) {
    const newLessonId = lessonIdFor(lesson);
    if (newLessonId == null) continue;
    if (lesson.completed) await toggleLessonCompleted(newLessonId);
    if (lesson.lastPosition > 0) await saveLessonPosition(newLessonId, lesson.lastPosition);
    if (lesson.favorited) await toggleFavorite(newLessonId);
    if (lesson.isLastWatched) lastWatchedLessonId = newLessonId;
  }
  if (course.bookmarked) await toggleBookmark(newCourseId);
  if (lastWatchedLessonId != null) await setLastWatched(newCourseId, lastWatchedLessonId);

  for (const note of notes) {
    const newLessonId = lessonIdFor(oldById.get(note.lessonId));
    // Notes with a stale lesson ID can still be matched by their video path.
    const target = newLessonId ?? byPath.get(note.videoPath);
    if (target == null) continue;
    await addNote(newCourseId, target, note.lessonTitle, note.content);
  }

  return newCourseId;
}
