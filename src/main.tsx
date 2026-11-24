/**
 * Entry point. Picks one of two complete UI trees before anything mounts:
 *
 *   ckourse.design = "current" → earlier Ckourse design (src/bootstrap)
 *   anything else / unset      → upstream 1.3 redesign (src/next), the default
 *
 * `VITE_DESIGN` overrides the stored choice at build time (useful for testing).
 *
 * The choice is read before mount so only one stylesheet is ever loaded, which
 * keeps the two designs from fighting over the same CSS custom properties.
 * Toggling reloads the window (see Settings → Appearance → Design).
 */
export const DESIGN_STORAGE_KEY = "ckourse.design";

const stored =
  typeof localStorage === "undefined"
    ? null
    : localStorage.getItem(DESIGN_STORAGE_KEY);

const design = import.meta.env.VITE_DESIGN ?? stored ?? "v13";

const entry =
  design === "current" ? import("./bootstrap") : import("./next/bootstrap");

void entry.catch((err) => {
  console.error("Failed to start Ckourse", err);
});
