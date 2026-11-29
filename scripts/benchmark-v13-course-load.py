"""Synthetic WebKitGTK course-render benchmark; no real IPC, media, or user data.

Run after npm run build, in ckourse24 (Python GI + Gtk3 + WebKit2 4.1):
  python3 scripts/benchmark-v13-course-load.py [path/to/dist]

Logs click, DOM mount, and double-requestAnimationFrame paint opportunity.
The latter is not a compositor presentation timestamp. A nonexistent video
intentionally excludes decoder, real media I/O, and playback readiness.
"""
import functools, http.server, json, sys, threading
from pathlib import Path
import gi
gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gtk, WebKit2, GLib

root = str(Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "dist")
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=root)
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
script = r"""
const send = (event, extra = {}) => window.webkit.messageHandlers.perf.postMessage(JSON.stringify({event, time: performance.now(), ...extra}));
window.onerror = (message) => send("error", {message});
window.onunhandledrejection = (e) => send("rejection", {message: String(e.reason)});
localStorage.setItem("ckourse.design", "v13");
const sections = Array.from({length: 71}, (_, s) => ({
 id: s+1, title: "Section "+s,
 lessons: Array.from({length: s < 28 ? 6 : 5}, (_, l) => ({
 id: s*10+l+1, title: "Lesson "+s+" "+l, videoPath: "/nonexistent-perf-video.mp4",
 duration: 20, completed: false, isLastWatched: s===0 && l===0, lastPosition: 0, favorited: false
 }))
}));
const course = {id: 1, title: "Performance test course", author: "Test", accentColor: "#4287aa",
 category: "other", folderPath: "/nonexistent", status: "in-progress", totalLessons: 383,
 completedLessons: 0, lastWatched: "2026-11-29T00:00:00Z", bookmarked: false};
const stats = {totalCourses: 1, completedCourses: 0, totalLessons: 383, completedLessons: 0,
 currentStreak: 0, weekActivity: [false,false,false,false,false,false,false], userLevel: 1,
 lessonsToNextLevel: 5, totalWatchTimeMins: 0};
window.__TAURI_INTERNALS__ = {
 metadata: { currentWindow: {label:"main"}, currentWebview: {label:"main"} },
 convertFileSrc: () => "/nonexistent-perf-video.mp4",
 invoke: async (cmd,args) => {
   send("invoke", {cmd});
   if (cmd==="get_courses") return [course];
   if (cmd==="get_course") return course;
   if (cmd==="get_course_detail") return {courseId:1, totalDuration:7660, sections, resources:[]};
   if (cmd==="get_dashboard_stats") return stats;
   if (cmd==="get_all_settings") return [];
   if (cmd.startsWith("plugin:")) return null;
   return [];
 },
 transformCallback: () => 1,
 unregisterCallback: () => {}
};
let started=false, painted=false;
new MutationObserver(() => {
 if (!started) {
   const link = document.querySelector('a[href^="#/course/1"]');
   if (link) {
     started=true;
     setTimeout(() => { send("click"); link.click(); }, 1000);
   }
 }
 const video=document.querySelector("video");
 if (video && !painted) {
   painted=true; send("video-mounted", {nodes:document.querySelectorAll("*").length});
   requestAnimationFrame(() => requestAnimationFrame(() => {
     const main=video.parentElement.parentElement;
     send("paint-opportunity",{opacity:getComputedStyle(main).opacity,nodes:document.querySelectorAll("*").length});
   }));
   setTimeout(() => send("settled"), 1000);
 }
}).observe(document,{childList:true,subtree:true});
"""
manager = WebKit2.UserContentManager()
manager.register_script_message_handler("perf")
def message(manager, result):
    text = result.get_js_value().to_string()
    print(text, flush=True)
    if json.loads(text)["event"] == "settled":
        Gtk.main_quit()
manager.connect("script-message-received::perf", message)
manager.add_script(WebKit2.UserScript.new(script, WebKit2.UserContentInjectedFrames.TOP_FRAME,
    WebKit2.UserScriptInjectionTime.START, None, None))
view = WebKit2.WebView(web_context=WebKit2.WebContext.new_ephemeral(), user_content_manager=manager)
window = Gtk.Window()
window.set_accept_focus(False)
window.set_default_size(1600, 1000)
window.add(view)
window.show_all()
view.load_uri("http://127.0.0.1:"+str(server.server_port))
GLib.timeout_add_seconds(12, lambda: (Gtk.main_quit(), False)[1])
Gtk.main()
