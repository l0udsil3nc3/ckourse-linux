import { useState, useEffect, useCallback, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  SquareHalfIcon as SquareHalf,
  CornersOutIcon as CornersOut,
  CornersInIcon as CornersIn,
  CaretRightIcon as CaretRight,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { isQuitShortcut } from "@/lib/shortcuts";
import { reportError } from "@/lib/posthog";
import { AnimatedThemeToggler } from "@/components/ui/animatedThemeToggle";
import { ShortcutsDialog } from "@/components/app-shell/ShortcutsDialog";
import logoIcon from "@/assets/icons/logo-icon.png";
import { spring, navigationItems, appItems } from "./constants";
import { useBreadcrumbs } from "./useBreadcrumbs";
import { CourseTitleProvider } from "./CourseTitleContext";
import { NavSection } from "./NavSection";
import { SidebarSearch } from "./SidebarSearch";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  return (
    <CourseTitleProvider>
      <AppShellInner>{children}</AppShellInner>
    </CourseTitleProvider>
  );
}

function AppShellInner({ children }: AppShellProps) {
  const breadcrumbs = useBreadcrumbs();
  const logo = logoIcon;
  const [collapsed, setCollapsed] = useState(false);
  const [isSmallScreen, setIsSmallScreen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = useCallback(() => {
    const promise = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    if (promise && typeof promise.catch === "function") {
      promise.catch((err: unknown) => {
        const name = err instanceof DOMException ? err.name : undefined;
        if (name === "AbortError" || name === "NotAllowedError") return;
        reportError(err, "AppShell.toggleFullscreen", {
          entering: !document.fullscreenElement,
        });
      });
    }
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  // Ctrl+Q quits the window, matching the Linux desktop convention.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isQuitShortcut(e)) return;
      e.preventDefault();
      void getCurrentWindow().close().catch((err: unknown) => {
        console.error("Ctrl+Q: failed to close window", err);
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const onChange = (e: MediaQueryListEvent | MediaQueryList) => {
      setIsSmallScreen(e.matches);
      if (e.matches) setCollapsed(true);
    };
    onChange(mq);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const effectiveCollapsed = isSmallScreen || collapsed;

  return (
    <div className="flex h-screen flex-col bg-linear-to-b from-background to-sidebar text-foreground">
      {/* Drag strip — provides window dragging and clears the traffic lights zone */}
      <div data-tauri-drag-region className="h-7 w-full shrink-0" />

      <header className="flex h-15 shrink-0 items-center">
        <div
          className="flex shrink-0 items-center px-3"
          style={{
            width: effectiveCollapsed ? 68 : 240,
            transition: `width ${spring()}`,
          }}
        >
          {isSmallScreen ? (
            <div className="flex w-full items-center justify-center">
              <img src={logo} alt="Ckourse Linux logo" className="h-7" />
            </div>
          ) : (
            <div className={cn(
              "flex w-full items-center",
              effectiveCollapsed ? "justify-center" : ""
            )}>
              <div
                className="flex items-center gap-2.5 overflow-hidden"
                style={{
                  opacity: effectiveCollapsed ? 0 : 1,
                  width: effectiveCollapsed ? 0 : 180,
                  transition: `opacity ${spring()}, width ${spring()}`,
                }}
              >
                <img src={logo} alt="Ckourse Linux logo" className="h-7 shrink-0" />
                <div className="flex shrink-0 items-baseline gap-1.5">
                  <span className="font-heading text-base font-bold tracking-wider text-sidebar-foreground">
                    <span className="text-sidebar-primary">c</span>kourse
                  </span>
                  <span className="rounded-sm bg-sidebar-primary/15 px-1 py-0.5 font-mono text-[8px] font-semibold leading-none tracking-[0.16em] text-sidebar-primary">
                    LINUX
                  </span>
                </div>
              </div>
              {effectiveCollapsed ? (
                <button
                  onClick={() => setCollapsed(false)}
                  className="group relative flex size-10 shrink-0 items-center justify-center"
                >
                  <img
                    src={logo}
                    alt="Ckourse Linux logo"
                    className="h-7 transition-opacity duration-200 group-hover:opacity-0"
                  />
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <div className="rounded-lg flex size-10 items-center justify-center bg-sidebar-accent text-sidebar-foreground">
                      <SquareHalf className="size-4 -scale-x-100" />
                    </div>
                  </div>
                </button>
              ) : (
                <button
                  onClick={() => setCollapsed(true)}
                  className="rounded-lg ml-auto flex size-9 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
                >
                  <SquareHalf className="size-4" />
                </button>
              )}
            </div>
          )}
        </div>

        <div data-tauri-drag-region className="flex flex-1 items-center px-6 gap-4">
          <nav className="flex items-center gap-1.5">
            {breadcrumbs.map((crumb, i) => {
              const isLast = i === breadcrumbs.length - 1;
              return (
                <div key={i} className="flex items-center gap-1.5">
                  {i > 0 && (
                    <CaretRight className="size-3.5 text-muted-foreground/50" />
                  )}
                  {crumb.path && !isLast ? (
                    <Link
                      to={crumb.path}
                      className="font-heading text-lg font-bold text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <h1 className="font-heading text-lg font-bold text-foreground">
                      {crumb.label}
                    </h1>
                  )}
                </div>
              );
            })}
          </nav>

          <div data-tauri-drag-region className="flex-1 self-stretch" />

          <div className="flex items-center gap-2">
            <ShortcutsDialog className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground [&_svg]:size-4" />
            <AnimatedThemeToggler className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground [&_svg]:size-4" />

            <button
              onClick={toggleFullscreen}
              className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              {isFullscreen ? <CornersIn className="size-4" /> : <CornersOut className="size-4" />}
            </button>

            {/* <div className="mx-1 h-6 w-px bg-border" /> */}

            {/* Profile icon and name — hardcoded, hidden until auth is implemented */}
            {/* <button className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-secondary">
              <div className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                R
              </div>
              <span className="font-sans text-sm font-medium text-foreground">
                Reda
              </span>
            </button> */}
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside
          className="flex shrink-0 flex-col will-change-[width]"
          style={{
            width: effectiveCollapsed ? 68 : 240,
            transition: `width ${spring()}`,
          }}
        >
          <div className="px-3 pb-1">
            <SidebarSearch collapsed={effectiveCollapsed} />
          </div>

          <nav className="flex flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden px-3 pt-4">
            <NavSection label="Navigation" collapsed={effectiveCollapsed} items={navigationItems} />
          </nav>

          {/* App items pinned to the bottom-left corner */}
          <div className="shrink-0 px-3 pb-4">
            <div className="mb-3 h-px bg-linear-to-r from-transparent via-primary/20 to-transparent" />
            <NavSection label="App" collapsed={effectiveCollapsed} items={appItems} />
          </div>
        </aside>

        <main
          className="flex-1 overflow-y-auto rounded-tl-2xl bg-background px-6 py-8 [scrollbar-gutter:stable]"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 80% 60% at 10% 0%, var(--gradient-spot) 0%, transparent 70%)",
          }}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
