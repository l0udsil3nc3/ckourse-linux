// Focused regression tests against the real hooks/handlers, without a WebView
// or a real database. This small hook driver is not a DOM/accessibility test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const tick = () => new Promise((r) => setImmediate(r));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

function driver() {
  let slots = [], cursor = 0, effects = [], dirty = false, renderFn, output;
  let frames = new Map(), nextFrame = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const react = {
    createContext: (value) => ({ value }),
    useContext: (context) => context.value,
    useState(initial) {
      const n = cursor++;
      if (!slots[n]) slots[n] = { value: typeof initial === "function" ? initial() : initial };
      return [slots[n].value, (update) => {
        const value = typeof update === "function" ? update(slots[n].value) : update;
        if (!Object.is(value, slots[n].value)) dirty = true;
        slots[n].value = value;
      }];
    },
    useRef(initial) {
      const n = cursor++;
      if (!slots[n]) slots[n] = { current: initial };
      return slots[n];
    },
    useCallback(fn, deps) {
      const n = cursor++;
      if (!slots[n] || !same(slots[n].deps, deps)) slots[n] = { value: fn, deps };
      return slots[n].value;
    },
    useEffect(fn, deps) {
      const n = cursor++;
      if (!slots[n] || !same(slots[n].deps, deps)) {
        const old = slots[n];
        slots[n] = { deps };
        effects.push(() => { old?.cleanup?.(); slots[n].cleanup = fn(); });
      }
    },
  };
  const componentMocks = new Proxy({}, { get: (_, name) => name });
  function load(file, mocks, extra = "") {
    const source = readFileSync(resolve(root, file), "utf8") + extra;
    const js = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    const context = {
      exports, console, setTimeout, clearTimeout, URLSearchParams,
      requestAnimationFrame: (fn) => { frames.set(++nextFrame, fn); return nextFrame; },
      cancelAnimationFrame: (id) => frames.delete(id),
      window: { addEventListener() {}, removeEventListener() {} },
      require: (id) => {
        if (id === "react") return react;
        if (id === "react/jsx-runtime") return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
        if (id in mocks) return mocks[id];
        if (id.includes("/components/") || id === "@phosphor-icons/react") return componentMocks;
        if (id.includes("/constants")) return { routeTitles: {}, EASE_OUT: "", SPRING_SMOOTH: "", spring: () => "" };
        if (id.endsWith("/utils")) return { cn: (...args) => args.filter(Boolean).join(" ") };
        if (id.endsWith("/format")) return { formatDuration: String };
        if (id === "react-router-dom") return {};
        return require(id);
      },
    };
    vm.runInNewContext(js, context, { filename: file });
    return exports;
  }
  function render() {
    dirty = false;
    cursor = 0;
    output = renderFn();
    const pending = effects;
    effects = [];
    pending.forEach((fn) => fn());
    return output;
  }
  return {
    load,
    mount(fn) { renderFn = fn; return render(); },
    render,
    get output() { return output; },
    async flush() {
      for (let i = 0; i < 15; i++) {
        await tick();
        if (!dirty) return;
        render();
      }
      throw new Error("Hook driver failed to settle");
    },
    frame() { const pending = [...frames.values()]; frames.clear(); pending.forEach((fn) => fn()); },
  };
}

function elements(node, type) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap((n) => elements(n, type));
  return [...(node.type === type ? [node] : []), ...elements(node.props?.children, type)];
}

for (const path of ["/", "/notes", "/bookmarks", "/progress", "/settings"]) {
  test(`sidebar ${path} opens its main page even when the course belongs to that tab`, () => {
    const d = driver(), destinations = [];
    const { SidebarButton } = d.load("src/next/components/app-shell/SidebarButton.tsx", {
      "react-router-dom": {
        useLocation: () => ({
          pathname: "/course/1",
          search: `?lesson=2&from=${encodeURIComponent(path)}`,
        }),
        useNavigate: () => (target) => destinations.push(target),
      },
      "@/next/hooks/useSectionMemory": {
        sectionMemory: { get() { throw new Error("Must not restore a course URL"); } },
      },
    });
    const link = SidebarButton({ item: { path, label: path, icon: "Icon" }, collapsed: false, index: 0 });
    link.props.onClick({ preventDefault() {} });
    assert.deepEqual(destinations, [path]);
  });
}

test("switching tabs never restores another section's remembered course", () => {
  const d = driver(), destinations = [];
  const { SidebarButton } = d.load("src/next/components/app-shell/SidebarButton.tsx", {
    "react-router-dom": {
      useLocation: () => ({ pathname: "/course/1", search: "?from=%2F" }),
      useNavigate: () => (target) => destinations.push(target),
    },
    "@/next/hooks/useSectionMemory": {
      sectionMemory: { get() { throw new Error("Must not restore a course URL"); } },
    },
  });
  const link = SidebarButton({ item: { path: "/notes", label: "Notes", icon: "Icon" }, collapsed: true, index: 0 });
  link.props.onClick({ preventDefault() {} });
  assert.deepEqual(destinations, ["/notes"]);
});

test("clicking the current tab's main page preserves its current filters", () => {
  const d = driver(), destinations = [];
  const { SidebarButton } = d.load("src/next/components/app-shell/SidebarButton.tsx", {
    "react-router-dom": {
      useLocation: () => ({ pathname: "/", search: "?q=cardiology" }),
      useNavigate: () => (target) => destinations.push(target),
    },
  });
  const link = SidebarButton({ item: { path: "/", label: "Home", icon: "Icon" }, collapsed: false, index: 0 });
  link.props.onClick({ preventDefault() {} });
  assert.deepEqual(destinations, []);
});

const settings = {
  autoplay_next: true, autoplay_delay_secs: 5, resume_position: true,
  default_speed: 1, default_volume: 100, skip_forward_secs: 10,
  skip_backward_secs: 10, seek_veil: false, show_stats: true, type_to_search: false,
};
const lesson = (id, path) => ({
  id, videoPath: path, title: `Lesson ${id}`, duration: 10, completed: false,
  lastPosition: 35, isLastWatched: false, favorited: false,
});

async function courseHarness(overrides = {}) {
  const d = driver(), saves = [], watched = [], errors = [];
  const first = lesson(1, "/shared.mp4"), second = lesson(2, "/second.mp4");
  const course = { id: 1, title: "Course", author: "", category: "other", accentColor: "#5283E0",
    folderPath: "/course", totalLessons: 2, completedLessons: 0 };
  const props = { course, courseData: { courseId: 1, resources: [], sections: [
    { id: 1, title: "Section", lessons: [first, second] },
  ] }, initialLessonId: 1, navKey: "first", backTo: "/", isVisible: true,
    onDataChange: async () => {}, onEdit() {}, onToggleBookmark: async () => {} };
  const store = {
    getCourseNotes: async () => [],
    getLessonSubtitles: async () => [],
    saveLessonPosition: async (id, time) => { saves.push([id, time]); },
    setLastWatched: async (_, id) => { watched.push(id); },
    ...overrides,
  };
  const { CourseDetailInner } = d.load("src/next/pages/CourseDetail.tsx", {
    "@/next/lib/store": store,
    "@/next/hooks/usePageVisible": {},
    "@/next/hooks/useSettings": { useSettings: () => ({ settings, loaded: true }) },
    "@/next/lib/posthog": { reportError() {} },
    sonner: { toast: { error: (...args) => errors.push(args) } },
  }, "\nexport { CourseDetailInner };");
  d.mount(() => CourseDetailInner(props));
  await d.flush();
  const player = () => elements(d.output, "VideoPlayer")[0].props;
  return { d, saves, watched, errors, props, first, second, player };
}

test("shared-video notes retain note IDs and target the active lesson", async () => {
  const h = await courseHarness({
    getCourseNotes: async () => [
      { id: 40, lessonId: 99, videoPath: "/shared.mp4", content: "shared" },
      { id: 41, lessonId: 1, videoPath: "/other.mp4", content: "different video" },
      { id: 42, lessonId: 1, videoPath: "", content: "legacy" },
    ],
  });
  const notes = elements(h.d.output, "NotesPanel")[0].props.notes;
  assert.deepEqual(Array.from(notes, (n) => [n.id, n.lessonId]), [[40, 1], [42, 1]]);
});

test("switching awaits the outgoing save; repeated next presses do not overlap", async () => {
  const pending = deferred(), events = [];
  const h = await courseHarness({
    saveLessonPosition: async (id, time) => { events.push(["save", id, time]); await pending.promise; },
    setLastWatched: async (_, id) => { events.push(["watched", id]); },
  });
  h.player().onTimeUpdate(23);
  const firstSwitch = h.player().onNext();
  await h.player().onNext();
  await h.d.flush();
  assert.equal(h.player().lesson.id, 1);
  assert.equal(events.filter(([event]) => event === "save").length, 1);
  pending.resolve();
  await firstSwitch;
  await h.d.flush();
  assert.equal(h.player().lesson.id, 2);
  assert.deepEqual(events.slice(0, 2), [["save", 1, 23], ["watched", 2]]);
});

test("failed save keeps the current lesson open and reports the problem", async () => {
  const h = await courseHarness({ saveLessonPosition: async () => { throw new Error("disk full"); } });
  h.player().onTimeUpdate(23);
  await h.player().onNext();
  await h.d.flush();
  assert.equal(h.player().lesson.id, 1);
  assert.equal(h.watched.length, 0);
  assert.equal(h.errors.length, 1);
});

test("failed last-watched write keeps the lesson open and allows retry", async () => {
  let fail = true;
  const h = await courseHarness({
    setLastWatched: async () => { if (fail) throw new Error("disk full"); },
  });
  await h.player().onNext();
  await h.d.flush();
  assert.equal(h.player().lesson.id, 1);
  assert.equal(h.errors.length, 1);
  fail = false;
  await h.player().onNext();
  await h.d.flush();
  assert.equal(h.player().lesson.id, 2);
});

test("last-watched writes preserve playback then switch order", async () => {
  const pending = deferred(), calls = [];
  const h = await courseHarness({
    setLastWatched: async (_, id) => {
      calls.push(id);
      if (id === 1) await pending.promise;
    },
  });
  h.player().onPlayStateChange(true);
  const next = h.player().onNext();
  await h.d.flush();
  assert.deepEqual(calls, [1]);
  pending.resolve();
  await next;
  await h.d.flush();
  assert.deepEqual(calls, [1, 2]);
});

test("a pending switch cannot start playback after leaving the course", async () => {
  const pending = deferred();
  const h = await courseHarness({ setLastWatched: () => pending.promise });
  const next = h.player().onNext();
  await h.d.flush();
  h.props.isVisible = false;
  h.d.render();
  pending.resolve();
  await next;
  await h.d.flush();
  assert.equal(h.player().lesson.id, 1);
  assert.equal(h.player().autoPlay, false);
});

test("a pending switch cannot override a newer lesson deep link", async () => {
  const pending = deferred();
  const h = await courseHarness({ setLastWatched: () => pending.promise });
  const next = h.player().onNext();
  await h.d.flush();
  h.props.navKey = "new-deep-link";
  h.d.render();
  pending.resolve();
  await next;
  await h.d.flush();
  assert.equal(h.player().lesson.id, 1);
});

test("previous is awaited and cleanup does not save a new lesson's time under the old ID", async () => {
  const h = await courseHarness();
  h.player().onTimeUpdate(23);
  await h.player().onNext();
  await h.d.flush();
  h.player().onTimeUpdate(72);
  await h.player().onPrev();
  await h.d.flush();
  assert.equal(h.player().lesson.id, 1);
  assert.ok(h.saves.some(([id, time]) => id === 1 && time === 23));
  assert.ok(h.saves.some(([id, time]) => id === 2 && time === 72));
  assert.ok(!h.saves.some(([id, time]) => id === 1 && time === 72));
  assert.equal(h.player().initialTime, 35); // Do not change resume semantics.
});

test("a rewind to zero is saved, rather than leaving the previous resume point", async () => {
  const h = await courseHarness();
  h.player().onTimeUpdate(0);
  await h.player().onNext();
  await h.d.flush();
  assert.ok(h.saves.some(([id, time]) => id === 1 && time === 0));
});

test("a course refresh failure reports the error without undoing a persisted switch", async () => {
  const h = await courseHarness();
  h.props.onDataChange = async () => { throw new Error("read failure"); };
  h.d.render();
  await h.player().onNext();
  await h.d.flush();
  assert.equal(h.player().lesson.id, 2);
  assert.equal(h.errors.length, 1);
});

test("late subtitles from the previous lesson cannot replace the new lesson's tracks", async () => {
  const pending = deferred();
  const h = await courseHarness({
    getLessonSubtitles: async (id) => id === 1 ? pending.promise : [{ id: 22, lessonId: 2 }],
  });
  await h.player().onNext();
  await h.d.flush();
  assert.equal(h.player().subtitles[0].lessonId, 2);
  pending.resolve([{ id: 11, lessonId: 1 }]);
  await h.d.flush();
  assert.equal(h.player().subtitles[0].lessonId, 2);
});

test("curriculum scrolling affects only its pane and repeats after folder expansion", async () => {
  const h = await courseHarness();
  const pane = elements(h.d.output, "div").find((n) => n.props.ref && n.props.onTransitionEnd);
  const section = { offsetHeight: 1000 };
  const row = { closest: () => section, getBoundingClientRect: () => ({ top: 900, bottom: 940 }) };
  const container = { scrollTop: 0, clientHeight: 400,
    getBoundingClientRect: () => ({ top: 100, bottom: 500 }), querySelector: () => row };
  pane.props.ref.current = container;
  h.d.frame();
  assert.equal(container.scrollTop, 440);
  container.scrollTop = 0;
  pane.props.onTransitionEnd({ propertyName: "grid-template-rows" });
  assert.equal(container.scrollTop, 440);
});

test("unopened folders defer lesson rows, then retain them across closing", async () => {
  const d = driver();
  const { SectionAccordion } = d.load("src/next/components/course-detail/SectionAccordion.tsx", {});
  const props = {
    section: { id: 1, title: "Folder", lessons: [lesson(1, "/one"), lesson(2, "/two")] },
    activeLessonId: 99, onSelectLesson() {}, onToggleComplete() {}, onToggleFavorite() {},
  };
  d.mount(() => SectionAccordion(props));
  assert.equal(elements(d.output, "button").length, 1);
  elements(d.output, "button")[0].props.onClick();
  await d.flush();
  assert.equal(elements(d.output, "button")[0].props["aria-expanded"], true);
  assert.equal(elements(d.output, "button").length, 7);
  elements(d.output, "button")[0].props.onClick();
  await d.flush();
  assert.equal(elements(d.output, "button")[0].props["aria-expanded"], false);
  assert.equal(elements(d.output, "button").length, 7);
});

test("navigating into an unopened folder mounts and reveals its active lesson", async () => {
  const d = driver();
  const { SectionAccordion } = d.load("src/next/components/course-detail/SectionAccordion.tsx", {});
  const props = {
    section: { id: 1, title: "Folder", lessons: [lesson(1, "/one")] },
    activeLessonId: 99, onSelectLesson() {}, onToggleComplete() {}, onToggleFavorite() {},
  };
  d.mount(() => SectionAccordion(props));
  assert.equal(elements(d.output, "button").length, 1);
  props.activeLessonId = 1;
  d.render();
  assert.equal(elements(d.output, "div").some((n) => n.props["data-active-lesson"]), true);
  await d.flush();
  assert.equal(elements(d.output, "button")[0].props["aria-expanded"], true);
});

test("selecting another lesson reopens a manually collapsed active folder", async () => {
  const d = driver();
  const { SectionAccordion } = d.load("src/next/components/course-detail/SectionAccordion.tsx", {});
  const props = {
    section: { id: 1, title: "Folder", lessons: [lesson(1, "/one"), lesson(2, "/two")] },
    activeLessonId: 1, onSelectLesson() {}, onToggleComplete() {}, onToggleFavorite() {},
  };
  d.mount(() => SectionAccordion(props));
  const header = elements(d.output, "button")[0];
  header.props.onClick();
  await d.flush();
  assert.equal(elements(d.output, "button")[0].props["aria-expanded"], false);
  props.activeLessonId = 2;
  d.render();
  await d.flush();
  assert.equal(elements(d.output, "button")[0].props["aria-expanded"], true);
  elements(d.output, "button")[0].props.onClick();
  await d.flush();
  props.navigationKey = "revisit-same-lesson";
  d.render();
  await d.flush();
  assert.equal(elements(d.output, "button")[0].props["aria-expanded"], true);
});

async function settingsHarness(store) {
  const d = driver(), errors = [];
  const { useSettingsProvider } = d.load("src/next/hooks/useSettings.ts", {
    "@/next/lib/store": store,
    "@/next/lib/posthog": { reportError() {} },
    sonner: { toast: { error: (...args) => errors.push(args) } },
  });
  d.mount(useSettingsProvider);
  await d.flush();
  return { d, errors };
}

test("settings read failure releases loaded gate and uses defaults", async () => {
  const { d, errors } = await settingsHarness({
    getAllSettings: async () => { throw new Error("db unavailable"); }, setSetting: async () => {},
  });
  assert.equal(d.output.loaded, true);
  assert.equal(d.output.settings.resume_position, true);
  assert.equal(d.output.settings.seek_veil, true);
  assert.equal(errors.length, 1);
});

test("seek veil defaults on but respects an explicit off preference", async () => {
  const defaults = await settingsHarness({
    getAllSettings: async () => ({}), setSetting: async () => {},
  });
  assert.equal(defaults.d.output.settings.seek_veil, true);
  const disabled = await settingsHarness({
    getAllSettings: async () => ({ seek_veil: "false" }), setSetting: async () => {},
  });
  assert.equal(disabled.d.output.settings.seek_veil, false);
});

test("failed latest setting write rolls back to last confirmed value", async () => {
  const { d, errors } = await settingsHarness({
    getAllSettings: async () => ({ show_stats: "false" }),
    setSetting: async () => { throw new Error("disk full"); },
  });
  d.output.update("show_stats", "true");
  await d.flush();
  assert.equal(d.output.settings.show_stats, false);
  assert.equal(errors.length, 1);
});

test("ordered settings writes do not revert a newer edit after an older failure", async () => {
  const pending = deferred(), calls = [];
  const { d } = await settingsHarness({
    getAllSettings: async () => ({}),
    setSetting: async (_, value) => {
      calls.push(value);
      if (value === "50") await pending.promise;
    },
  });
  d.output.update("default_volume", "50");
  d.output.update("default_volume", "0");
  await d.flush();
  assert.equal(d.output.settings.default_volume, 0);
  assert.deepEqual(calls, ["50"]);
  pending.reject(new Error("first write failed"));
  await d.flush();
  assert.equal(d.output.settings.default_volume, 0);
  assert.deepEqual(calls, ["50", "0"]);
});

test("late settings load cannot overwrite an edit made while the read was pending", async () => {
  const pending = deferred();
  const { d } = await settingsHarness({
    getAllSettings: () => pending.promise, setSetting: async () => {},
  });
  d.output.update("show_stats", "false");
  await d.flush();
  pending.resolve({ show_stats: "true" });
  await d.flush();
  assert.equal(d.output.loaded, true);
  assert.equal(d.output.settings.show_stats, false);
});

test("Ctrl+Q quits, but AltGr+Q and plain Q do not", () => {
  const { isQuitShortcut } = driver().load("src/lib/shortcuts.ts", {});
  const key = (overrides = {}) => ({
    key: "q", ctrlKey: true, metaKey: false, altKey: false, ...overrides,
  });
  assert.equal(isQuitShortcut(key()), true);
  assert.equal(isQuitShortcut(key({ key: "Q" })), true);
  assert.equal(isQuitShortcut(key({ ctrlKey: false, metaKey: true })), true);
  assert.equal(isQuitShortcut(key({ altKey: true })), false);
  assert.equal(isQuitShortcut(key({ ctrlKey: false })), false);
  assert.equal(isQuitShortcut(key({ key: "w" })), false);
});


test("paused frame refresh nudges one frame without leaving the video bounds", () => {
  const { pausedFrameRefreshTarget } = driver().load("src/lib/video-frame.ts", {});
  const forward = pausedFrameRefreshTarget(10, 100);
  assert.ok(forward !== null && forward > 10 && forward < 10.1);
  const atEnd = pausedFrameRefreshTarget(100, 100);
  assert.ok(atEnd !== null && atEnd < 100 && atEnd > 99.9);
  const atStart = pausedFrameRefreshTarget(0, 100);
  assert.ok(atStart !== null && atStart > 0 && atStart < 0.1);
  assert.equal(pausedFrameRefreshTarget(10, Infinity), null);
  assert.equal(pausedFrameRefreshTarget(NaN, 100), null);
});
