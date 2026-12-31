"use client";
import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  Sun,
  Moon,
  Volume2,
  VolumeX,
  RotateCcw,
  House,
  PencilRuler,
  ListChecks,
  Upload,
  Download,
} from "lucide-react";
import { AccountProvider } from "./account/AccountProvider";
import { AccountLink, AccountMenu, BarSignIn, MenuButton, PrivacyItem } from "./account/AccountNav";
import { SignInDialog } from "./account/SignIn";

type Notice = { text: string; undo?: () => void };
type Controls = { notify: (n: Notice | null) => void; setActivity: (a: ReactNode) => void };
const Context = createContext<Controls | null>(null);
export function useIsland() {
  return useContext(Context)!;
}

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 40 40" aria-hidden="true">
      {[33, 25, 17].map((x, i) => (
        <path key={i} fill="currentColor" d={`M9 ${7 + i * 9}h${x - 9}l-3 6H6Z`} />
      ))}
      <circle cx="28" cy="27" r="7" fill="var(--sea)" />
      <path d="m24 27 3 3 5-6" stroke="var(--bg)" strokeWidth="2.5" fill="none" />
    </svg>
  );
}

function useSoundEffects() {
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (!sound) return;
    function play(start: number, end: number, duration: number) {
      if (!window.AudioContext) return;
      const ctx = (audio.current ??= new AudioContext());
      const pulse = ctx.createOscillator(),
        gain = ctx.createGain();
      pulse.type = "triangle";
      pulse.frequency.value = start;
      pulse.frequency.exponentialRampToValueAtTime(end, ctx.currentTime + duration);
      gain.gain.value = 0.055;
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      pulse.connect(gain).connect(ctx.destination);
      pulse.start();
      pulse.stop(ctx.currentTime + duration + 0.01);
    }
    function click(e: MouseEvent) {
      if ((e.target as Element).closest("button,a,summary")) play(720, 160, 0.055);
    }
    const scan = () => play(420, 960, 0.24);
    const complete = () => play(870, 530, 0.18);
    document.addEventListener("click", click);
    window.addEventListener("scan", scan);
    window.addEventListener("verified", complete);
    return () => {
      document.removeEventListener("click", click);
      window.removeEventListener("scan", scan);
      window.removeEventListener("verified", complete);
    };
  }, [sound]);
  return { sound, setSound };
}
export function Workspace({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [light, setLight] = useState(false),
    [open, setOpen] = useState(false),
    [small, setSmall] = useState(false);
  const [notice, notify] = useState<Notice | null>(null),
    [activity, setActivity] = useState<ReactNode>(null);
  const { sound, setSound } = useSoundEffects();
  const nav = useRef<HTMLElement>(null),
    noticeBox = useRef<HTMLSpanElement>(null),
    menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon || !activity) return;
    const original = icon.href;
    const activeIcon = (color: string) =>
      "data:image/svg+xml," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="#452818"/><circle cx="16" cy="16" r="11" fill="' +
          color +
          '"/><circle cx="16" cy="16" r="6" fill="#172a27"/><circle cx="13" cy="13" r="2" fill="white"/></svg>',
      );
    icon.href = activeIcon("#ffca55");
    let timer: number | undefined;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      timer = window.setTimeout(() => {
        icon.href = activeIcon("#77b5a3");
      }, 950);
    }
    return () => {
      window.clearTimeout(timer);
      icon.href = original;
    };
  }, [activity]);
  useEffect(() => {
    setLight(document.documentElement.dataset.theme === "light");
    let last = 0,
      keys = "";
    function magnetic(e: PointerEvent) {
      if (e.pointerType !== "mouse" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const target = (e.target as Element).closest<HTMLElement>(".cta");
      if (!target) return;
      const bounds = target.getBoundingClientRect();
      target.style.translate =
        (e.clientX - bounds.left - bounds.width / 2) * 0.06 +
        "px " +
        (e.clientY - bounds.top - bounds.height / 2) * 0.12 +
        "px";
    }
    function reset(e: PointerEvent) {
      const target = (e.target as Element).closest<HTMLElement>(".cta");
      if (target) target.style.translate = "";
    }
    document.addEventListener("pointermove", magnetic);
    document.addEventListener("pointerout", reset);
    function scroll() {
      const y = window.scrollY;
      if (Math.abs(y - last) > 12 || y < 40) {
        setSmall(y > 150 && y > last);
        last = y;
      }
    }
    function close(e: PointerEvent) {
      if (!nav.current?.contains(e.target as Node)) setOpen(false);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
      if ((e.target as Element).closest("input,textarea,select")) return;
      keys = (keys + e.key.toLowerCase()).slice(-3);
      if (keys === "pip") {
        notify({ text: "Pip is on the case." });
        window.dispatchEvent(new Event("inspect"));
      }
    }
    window.addEventListener("scroll", scroll);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointermove", magnetic);
      document.removeEventListener("pointerout", reset);
      window.removeEventListener("scroll", scroll);
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    setOpen(false);
    setSmall(false);
    notify(null);
  }, [path]);
  useEffect(() => {
    if (!notice) return;
    const ms = notice.undo ? 10000 : 1900;
    let timer: number;
    function wait() {
      timer = window.setTimeout(() => {
        // Never take it away from under the pointer or keyboard focus.
        if (noticeBox.current?.matches(":hover, :focus-within")) wait();
        else notify(null);
      }, ms);
    }
    wait();
    return () => window.clearTimeout(timer);
  }, [notice]);
  function theme(e: React.MouseEvent) {
    const root = document.documentElement;
    root.style.setProperty("--origin", e.clientX + "px " + e.clientY + "px");
    function switchMode() {
      root.dataset.theme = light ? "dark" : "light";
      setLight(!light);
      try {
        localStorage.setItem("factlock.theme", root.dataset.theme);
      } catch {}
    }
    if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      document.startViewTransition(switchMode).ready.catch(() => {});
    else switchMode();
  }
  const compact = small && !open;
  return (
    <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 365, damping: 31 }}>
      <Context.Provider value={{ notify, setActivity }}>
        <AccountProvider>
          <div className="dock">
            <motion.nav
              layout
              ref={nav}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
              }}
              className="island"
              aria-label="Main"
              style={{ borderRadius: 32 }}
            >
              <motion.div layout="position" className="bar">
                <Link href="/" className="brand" aria-label="FactLock home">
                  {compact || activity ? <img src="/pip.svg" width="36" alt="Pip" /> : <Mark />}
                  {!compact && !activity && <span className="wordmark">FactLock</span>}
                </Link>
                {!open && notice ? (
                  <span ref={noticeBox} role="status" className="notice">
                    {notice.text}
                    {notice.undo && (
                      <button
                        onClick={() => {
                          notice.undo?.();
                          notify(null);
                        }}
                      >
                        <RotateCcw /> Undo
                      </button>
                    )}
                  </span>
                ) : !open && activity ? (
                  activity
                ) : (
                  !compact && (
                    <div className="navlinks">
                      {["/build", "/results"].map((url, i) => (
                        <Link aria-current={path === url ? "page" : undefined} key={url} href={url}>
                          {["Builder", "Results"][i]}
                        </Link>
                      ))}
                      <AccountLink />
                    </div>
                  )
                )}
                {!compact && (open || (!notice && !activity)) && <BarSignIn />}
                <button
                  onClick={theme}
                  className="dial"
                  aria-label={light ? "Use dark mode" : "Use light mode"}
                >
                  {light ? <Moon /> : <Sun />}
                </button>
                <MenuButton ref={menuButton} open={open} toggle={() => setOpen(!open)} />
              </motion.div>
              <AnimatePresence>
                {open && (
                  <motion.div
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="menu"
                    onClick={(e) => {
                      if ((e.target as Element).closest("a")) setOpen(false);
                    }}
                  >
                    <AccountMenu
                      leave={() => {
                        menuButton.current?.focus();
                        setOpen(false);
                      }}
                    />
                    <Link href="/">
                      <House /> Home
                    </Link>
                    <Link href="/build">
                      <PencilRuler /> Plan builder
                    </Link>
                    <Link href="/results">
                      <ListChecks /> Verification results
                    </Link>
                    {path === "/build" &&
                      ["import", "export"].map((action) => (
                        <button
                          key={action}
                          onClick={() => {
                            setOpen(false);
                            document.getElementById(action)?.click();
                          }}
                        >
                          {action === "import" ? <Upload /> : <Download />}
                          {action === "import" ? "Import plan" : "Download plan"}
                        </button>
                      ))}
                    <button onClick={() => setSound(!sound)}>
                      {sound ? <Volume2 /> : <VolumeX />} Sound {sound ? "on" : "off"}
                    </button>
                    <PrivacyItem />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.nav>
          </div>
          <main key={path}>{children}</main>
          <SignInDialog />
        </AccountProvider>
      </Context.Provider>
    </MotionConfig>
  );
}
