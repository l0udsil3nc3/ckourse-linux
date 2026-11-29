import { useEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { PlayIcon as Play } from "@phosphor-icons/react";
import { cn } from "@/next/lib/utils";
import { CourseCover } from "@/next/components/dashboard/CourseCover";
import { formatTimestamp } from "@/next/lib/format";

interface MomentFrameProps {
  noteId: number;
  courseTitle: string;
  accentColor: string;
  videoPath: string;
  /** The moment the note points at; without one the course cover stands in */
  seconds?: number;
  /** Play a muted preview from the moment while the pointer is over `hovered` */
  hovered?: boolean;
  className?: string;
}

// The revisit card and note grid can request the same frame simultaneously.
const pendingFrames = new Map<string, Promise<ArrayBuffer>>();
function loadFrame(noteId: number, seconds: number): Promise<ArrayBuffer> {
  const key = `${noteId}:${seconds}`;
  let pending = pendingFrames.get(key);
  if (!pending) {
    pending = invoke<ArrayBuffer>("get_note_frame", { noteId, seconds });
    pendingFrames.set(key, pending);
    void pending.then(
      () => pendingFrames.delete(key),
      () => pendingFrames.delete(key),
    );
  }
  return pending;
}

/**
 * Only local files are framed: remote sources would stream from the network for
 * every card. Matroska works with the bundled GStreamer demuxer; `.ts` still
 * needs remuxing before WebKit can decode it.
 */
function frameSrc(videoPath: string): string | null {
  if (!videoPath || videoPath.startsWith("srv:") || videoPath.startsWith("gdrive:")) return null;
  if (/\.(ts|avi|wmv|flv)$/i.test(videoPath)) return null;
  return convertFileSrc(videoPath, "stream");
}

/** The still from the exact moment a note was written, so you recognise it before you read it. */
export function MomentFrame({ noteId, courseTitle, accentColor, videoPath, seconds, hovered = false, className }: MomentFrameProps) {
  const ref = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [frame, setFrame] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const src = seconds != null ? frameSrc(videoPath) : null;
  const canExtract = !!videoPath && !videoPath.startsWith("srv:") &&
    !videoPath.startsWith("gdrive:") && seconds != null;

  // Don't touch the disk until the card is near the viewport, and let go once it leaves
  useEffect(() => {
    if (!canExtract) return;
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [canExtract]);

  // Native single-frame decoding avoids WebKit/GStreamer's blank canvas
  // readback. The backend caches JPEGs by source metadata and exact timestamp.
  useEffect(() => {
    setFrame(null);
    setFailed(false);
    setReady(false);
    if (!visible || !canExtract || seconds == null) return;
    let alive = true;
    let url: string | undefined;
    loadFrame(noteId, seconds).then((bytes) => {
      if (!alive) return;
      url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
      setFrame(url);
    }).catch((error) => {
      if (alive) console.debug("Note frame unavailable", { noteId, seconds, error });
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [noteId, videoPath, seconds, visible, canExtract]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !ready || seconds == null) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (hovered && !reduceMotion) {
      video.play().catch(() => {});
    } else {
      video.pause();
      video.currentTime = seconds;
    }
  }, [hovered, ready, seconds]);

  // The still no longer needs a browser decoder. Keep the upstream hover
  // preview only, and leave the JPEG visible until that video has sought.
  const showVideo = src && visible && !failed && hovered &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    if (!showVideo) setReady(false);
  }, [showVideo]);

  return (
    <div ref={ref} className={cn("relative aspect-video overflow-hidden bg-secondary", className)}>
      <CourseCover title={courseTitle} accentColor={accentColor} showTitle={false} className="absolute inset-0" />

      {frame && <img src={frame} alt="" className="absolute inset-0 size-full object-cover" />}

      {showVideo && (
        <video
          ref={videoRef}
          src={src}
          preload="metadata"
          muted
          playsInline
          disablePictureInPicture
          tabIndex={-1}
          aria-hidden="true"
          onLoadedMetadata={(e) => {
            const video = e.currentTarget;
            const target = seconds ?? 0;
            if (target > 0) video.currentTime = target;
          }}
          onLoadedData={() => {
            if (seconds === 0) setReady(true);
          }}
          onSeeked={() => setReady(true)}
          onError={() => setFailed(true)}
          className={cn(
            "absolute inset-0 size-full object-cover transition-opacity duration-300",
            ready ? "opacity-100" : "opacity-0",
          )}
        />
      )}

      {/* Hairline inner edge, matching the covers */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/10" />

      {seconds != null && (
        <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/65 py-0.5 pr-2 pl-1.5 font-mono text-[11px] font-semibold text-white backdrop-blur-md">
          <Play weight="fill" className="size-2.5" aria-hidden="true" />
          {formatTimestamp(seconds)}
        </span>
      )}
    </div>
  );
}
