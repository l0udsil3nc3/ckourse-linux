import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import { getAllSettings, setSetting } from "@/next/lib/store";
import { reportError } from "@/next/lib/posthog";
import type { AppSettings } from "@/next/types";

const DEFAULTS: AppSettings = {
  autoplay_next: true,
  autoplay_delay_secs: 5,
  resume_position: true,
  default_speed: 1,
  default_volume: 100,
  skip_forward_secs: 10,
  skip_backward_secs: 10,
  seek_veil: false,
  show_stats: true,
  type_to_search: false,
};

export const AUTOPLAY_DELAY_MAX = 15;

function clampDelay(raw: string | undefined): number {
  const n = Number(raw);
  if (raw === undefined || raw === "" || Number.isNaN(n)) return 5;
  return Math.min(Math.max(Math.round(n), 0), AUTOPLAY_DELAY_MAX);
}

function parse(raw: Record<string, string>): AppSettings {
  const volume = Number(raw.default_volume);
  return {
    autoplay_next: raw.autoplay_next !== "false",
    // 0 is a valid delay (instant skip), so coerce explicitly rather than
    // falling back through `|| 5`, which would turn 0 into the default.
    autoplay_delay_secs: clampDelay(raw.autoplay_delay_secs),
    resume_position: raw.resume_position !== "false",
    default_speed: Number(raw.default_speed) || 1,
    default_volume: Number.isFinite(volume) ? Math.min(100, Math.max(0, volume)) : 100,
    skip_forward_secs: Number(raw.skip_forward_secs) || 10,
    skip_backward_secs: Number(raw.skip_backward_secs) || 10,
    seek_veil: raw.seek_veil === "true",
    show_stats: raw.show_stats !== "false",
    type_to_search: raw.type_to_search === "true",
  };
}

interface SettingsContextValue {
  settings: AppSettings;
  loaded: boolean;
  update: (key: string, value: string) => void;
  reload: () => Promise<void>;
}

export const SettingsContext = createContext<SettingsContextValue>({
  settings: DEFAULTS,
  loaded: false,
  update: () => {},
  reload: async () => {},
});

export function useSettings() {
  return useContext(SettingsContext);
}

export function useSettingsProvider() {
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const confirmed = useRef<Record<string, string>>({});
  const versions = useRef<Record<string, number>>({});
  const writes = useRef<Promise<void>>(Promise.resolve());
  const alive = useRef(false);
  const settings = parse(raw);

  const reload = useCallback(async () => {
    await writes.current;
    const atStart = { ...versions.current };
    const s = await getAllSettings();
    if (!alive.current) return;
    // Do not let an older read overwrite a setting edited while it was loading.
    setRaw((prev) => {
      const next = { ...s };
      for (const key of new Set([...Object.keys(s), ...Object.keys(versions.current)])) {
        if (versions.current[key] !== atStart[key]) {
          if (prev[key] === undefined) delete next[key];
          else next[key] = prev[key];
        } else if (s[key] === undefined) {
          delete confirmed.current[key];
        } else {
          confirmed.current[key] = s[key];
        }
      }
      return next;
    });
    setLoaded(true);
  }, []);

  useEffect(() => {
    alive.current = true;
    void reload().catch((err) => {
      if (!alive.current) return;
      reportError(err, "Settings.load");
      toast.error("Couldn't load settings", {
        description: "Using defaults for now. Reopen the app to retry.",
      });
    }).finally(() => {
      // A failed read must not leave the player waiting forever for initialTime.
      if (alive.current) setLoaded(true);
    });
    return () => { alive.current = false; };
  }, [reload]);

  const update = useCallback((key: string, value: string) => {
    const version = (versions.current[key] ?? 0) + 1;
    versions.current[key] = version;
    setRaw((prev) => ({ ...prev, [key]: value }));
    // Preserve write order, including rapid slider/toggle changes. Keep a
    // confirmed value so a failed latest write can roll back without discarding
    // a newer pending edit.
    writes.current = writes.current.then(async () => {
      try {
        await setSetting(key, value);
        confirmed.current[key] = value;
      } catch (err) {
        reportError(err, "Settings.save", { key });
        if (!alive.current) return;
        if (versions.current[key] === version) {
          setRaw((prev) => {
            const next = { ...prev };
            if (confirmed.current[key] === undefined) delete next[key];
            else next[key] = confirmed.current[key];
            return next;
          });
        }
        toast.error("Couldn't save setting", {
          id: "settings-save-error",
          description: "The change wasn't saved. Please try again.",
        });
      }
    });
  }, []);

  return { settings, loaded, update, reload };
}
