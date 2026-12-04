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
    lazy: (load) => load,
    Suspense: "Suspense",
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
    useMemo(fn, deps) {
      const n = cursor++;
      if (!slots[n] || !same(slots[n].deps, deps)) slots[n] = { value: fn(), deps };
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
  function load(file, mocks, extra = "", globals = {}) {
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
      ...globals,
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
    unmount() { slots.forEach((slot) => slot?.cleanup?.()); },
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

async function searchHarness() {
  const d = driver(), requests = [], destinations = [], timers = new Map(), listeners = new Map();
  const searchHelpers = d.load("src/next/lib/search.ts", {
    "@/next/lib/notes": { noteText: (text) => text, firstTimestamp: () => null },
  });
  let nextTimer = 0;
  class Input {
    focus() {}
    blur() {}
  }
  const input = new Input();
  const { SidebarSearch } = d.load("src/next/components/app-shell/SidebarSearch.tsx", {
    "react-router-dom": {
      useLocation: () => ({ pathname: "/", search: "" }),
      useNavigate: () => (target) => destinations.push(target),
    },
    "@/next/hooks/useSettings": { useSettings: () => ({ settings: { type_to_search: true } }) },
    "@/next/lib/color": { courseColor: () => "#5283E0" },
    "@/next/lib/search": searchHelpers,
    "@/next/lib/format": { formatTimestamp: String },
    "@/next/lib/store": {
      searchContent: (query) => {
        const request = { query, ...deferred() };
        requests.push(request);
        return request.promise;
      },
    },
  }, "", {
    HTMLInputElement: Input,
    HTMLTextAreaElement: class {},
    document: {
      addEventListener: (name, fn) => listeners.set(name, fn),
      removeEventListener: (name) => listeners.delete(name),
    },
    setTimeout: (fn) => { timers.set(++nextTimer, fn); return nextTimer; },
    clearTimeout: (id) => timers.delete(id),
  });
  d.mount(() => SidebarSearch({ collapsed: false }));
  elements(d.output, "input")[0].props.ref.current = input;
  const buttons = () => elements(d.output, "button");
  const rows = () => buttons().filter((b) => b.props.onFocus);
  const modal = () => elements(d.output, "div").find((el) => el.props.onKeyDown);
  const event = (key, target = input) => ({
    key, target, nativeEvent: { isComposing: false }, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; },
    stopPropagation() { this.stopped = true; },
  });
  return {
    d, requests, destinations, rows, modal, event, input, listeners,
    async open() { buttons()[0].props.onClick(); await d.flush(); },
    async change(value) {
      elements(d.output, "input")[0].props.onChange({ target: { value } });
      await d.flush();
    },
    async clear() {
      buttons().find((b) => b.props["aria-label"] === "Clear search").props.onClick();
      await d.flush();
    },
    async close() { modal().props.onKeyDown(event("Escape")); await d.flush(); },
    async type(key) { listeners.get("keydown")(event(key, {})); await d.flush(); },
    async timers() {
      const pending = [...timers.values()];
      timers.clear();
      pending.forEach((fn) => fn());
      await d.flush();
    },
    status() { return elements(d.output, "p").find((p) => p.props.role === "status")?.props.children; },
  };
}

const searchResult = (id) => ({ kind: "course", courseId: id, courseTitle: `Course ${id}` });

test("type-to-search queries the opening character and distinguishes loading from empty", async () => {
  const h = await searchHarness();
  await h.type("a");
  assert.equal(h.status(), "Searching…");
  await h.timers();
  assert.deepEqual(h.requests.map((r) => r.query), ["a"]);
  h.requests[0].resolve([searchResult(1)]);
  await h.d.flush();
  assert.equal(h.rows().length, 1);
});

test("search ignores old responses during debounce and after newer results", async () => {
  const h = await searchHarness();
  await h.open();
  await h.change("a");
  await h.timers();
  await h.change("ab");
  h.requests[0].resolve([searchResult(1)]);
  await h.d.flush();
  assert.equal(h.rows().length, 0);
  assert.equal(h.status(), "Searching…");
  await h.timers();
  await h.change("abc");
  await h.timers();
  h.requests[2].resolve([searchResult(3)]);
  await h.d.flush();
  h.requests[1].resolve([searchResult(2)]);
  await h.d.flush();
  h.rows()[0].props.onClick();
  assert.deepEqual(h.destinations, ["/course/3"]);
});

for (const action of ["clear", "close"]) {
  test(`${action} cancels pending search and ignores in-flight results`, async () => {
    const h = await searchHarness();
    await h.open();
    await h.change("pending");
    await h[action]();
    await h.timers();
    assert.equal(h.requests.length, 0);
    await h.open();
    await h.change("in flight");
    await h.timers();
    await h[action]();
    h.requests[0].resolve([searchResult(1)]);
    await h.d.flush();
    await h.open();
    assert.equal(h.rows().length, 0);
    assert.equal(elements(h.d.output, "input")[0].props.value, "");
  });
}

test("search handles current failures and ignores stale failures", async () => {
  const h = await searchHarness();
  await h.open();
  await h.change("old");
  await h.timers();
  await h.change("new");
  await h.timers();
  h.requests[0].reject(new Error("old failure"));
  await h.d.flush();
  assert.equal(h.status(), "Searching…");
  h.requests[1].reject(new Error("current failure"));
  await h.d.flush();
  assert.equal(h.status(), "Search failed. Try typing again.");
  await h.change("retry");
  await h.timers();
  h.requests[2].resolve([searchResult(3)]);
  await h.d.flush();
  assert.equal(h.rows().length, 1);
});

test("focused search buttons use native activation, while input Enter opens the selection", async () => {
  const h = await searchHarness();
  await h.open();
  await h.change("course");
  await h.timers();
  h.requests[0].resolve([searchResult(1), searchResult(2)]);
  await h.d.flush();
  h.rows()[1].props.onFocus();
  await h.d.flush();
  assert.match(h.rows()[1].props.className, /font-medium/);
  const enter = h.event("Enter", {});
  h.modal().props.onKeyDown(enter);
  assert.equal(enter.prevented, false, "native click must remain available on the focused button");
  assert.equal(enter.stopped, true);
  assert.equal(h.destinations.length, 0);
  h.rows()[1].props.onClick();
  assert.deepEqual(h.destinations, ["/course/2"]);

  await h.open();
  await h.change("course");
  await h.timers();
  h.requests[1].resolve([searchResult(1)]);
  await h.d.flush();
  const inputEnter = h.event("Enter");
  h.modal().props.onKeyDown(inputEnter);
  assert.equal(inputEnter.prevented, true);
  assert.deepEqual(h.destinations, ["/course/2", "/course/1"]);
});

test("search arrows move focus with selection and Space stays inside the modal", async () => {
  const h = await searchHarness();
  await h.open();
  await h.change("course");
  await h.timers();
  h.requests[0].resolve([searchResult(1), searchResult(2)]);
  await h.d.flush();
  let focused = false;
  h.rows()[1].props.ref({ focus() { focused = true; }, scrollIntoView() {} });
  h.modal().props.onKeyDown(h.event("ArrowDown"));
  await h.d.flush();
  assert.equal(focused, true);
  const space = h.event(" ", {});
  h.modal().props.onKeyDown(space);
  assert.equal(space.stopped, true);
  assert.equal(space.prevented, false);
});

test("Ctrl+Space closes open search while the query field has focus", async () => {
  const h = await searchHarness();
  await h.open();
  await h.change("cardio");
  const toggle = Object.assign(h.event(" "), { ctrlKey: true });
  h.modal().props.onKeyDown(toggle);
  assert.equal(toggle.stopped, false);
  h.listeners.get("keydown")(toggle);
  await h.d.flush();
  assert.equal(toggle.prevented, true);
  assert.equal(elements(h.d.output, "div")
    .find((el) => el.props.role === "dialog").props["aria-hidden"], true);
});

test("unmount cancels scheduled search work", async () => {
  const h = await searchHarness();
  await h.open();
  await h.change("course");
  h.d.unmount();
  await h.timers();
  assert.equal(h.requests.length, 0);
});

test("Backspace closes only an empty search input and preserves normal deletion", async () => {
  const h = await searchHarness();
  await h.open();
  await h.change("a");
  const deleting = h.event("Backspace");
  h.modal().props.onKeyDown(deleting);
  assert.equal(deleting.prevented, false);
  await h.change("");
  const composing = h.event("Backspace");
  composing.nativeEvent.isComposing = true;
  h.modal().props.onKeyDown(composing);
  assert.equal(composing.prevented, false);
  const empty = h.event("Backspace");
  h.modal().props.onKeyDown(empty);
  await h.d.flush();
  assert.equal(empty.prevented, true);
  assert.equal(empty.stopped, true);
  assert.equal(elements(h.d.output, "div").find((el) => el.props.role === "dialog").props["aria-hidden"], true);
});

for (const timestamp of [0, 754, null]) {
  test(`global note result opens its note and lesson with timestamp ${timestamp}`, async () => {
    const h = await searchHarness();
    await h.open();
    await h.change("embolism");
    await h.timers();
    h.requests[0].resolve([{
      kind: "note", courseId: 4, courseTitle: "Medicine", lessonId: 12,
      lessonTitle: "DVT", noteId: 9, excerpt: "Consider embolism", timestamp,
    }]);
    await h.d.flush();
    assert.equal(h.rows().length, 1);
    h.modal().props.onKeyDown(h.event("Enter"));
    const url = new URL(h.destinations[0], "https://test.invalid");
    assert.equal(url.pathname, "/course/4");
    assert.equal(url.searchParams.get("lesson"), "12");
    assert.equal(url.searchParams.get("note"), "9");
    assert.equal(url.searchParams.get("from"), "/");
    assert.equal(url.searchParams.get("t"), timestamp == null ? null : String(timestamp));
  });
}

test("note excerpts contain deep literal matches and respect result limits", () => {
  const d = driver();
  const { noteSearchResults } = d.load("src/next/lib/search.ts", {
    "@/next/lib/notes": { noteText: (text) => text, firstTimestamp: () => null },
  });
  const note = {
    id: 8, courseId: 4, lessonId: 12, courseTitle: "Medicine", lessonTitle: "DVT",
    content: `${"Earlier context. ".repeat(30)}A+B [test] ${"Later context. ".repeat(30)}`,
  };
  const matches = noteSearchResults([note], " a+b [TEST] ");
  assert.equal(matches.length, 1);
  assert.ok(matches[0].excerpt.includes("A+B [test]"));
  assert.ok(matches[0].excerpt.startsWith("…") && matches[0].excerpt.endsWith("…"));
  assert.ok(matches[0].excerpt.length <= 162);
  assert.equal(matches[0].noteId, 8);
  assert.equal(noteSearchResults([note], "absent").length, 0);
  assert.equal(noteSearchResults([note], "  ").length, 0);
  assert.equal(noteSearchResults(Array.from({ length: 15 }, (_, id) => ({ ...note, id })), "test").length, 10);
});

test("global search combines title and note results and refreshes note content on the next query", async () => {
  const d = driver(), calls = [];
  const helper = d.load("src/next/lib/search.ts", {
    "@/next/lib/notes": { noteText: (text) => text, firstTimestamp: () => null },
  });
  let content = "embolism";
  const store = d.load("src/next/lib/store.ts", {
    "@/next/lib/search": helper,
    "@tauri-apps/api/core": {
      invoke: async (command, args) => {
        calls.push([command, args]);
        return command === "search_content" ? [{ ...searchResult(1), courseTitle: "Embolism" }] : [{
          id: 2, courseId: 1, lessonId: 3, content, courseTitle: "Medicine", lessonTitle: "DVT",
        }];
      },
    },
  });
  const first = await store.searchContent(" embolism ");
  assert.deepEqual(Array.from(first, (r) => r.kind), ["course", "note"]);
  assert.equal(calls[0][1].query, "embolism");
  content = "edited away";
  assert.equal((await store.searchContent("embolism")).length, 1);
});

test("word matching requires every word, in any order and with literal punctuation", () => {
  const d = driver();
  const { noteSearchResults, titleRelevance } = d.load("src/next/lib/search.ts", {
    "@/next/lib/notes": { noteText: (text) => text, firstTimestamp: () => null },
  });
  const notes = [
    { id: 1, content: "Treatment options for pulmonary embolism." },
    { id: 2, content: "Embolism without the other word." },
  ];
  assert.deepEqual(Array.from(noteSearchResults(notes, "embolism treatment"), (r) => r.noteId), [1]);
  assert.equal(noteSearchResults(notes, "  TREATMENT   embolism ").length, 1);
  assert.equal(noteSearchResults(notes, "treatment absent").length, 0);
  assert.equal(titleRelevance("Treatment of pulmonary embolism", "embolism treatment"), 1);
  assert.equal(titleRelevance("A+B [test] notes", "a+b [test]"), 3);
  assert.equal(titleRelevance("unrelated", "%"), 0);
});

test("relevance ranks exact lesson titles ahead of course prefixes, phrases, word matches and notes", () => {
  const d = driver();
  const { rankSearchResults } = d.load("src/next/lib/search.ts", {
    "@/next/lib/notes": {},
  });
  const results = [
    { ...searchResult(1), courseTitle: "Treatment for embolism" },
    { kind: "note", noteId: 5 },
    { ...searchResult(2), courseTitle: "Guide to embolism treatment" },
    { ...searchResult(3), courseTitle: "Embolism treatment options" },
    { ...searchResult(4), kind: "lesson", lessonTitle: "Embolism treatment", lessonId: 40 },
    { ...searchResult(6), courseTitle: "Unrelated title" },
  ];
  assert.deepEqual(Array.from(rankSearchResults(results, "embolism treatment"), (r) => r.courseId ?? r.noteId), [4, 3, 2, 1, 5]);
});

test("ranking happens before limits and preserves recency on equal relevance", () => {
  const d = driver();
  const { rankSearchResults } = d.load("src/next/lib/search.ts", { "@/next/lib/notes": {} });
  const candidates = Array.from({ length: 12 }, (_, i) => ({
    ...searchResult(i), courseTitle: `Embolism treatment ${i}`,
  }));
  candidates.push({ ...searchResult(99), courseTitle: "Embolism treatment" });
  assert.deepEqual(Array.from(rankSearchResults(candidates, "embolism treatment"), (r) => r.courseId), [99, 0, 1, 2, 3]);
});

test("search groups types while preserving relevance within groups and matching Enter selection", async () => {
  const h = await searchHarness();
  await h.open();
  await h.change("embolism");
  await h.timers();
  h.requests[0].resolve([
    { ...searchResult(9), kind: "lesson", lessonId: 19, lessonTitle: "Embolism" },
    { ...searchResult(1), courseTitle: "Embolism treatment" },
    { ...searchResult(2), courseTitle: "Guide to embolism" },
  ]);
  await h.d.flush();
  assert.equal(h.rows()[0].props.children[1].props.children[0].props.children, "Embolism treatment");
  assert.equal(h.rows()[1].props.children[1].props.children[0].props.children, "Guide to embolism");
  assert.equal(h.rows()[2].props.children[1].props.children[0].props.children, "Embolism");
  h.modal().props.onKeyDown(h.event("Enter"));
  assert.equal(h.destinations[0], "/course/1");
});

test("search results render plain text without word highlighting or HTML injection", async () => {
  const h = await searchHarness();
  await h.open();
  await h.change("embolism");
  await h.timers();
  const text = "Embolism <b>treatment</b>";
  h.requests[0].resolve([
    { ...searchResult(1), courseTitle: text },
    { kind: "note", noteId: 9, courseId: 1, lessonId: 2, excerpt: text, timestamp: null },
  ]);
  await h.d.flush();
  assert.equal(elements(h.d.output, "mark").length, 0);
  for (const row of h.rows()) {
    assert.equal(row.props.children[1].props.children[0].props.children, text);
  }
});

function deletionHarness() {
  const d = driver(), calls = [], toasts = [], errors = [];
  const course = {
    id: 7, title: "Medicine", author: "Dr. X", accentColor: "#5283E0", category: "other",
    folderPath: "/courses/med", description: null, thumbnailPath: null, bookmarked: true,
    completedLessons: 1, totalLessons: 2, status: "in-progress", lastWatched: null,
  };
  const detail = {
    courseId: 7, totalDuration: 200,
    resources: [
      { id: 1, lessonId: null, title: "Syllabus", type: "pdf", path: "/syllabus.pdf" },
      { id: 2, lessonId: 10, title: "Slides", type: "unknown-type", path: "/slides" },
    ],
    sections: [{
      id: 1, title: "Section", lessons: [
        { id: 10, title: "L1", duration: 100, completed: true, isLastWatched: false,
          videoPath: "/a.mp4", lastPosition: 42, favorited: true },
        { id: 11, title: "L2", duration: 100, completed: false, isLastWatched: true,
          videoPath: "/b.mp4", lastPosition: 0, favorited: false },
      ],
    }],
  };
  const freshDetail = {
    ...detail, courseId: 77, sections: [{
      ...detail.sections[0], lessons: detail.sections[0].lessons.map((l, i) => ({ ...l, id: 20 + i })),
    }],
  };
  const notes = [
    { id: 1, courseId: 7, lessonId: 10, lessonTitle: "L1", content: "keep", videoPath: "/a.mp4" },
    { id: 2, courseId: 9, lessonId: 99, lessonTitle: "shared", content: "leave", videoPath: "/a.mp4" },
    { id: 3, courseId: 7, lessonId: 999, lessonTitle: "orphan", content: "by path", videoPath: "/b.mp4" },
  ];
  const store = {
    getCourse: async () => course,
    getCourseDetail: async (id) => id === 7 ? detail : freshDetail,
    getCourseNotes: async () => notes,
    getLessonSubtitles: async (id) => [{ path: `${id}.vtt`, language: "en" }],
    importCourse: async (parsed, config) => { calls.push(["import", parsed, config]); return 77; },
    deleteCourse: async (id) => { calls.push(["delete", id]); },
    toggleLessonCompleted: async (id) => { calls.push(["complete", id]); },
    saveLessonPosition: async (id, time) => { calls.push(["position", id, time]); },
    toggleFavorite: async (id) => { calls.push(["favorite", id]); },
    toggleBookmark: async (id) => { calls.push(["bookmark", id]); },
    setLastWatched: async (id, lessonId) => { calls.push(["watched", id, lessonId]); },
    addNote: async (id, lessonId, title, content) => { calls.push(["note", id, lessonId, title, content]); },
  };
  const { captureCourseSnapshot, restoreDeletedCourse, removeCourseWithUndo } =
    d.load("src/next/lib/courseDelete.ts", {
      "@/next/lib/store": store,
      "@/next/lib/posthog": { reportError: (...args) => errors.push(args) },
      sonner: {
        toast: Object.assign((...args) => toasts.push(["toast", ...args]), {
          error: (...args) => toasts.push(["error", ...args]),
          success: (...args) => toasts.push(["success", ...args]),
        }),
      },
    });
  return { d, calls, toasts, errors, course, detail, notes, captureCourseSnapshot,
    restoreDeletedCourse, removeCourseWithUndo };
}

test("course undo snapshot keeps owned notes only and captures every lesson's subtitles", async () => {
  const h = deletionHarness();
  const snapshot = await h.captureCourseSnapshot(7);
  assert.deepEqual(snapshot.notes.map((n) => n.id), [1, 3]);
  assert.equal(JSON.stringify(snapshot.subtitles), JSON.stringify({
    10: [{ path: "10.vtt", language: "en" }],
    11: [{ path: "11.vtt", language: "en" }],
  }));
});

test("restoring a removed course rebuilds structure and restores progress, notes and bookmark", async () => {
  const h = deletionHarness();
  const snapshot = await h.captureCourseSnapshot(7);
  assert.equal(await h.restoreDeletedCourse(snapshot), 77);
  const [, parsed, config] = h.calls.find(([kind]) => kind === "import");
  assert.equal(parsed.title, "Medicine");
  assert.equal(parsed.folderPath, "/courses/med");
  assert.equal(parsed.sections[0].lessons[0].subtitles[0].path, "10.vtt");
  assert.equal(parsed.resources[0].title, "Syllabus");
  assert.equal(parsed.sections[0].lessons[0].resources[0].type, "other");
  assert.equal(JSON.stringify(config), JSON.stringify({
    title: "Medicine", author: "Dr. X", accentColor: "#5283E0", category: "other",
  }));
  assert.deepEqual(h.calls.filter(([kind]) => kind === "complete"), [["complete", 20]]);
  assert.deepEqual(h.calls.filter(([kind]) => kind === "position"), [["position", 20, 42]]);
  assert.deepEqual(h.calls.filter(([kind]) => kind === "favorite"), [["favorite", 20]]);
  assert.deepEqual(h.calls.filter(([kind]) => kind === "bookmark"), [["bookmark", 77]]);
  assert.deepEqual(h.calls.filter(([kind]) => kind === "watched"), [["watched", 77, 21]]);
  assert.deepEqual(h.calls.filter(([kind]) => kind === "note").map((call) => call.slice(2)), [
    [20, "L1", "keep"], [21, "orphan", "by path"],
  ]);
});

test("removing a course offers Undo and restores it without a second deletion", async () => {
  const h = deletionHarness(), destinations = [];
  assert.equal(await h.removeCourseWithUndo(h.course, "/", (path) => destinations.push(path)), true);
  assert.deepEqual(h.calls.filter(([kind]) => kind === "delete"), [["delete", 7]]);
  assert.deepEqual(destinations, ["/"]);
  const removed = h.toasts.find(([kind]) => kind === "toast");
  assert.equal(removed[2].duration, 10000);
  assert.equal(removed[2].action.label, "Undo");
  await removed[2].action.onClick();
  assert.equal(h.calls.filter(([kind]) => kind === "delete").length, 1);
  assert.deepEqual(destinations, ["/", "/course/77"]);
  assert.equal(h.toasts.at(-1)[0], "success");
});

test("a failed snapshot blocks course deletion entirely", async () => {
  const failing = driver();
  const { removeCourseWithUndo } = failing.load("src/next/lib/courseDelete.ts", {
    "@/next/lib/store": {
      getCourse: async () => { throw new Error("read failed"); },
      getCourseDetail: async () => { throw new Error("read failed"); },
      getCourseNotes: async () => { throw new Error("read failed"); },
      deleteCourse: async () => { throw new Error("must not delete"); },
    },
    "@/next/lib/posthog": { reportError() {} },
    sonner: { toast: { error() {} } },
  });
  let deleted = false;
  const course = { id: 7 };
  assert.equal(await removeCourseWithUndo(course, "/", () => { deleted = true; }), false);
  assert.equal(deleted, false, "navigation only happens after a successful removal");
});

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

async function courseHarness(overrides = {}, propOverrides = {}) {
  const d = driver(), saves = [], watched = [], errors = [];
  const first = lesson(1, "/shared.mp4"), second = lesson(2, "/second.mp4");
  const course = { id: 1, title: "Course", author: "", category: "other", accentColor: "#5283E0",
    folderPath: "/course", totalLessons: 2, completedLessons: 0 };
  const props = { course, courseData: { courseId: 1, resources: [], sections: [
    { id: 1, title: "Section", lessons: [first, second] },
  ] }, initialLessonId: 1, navKey: "first", backTo: "/", isVisible: true,
    onDataChange: async () => {}, onEdit() {}, onToggleBookmark: async () => {}, ...propOverrides };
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
    "@/next/lib/courseDelete": { removeCourseWithUndo: async () => {} },
    sonner: { toast: { error: (...args) => errors.push(args) } },
  }, "\nexport { CourseDetailInner };");
  d.mount(() => CourseDetailInner(props));
  await d.flush();
  const player = () => elements(d.output, "VideoPlayer")[0].props;
  return { d, saves, watched, errors, props, first, second, player };
}

test("the video label follows a course rename without changing the imported section", async () => {
  const h = await courseHarness();
  h.props.course = { ...h.props.course, title: "Renamed course" };
  h.d.render();
  const label = elements(h.d.output, "p").find((node) =>
    node.props.children?.[0] === "Renamed course");
  assert.ok(label);
  assert.doesNotMatch(JSON.stringify(label.props.children), /Section/);
  assert.equal(h.props.courseData.sections[0].title, "Section");
});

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

test("note search navigation waits for notes, resolves rescanned lessons, and seeks only once", async () => {
  const pending = deferred(), seeks = [];
  const h = await courseHarness({ getCourseNotes: () => pending.promise }, {
    initialLessonId: 999, initialNoteId: 40, initialSeek: 0,
  });
  h.player().ref.current = { seekTo: (seconds) => seeks.push(seconds) };
  assert.deepEqual(seeks, []);
  pending.resolve([{ id: 40, lessonId: 999, videoPath: "/second.mp4", content: "note" }]);
  await h.d.flush();
  assert.equal(h.player().lesson.id, 2);
  assert.deepEqual(seeks, [0]);
  const panel = () => elements(h.d.output, "NotesPanel")[0].props;
  assert.equal(panel().highlightedNoteId, 40);
  assert.equal(panel().revealNote, false, "timestamp result keeps the video in view");
  h.d.render();
  await h.d.flush();
  assert.deepEqual(seeks, [0]);
  h.props.navKey = "same-note-again";
  h.d.render();
  await h.d.flush();
  assert.deepEqual(seeks, [0, 0]);
});

test("untimed note result switches from Resources and reveals the matching note", async () => {
  const h = await courseHarness({
    getCourseNotes: async () => [{ id: 40, lessonId: 2, videoPath: "/second.mp4", content: "note" }],
  });
  h.props.courseData.resources = [{ id: 1, lessonId: 1 }];
  h.d.render();
  elements(h.d.output, "SegmentedControl").find((el) => el.props["aria-label"] === "Lesson panels").props.onChange("resources");
  await h.d.flush();
  assert.equal(elements(h.d.output, "NotesPanel").length, 0);
  h.props.initialNoteId = 40;
  h.props.initialLessonId = 2;
  h.props.navKey = "note-search";
  h.d.render();
  await h.d.flush();
  assert.equal(h.player().lesson.id, 2);
  const panel = elements(h.d.output, "NotesPanel")[0].props;
  assert.equal(panel.highlightedNoteId, 40);
  assert.equal(panel.revealNote, true);
});

test("note with a removed video reports the missing lesson without seeking elsewhere", async () => {
  const pending = deferred(), seeks = [];
  const h = await courseHarness({ getCourseNotes: () => pending.promise }, {
    initialNoteId: 40, initialSeek: 30,
  });
  h.player().ref.current = { seekTo: (seconds) => seeks.push(seconds) };
  pending.resolve([{ id: 40, lessonId: 99, videoPath: "/removed.mp4", content: "note" }]);
  await h.d.flush();
  assert.deepEqual(seeks, []);
  assert.equal(h.errors.length, 1);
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
  assert.deepEqual(events.filter(([e]) => e === "watched"), []);
  assert.ok(events.filter(([e]) => e === "save").every(([, id, time]) => id === 1 && time === 23));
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

test("selecting a lesson does not mark it recent until playback starts", async () => {
  const h = await courseHarness();
  await h.player().onNext();
  await h.d.flush();
  assert.equal(h.player().lesson.id, 2);
  assert.equal(h.player().autoPlay, false, "Next button and N shortcut open the lesson paused");
  assert.deepEqual(h.watched, []);
  h.player().onPlayStateChange(true);
  await h.d.flush();
  assert.deepEqual(h.watched, [2]);
});

test("end-of-video auto-advance still requests playback", async () => {
  const h = await courseHarness();
  await h.player().onAutoNext();
  await h.d.flush();
  assert.equal(h.player().lesson.id, 2);
  assert.equal(h.player().autoPlay, true);
});

test("playback marks last-watched without waiting for lesson switches", async () => {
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
  assert.deepEqual(calls, [1]);
});

test("a pending switch cannot start playback after leaving the course", async () => {
  const pending = deferred();
  const h = await courseHarness({ saveLessonPosition: async () => { await pending.promise; } });
  assert.equal(h.player().shortcutsEnabled, true);
  h.player().onTimeUpdate(23);
  const next = h.player().onNext();
  await h.d.flush();
  h.props.isVisible = false;
  h.d.render();
  assert.equal(h.player().shortcutsEnabled, false);
  pending.resolve();
  await next;
  await h.d.flush();
  assert.equal(h.player().lesson.id, 1);
  assert.equal(h.player().autoPlay, false);
});

test("a pending switch cannot override a newer lesson deep link", async () => {
  const pending = deferred();
  const h = await courseHarness({ saveLessonPosition: async () => { await pending.promise; } });
  h.player().onTimeUpdate(23);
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
  assert.equal(h.player().autoPlay, false, "Previous button and P shortcut open the lesson paused");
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

test("nested curriculum tree derives folders from parser section paths and rolls up progress", () => {
  const d = driver();
  const { buildCurriculumTree } = d.load("src/next/lib/curriculumTree.ts", {});
  const sections = [
    { id: 1, title: "01 Cardiology", lessons: [lesson(1, "/a.mp4")] },
    { id: 2, title: "01 Cardiology — 1.1 Diagnosis", lessons: [lesson(2, "/b.mp4")] },
    { id: 3, title: "01 Cardiology — 1.2 Treatment", lessons: [lesson(3, "/c.mp4")] },
  ];
  const tree = buildCurriculumTree(sections);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].title, "01 Cardiology");
  assert.equal(tree[0].lessons.length, 3);
  assert.equal(JSON.stringify(tree[0].children.map((node) => node.title)),
    JSON.stringify(["1.1 Diagnosis", "1.2 Treatment"]));
  assert.equal(tree[0].section.id, 1, "direct videos live on the parent, not a synthetic Lessons folder");
  assert.equal(tree[0].children[1].depth, 1);
  const ids = new Set(tree.flatMap((node) => [node.id, ...node.children.map((child) => child.id)]));
  assert.equal(ids.size, 3, "folder IDs are stable and unique");
});

test("curriculum tree opens only the active path and supports expand/collapse all", async () => {
  const d = driver();
  const treeHelpers = d.load("src/next/lib/curriculumTree.ts", {});
  const { CurriculumTree } = d.load("src/next/components/course-detail/CurriculumTree.tsx", {
    "@/next/lib/curriculumTree": treeHelpers,
  });
  const sections = [
    { id: 1, title: "01 Cardiology", lessons: [lesson(1, "/a.mp4")] },
    { id: 2, title: "01 Cardiology — 1.1 Diagnosis", lessons: [lesson(2, "/b.mp4")] },
    { id: 3, title: "01 Cardiology — 1.2 Treatment", lessons: [lesson(3, "/c.mp4")] },
  ];
  const props = {
    sections, activeLessonId: 3, navigationKey: "first",
    onSelectLesson() {}, onToggleComplete() {}, onToggleFavorite() {},
  };
  d.mount(() => CurriculumTree(props));
  const branch = (label) => elements(d.output, "button").find((node) => node.props["aria-label"] === label);
  assert.equal(branch("Collapse 01 Cardiology").props["aria-expanded"], true);
  const leaves = () => elements(d.output, "SectionAccordion");
  assert.equal(leaves().length, 3, "leaves of an open folder are mounted");
  assert.equal(leaves()[1].props.displayTitle, "1.1 Diagnosis");
  assert.equal(leaves()[2].props.displayTitle, "1.2 Treatment");
  assert.equal(leaves()[2].props.depth, 1);

  branch("Collapse 01 Cardiology").props.onClick();
  await d.flush();
  assert.equal(branch("Expand 01 Cardiology").props["aria-expanded"], false);
  assert.equal(leaves().length, 3, "previously opened content remains mounted for folding transitions");
  const action = (label) => elements(d.output, "button").find((node) => node.props.children === label);
  action("Expand all").props.onClick();
  await d.flush();
  assert.equal(branch("Collapse 01 Cardiology").props["aria-expanded"], true);
  assert.ok(leaves().every((leaf) => leaf.props.expanded), "Expand all includes leaf lesson lists");
  action("Collapse all").props.onClick();
  await d.flush();
  assert.equal(branch("Expand 01 Cardiology").props["aria-expanded"], false);
  assert.ok(leaves().every((leaf) => !leaf.props.expanded));

  props.activeLessonId = 2;
  props.navigationKey = "second";
  d.render();
  await d.flush();
  assert.equal(branch("Collapse 01 Cardiology").props["aria-expanded"], true);
  assert.equal(leaves()[1].props.displayTitle, "1.1 Diagnosis");
  assert.equal(leaves()[1].props.expanded, true);
  // Opening an unrelated leaf survives selecting another lesson.
  leaves()[2].props.onExpandedChange(true);
  await d.flush();
  props.activeLessonId = 1;
  d.render();
  await d.flush();
  assert.equal(leaves()[1].props.expanded, true);
  assert.equal(leaves()[2].props.expanded, true);
  assert.equal(leaves()[0].props.hideHeader, true);
});

test("local folder paths preserve literal em dashes and support mixed videos at every depth", () => {
  const d = driver();
  const { buildCurriculumTree } = d.load("src/next/lib/curriculumTree.ts", {});
  const tree = buildCurriculumTree([
    { id: 1, title: "Ambiguous — Name", lessons: [lesson(1, "/course/A — B/intro.mp4")] },
    { id: 2, title: "Ambiguous — Child", lessons: [lesson(2, "/course/A — B/C/intro.mp4")] },
    { id: 3, title: "Ambiguous — Child — Deep", lessons: [lesson(3, "/course/A — B/C/D/lecture.mp4")] },
    { id: 4, title: "Root lessons", lessons: [lesson(4, "/course/root.mp4")] },
  ], "/course/");
  assert.equal(tree[0].title, "A — B");
  assert.equal(tree[0].children[0].title, "C");
  assert.equal(tree[0].children[0].section.id, 2);
  assert.equal(tree[0].children[0].children[0].title, "D");
  assert.equal(tree[0].children[0].children[0].depth, 2);
  assert.equal(tree[0].lessons.length, 3);
  assert.equal(tree[0].children[0].lessons.length, 2);
  assert.equal(tree[1].section.id, 4);
});

test("nested rows use absolute depth padding, without cumulative ancestor margins", async () => {
  const d = driver();
  const helper = d.load("src/next/lib/curriculumTree.ts", {});
  const { CurriculumTree } = d.load("src/next/components/course-detail/CurriculumTree.tsx", {
    "@/next/lib/curriculumTree": helper,
  });
  d.mount(() => CurriculumTree({
    sections: [{ id: 1, title: "A — B — C — D", lessons: [lesson(1, "/one")] }],
    activeLessonId: 1, onSelectLesson() {}, onToggleComplete() {}, onToggleFavorite() {},
  }));
  await d.flush();
  const branches = elements(d.output, "div").filter((node) => node.props["data-tree-branch"]);
  assert.equal(branches.length, 3);
  assert.ok(branches.every((node) => node.props.style?.marginLeft == null));
  const headers = elements(d.output, "button").filter((node) => node.props["aria-expanded"] != null);
  assert.deepEqual(headers.map((node) => node.props.style.paddingLeft), [12, 26, 40]);
  assert.equal(elements(d.output, "SectionAccordion")[0].props.depth, 3);
});

test("controlled leaf lists retain rows after Expand all and hide headers for direct parent videos", async () => {
  const d = driver();
  const { SectionAccordion } = d.load("src/next/components/course-detail/SectionAccordion.tsx", {});
  const props = {
    section: { id: 1, title: "Folder", lessons: [lesson(1, "/one")] },
    activeLessonId: 99, expanded: false, hideHeader: true, depth: 2,
    onSelectLesson() {}, onToggleComplete() {}, onToggleFavorite() {},
  };
  d.mount(() => SectionAccordion(props));
  assert.equal(elements(d.output, "button").length, 0);
  props.expanded = true;
  d.render();
  await d.flush();
  assert.equal(elements(d.output, "button").length, 3, "only lesson controls, no extra folder header");
  const row = elements(d.output, "div").find((node) => node.props.style?.paddingLeft != null);
  assert.equal(row.props.style.paddingLeft, 40);
  props.expanded = false;
  d.render();
  await d.flush();
  assert.equal(elements(d.output, "button").length, 3, "rows survive collapse");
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

test("curriculum scroll boundaries do not chain scrolling to the main page", async () => {
  const h = await courseHarness();
  const pane = elements(h.d.output, "div").find((node) => node.props.ref && node.props.onTransitionEnd);
  assert.ok(pane.props.className.split(/\s+/).includes("overscroll-y-contain"));
  assert.ok(pane.props.className.split(/\s+/).includes("min-h-0"));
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
  const { isQuitShortcut } = driver().load("src/next/lib/shortcuts.ts", {});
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



test("main window capability permits programmatic close for Ctrl+Q", () => {
  const caps = JSON.parse(readFileSync(resolve(root, "src-tauri/capabilities/default.json"), "utf8"));
  assert.ok(caps.permissions.includes("core:window:allow-close"));
});
