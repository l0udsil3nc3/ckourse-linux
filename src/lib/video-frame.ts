/**
 * A tiny seek target that makes WebKit re-decode a paused video after a resize
 * (notably a fullscreen toggle), when it otherwise drops the composited frame.
 * Returns null when there is no safe one-frame move.
 */
export function pausedFrameRefreshTarget(
  currentTime: number,
  duration: number,
): number | null {
  if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }
  const delta = currentTime >= duration - 0.05 ? -1 / 30 : 1 / 30;
  const target = Math.max(0, Math.min(duration, currentTime + delta));
  return Math.abs(target - currentTime) < 0.0001 ? null : target;
}
