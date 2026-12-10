"use client";

import { useEffect, useRef } from "react";
import { ORB_NEIGHBOURS, ORB_POINTS, ORB_REACH, ORB_SPIN_MS, ORB_TILT, easeLevel, easeToward, project, sphereEdges, spherePoints, surfaceRadius } from "../lib/orb.ts";

const POINTS = spherePoints(ORB_POINTS);
const EDGES = sphereEdges(POINTS, ORB_NEIGHBOURS);
/** The orb at its largest still fits inside the square. */
const FIT = 0.48 / ORB_REACH;
/** How quickly the orb comes alive when the examiner starts and settles when it stops. */
const WAKE_MS = 120;
const SETTLE_MS = 90;

/**
 * The examiner's orb in a voice round (docs/DESIGN_GUIDE.md, section 5). While
 * the examiner speaks it turns slowly and its surface swells and ripples with
 * `level`, the loudness of the voice being played, so it moves the way the
 * voice moves. When the voice stops it settles in a fraction of a second and
 * stands still where it was. With reduced motion it never moves. It is drawn in
 * the examiner's colour and says nothing to a screen reader: the status line
 * and the question carry the state.
 */
export function Orb({ speaking, level }: { speaking: boolean; level: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const levelNow = useRef(level);
  const speakingNow = useRef(speaking);
  // Starts the loop if it is not running. Set by the drawing effect.
  const wake = useRef<() => void>(() => {});
  useEffect(() => {
    levelNow.current = level;
  });
  useEffect(() => {
    speakingNow.current = speaking;
    wake.current();
  }, [speaking]);

  useEffect(() => {
    const el = canvas.current;
    const context = el?.getContext("2d");
    if (!el || !context) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let running = false;
    let last = 0;
    // Where the orb is in its turn, how loud it is drawn, and how much the examiner is speaking at all.
    let angle = 0.6;
    let shown = 0;
    let active = 0;
    let wave = 0;
    // The colour comes from the stylesheet (`.orb { color: var(--color-examiner) }`), so the theme decides it.
    // It is read again only when the theme may have changed.
    let colour = getComputedStyle(el).color;

    const draw = () => {
      const size = el.clientWidth;
      const ratio = window.devicePixelRatio || 1;
      if (el.width !== Math.round(size * ratio)) {
        el.width = Math.round(size * ratio);
        el.height = Math.round(size * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, size, size);
      context.fillStyle = colour;
      context.strokeStyle = colour;
      context.lineWidth = 1;
      const centre = size / 2;
      const radius = size * FIT;
      const dots = POINTS.map((point) => project(point, angle, ORB_TILT, radius * surfaceRadius(point, wave, shown, active)));
      // Lines come forward a little with the voice, so the net reads as the thing that is speaking.
      const lift = 0.1 * shown;
      for (const [a, b] of EDGES) {
        const from = dots[a];
        const to = dots[b];
        if (!from || !to) continue;
        context.globalAlpha = 0.1 + lift + 0.28 * ((from.near + to.near) / 2);
        context.beginPath();
        context.moveTo(centre + from.x, centre + from.y);
        context.lineTo(centre + to.x, centre + to.y);
        context.stroke();
      }
      for (const dot of dots) {
        context.globalAlpha = 0.35 + 0.65 * dot.near;
        context.beginPath();
        context.arc(centre + dot.x, centre + dot.y, 1.4 + 1.4 * dot.near, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
    };

    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const on = speakingNow.current;
      active = easeToward(active, on ? 1 : 0, dt, on ? WAKE_MS : SETTLE_MS);
      shown = on ? easeLevel(shown, Math.max(0, Math.min(1, levelNow.current())), dt) : easeToward(shown, 0, dt, SETTLE_MS);
      // The turn and the drift of the surface slow with the examiner and stop when it stops.
      angle += (dt / ORB_SPIN_MS) * Math.PI * 2 * active;
      wave += dt * active;
      draw();
      if (on || active > 0.003 || shown > 0.003) {
        frame = requestAnimationFrame(tick);
        return;
      }
      active = 0;
      shown = 0;
      running = false;
      draw();
    };

    wake.current = () => {
      if (running || still.matches || !speakingNow.current) return;
      running = true;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    // With reduced motion the orb is drawn once, at rest, and the loop is never started.
    const settle = () => {
      cancelAnimationFrame(frame);
      running = false;
      active = 0;
      shown = 0;
      draw();
      wake.current();
    };
    settle();

    // A still orb is drawn again when the theme or the size changes, since no loop is running to do it.
    const redraw = () => {
      colour = getComputedStyle(el).color;
      if (!running) draw();
    };
    const themes = new MutationObserver(redraw);
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", redraw);
    still.addEventListener("change", settle);
    const sized = new ResizeObserver(redraw);
    sized.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      wake.current = () => {};
      themes.disconnect();
      sized.disconnect();
      scheme.removeEventListener("change", redraw);
      still.removeEventListener("change", settle);
    };
  }, []);

  return <canvas className="orb" ref={canvas} aria-hidden="true" />;
}
