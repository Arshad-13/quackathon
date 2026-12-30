"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUpRight, ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { samplePlan } from "../src/samples/plan.ts";
import { sampleReport } from "../src/samples/report.ts";
import { checkers } from "../src/checkers/index.ts";
import { Badge, CheckIcon } from "./components/checks";
import styles from "./home.module.css";

const copy = [
  "$1 costs at most ₹86",
  "No known issues in lodash 4.17.21",
  "The study has not been retracted",
  "The supplier is active",
  "At most 10 mm of rain in Pune",
  "Mumbai to Pune within 150 km",
];
const values = ["₹93.50", "2 found", "Not retracted", "Timed out", "0 mm", "141.7 km"];
export default function Home() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(0),
    [paused, setPaused] = useState(false),
    [ready, setReady] = useState(false),
    [enter, setEnter] = useState(false);
  const start = useRef(0),
    pending = useRef<number | undefined>(undefined);
  const router = useRouter();
  useEffect(() => {
    let stop: (() => void) | undefined,
      active = true;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) setPaused(true);
    import("./components/archive")
      .then(({ archive }) => {
        if (active && canvas.current) {
          stop = archive(canvas.current);
          setReady(true);
        }
      })
      .catch(() => setReady(false));
    return () => {
      active = false;
      stop?.();
      window.clearTimeout(pending.current);
    };
  }, []);
  useEffect(() => {
    if (paused) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % 6), 5800);
    return () => clearInterval(id);
  }, [paused]);
  function select(i: number) {
    setPaused(true);
    setIndex((i + 6) % 6);
  }

  function open(e: React.MouseEvent<HTMLAnchorElement>) {
    if (
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    e.preventDefault();
    const url = e.currentTarget.href;
    if (enter) return;
    setEnter(true);
    pending.current = window.setTimeout(() => router.push(url), 810);
  }
  return (
    <div className={enter ? styles.enter : ""}>
      <section className={styles.hero}>
        <div className={styles.intro}>
          <h1>
            What if your
            <br />
            assumptions
            <br />
            are <em>wrong?</em>
          </h1>
          <p>Check the facts your plan depends on. See what changes when one falls through.</p>
          <div className="actions">
            <Link className="cta" href="/build" onClick={open}>
              Build a plan <ArrowUpRight />
            </Link>
            <Link className={styles.try} href="/build?example" onClick={open}>
              Try an example <ArrowRight />
            </Link>
          </div>
        </div>
        <div className={styles.stage}>
          <div className={styles.world}>
            {!ready && <img src="/pip.svg" alt="" className={styles.poster} />}
            <canvas
              aria-label="Pip inspecting the archive. Click or swipe to inspect another example."
              data-enter={enter}
              data-paused={paused}
              data-index={index}
              data-status={sampleReport.results[index].status}
              ref={canvas}
              onPointerDown={(e) => {
                start.current = e.clientX;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerUp={(e) => select(index + (e.clientX - start.current > 25 ? -1 : 1))}
            />
          </div>
          <div className={styles.reader}>
            <button aria-label="Previous example" onClick={() => select(index - 1)}>
              <ChevronLeft />
            </button>
            <div key={index}>
              <span className="label">Sample readings / {index + 1} of 6</span>
              <strong>
                <Link
                  href={"/build?check=" + index}
                  onFocus={() => setPaused(true)}
                  title="Use this assumption"
                >
                  {copy[index]} <ArrowUpRight size={14} />
                </Link>
              </strong>
              <span className={paused ? "" : styles.scanned}>
                {values[index]} <Badge status={sampleReport.results[index].status} />
              </span>
            </div>
            <button aria-label="Next example" onClick={() => select(index + 1)}>
              <ChevronRight />
            </button>
            <button
              aria-label={paused ? "Play examples" : "Pause examples"}
              onClick={() => setPaused(!paused)}
            >
              {paused ? <Play /> : <Pause />}
            </button>
          </div>
        </div>
        <div className={styles.foot}>
          <span>
            Powered by <b>Produck</b>
          </span>
          <a href="#checks">
            Explore the six checks <ArrowDown />
          </a>
        </div>
      </section>
      <section id="checks" className={styles.library}>
        <h2>
          What does your plan <em>depend on?</em>
        </h2>
        <div>
          {samplePlan.assumptions.map(({ type, statement }, i) => (
            <button
              key={type}
              aria-pressed={i === index}
              onClick={() => {
                select(i);
                document.querySelector("canvas")?.scrollIntoView({ block: "center" });
              }}
            >
              <CheckIcon type={type} />
              <b>{checkers[type].label}</b>
              <span>{statement}</span>
              <ArrowUpRight />
            </button>
          ))}
        </div>
        <Link className="cta" href="/build">
          Build a plan <ArrowUpRight />
        </Link>
      </section>
    </div>
  );
}
