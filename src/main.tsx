/**
 * Entry point. Picks one of two complete UI trees before anything mounts:
 *
 *   ckourse.design = "v13"     → upstream 1.3 redesign (src/next)
 *   anything else / unset      → current Ckourse design (src/bootstrap)
 *
 * The choice is read before mount so only one stylesheet is ever loaded, which
 * keeps the two designs from fighting over the same CSS custom properties.
 * Toggling reloads the window (see Settings → Appearance → Design).
 */
export const DESIGN_STORAGE_KEY = "ckourse.design";

const design =
  typeof localStorage === "undefined"
    ? null
    : localStorage.getItem(DESIGN_STORAGE_KEY) ??
      (import.meta.env.VITE_DESIGN === "v13" ? "v13" : null);

const entry =
  design === "v13" ? import("./next/bootstrap") : import("./bootstrap");

void entry.catch((err) => {
  console.error("Failed to start Ckourse", err);
});
