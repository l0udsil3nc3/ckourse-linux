import { useMemo, useRef, useState } from "react";
import { cn } from "@/next/lib/utils";
import { COURSE_COLORS } from "@/next/lib/color";
import { accentAtHue, DEFAULT_ACCENT, hexToHue } from "@/next/lib/accent";
import { SPRING_SNAPPY } from "@/next/lib/constants";

interface AccentColorPickerProps {
  /** Hue in degrees (0–360). */
  hue: number;
  onChange: (hue: number) => void;
  labelledBy?: string;
  className?: string;
}

const PRESETS = [
  { name: "Default", value: DEFAULT_ACCENT },
  ...COURSE_COLORS,
];

/** Full hue circle, including the brand lime that course covers deliberately avoid. */
export function AccentColorPicker({ hue, onChange, labelledBy, className }: AccentColorPickerProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const theme = document.documentElement.classList.contains("light") ? "light" : "dark";
  const position = ((hue % 360) + 360) % 360 / 360;

  const track = useMemo(
    () =>
      `linear-gradient(to right, ${Array.from({ length: 37 }, (_, i) => accentAtHue(i * 10, theme)).join(", ")})`,
    [theme],
  );

  const setFromPointer = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    onChange(Math.min(360, Math.max(0, ((clientX - r.left) / r.width) * 360)));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 12 : 2;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange((hue + step) % 360);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange((hue - step + 360) % 360);
    else if (e.key === "Home") onChange(0);
    else if (e.key === "End") onChange(359);
    else return;
    e.preventDefault();
  };

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-labelledby={labelledBy}
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={Math.round(hue)}
        aria-valuetext="Accent hue"
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          setFromPointer(e.clientX);
        }}
        onPointerMove={(e) => dragging && setFromPointer(e.clientX)}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        className="relative h-7 cursor-pointer touch-none rounded-full focus-visible:outline-offset-4"
        style={{ backgroundImage: track }}
      >
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-black/10" />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 size-6 rounded-full border-[3px] border-white shadow-[0_1px_4px_rgb(0_0_0/0.35)]"
          style={{
            left: `calc(${position * 100}% - ${position * 28}px + 2px)`,
            backgroundColor: accentAtHue(hue, theme),
            transform: `translateY(-50%) scale(${dragging ? 1.15 : 1})`,
            transition: dragging ? `transform ${SPRING_SNAPPY}` : `left ${SPRING_SNAPPY}, transform ${SPRING_SNAPPY}`,
          }}
        />
      </div>

      <div role="radiogroup" aria-label="Accent presets" className="flex flex-wrap justify-between gap-y-2">
        {PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            role="radio"
            aria-checked={Math.abs(hexToHue(preset.value) - hue) < 2 || Math.abs(hexToHue(preset.value) - hue) > 358}
            aria-label={preset.name}
            title={preset.name}
            onClick={() => onChange(hexToHue(preset.value))}
            className={cn(
              "size-5 rounded-full ring-offset-2 ring-offset-card transition-shadow duration-150",
              (Math.abs(hexToHue(preset.value) - hue) < 2 || Math.abs(hexToHue(preset.value) - hue) > 358)
                ? "ring-2 ring-foreground"
                : "hover:ring-2 hover:ring-border",
            )}
            style={{ backgroundColor: accentAtHue(hexToHue(preset.value), theme) }}
          />
        ))}
      </div>
    </div>
  );
}
