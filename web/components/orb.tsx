"use client";

import { useEffect, useRef } from "react";
import { ORB_ANGLE, ORB_NEIGHBOURS, ORB_POINTS, ORB_SWELL, ORB_TILT, easeLevel, orbScale, project, sphereEdges, spherePoints } from "../lib/orb.ts";

const POINTS = spherePoints(ORB_POINTS);
const EDGES = sphereEdges(POINTS, ORB_NEIGHBOURS);
/** The orb at its largest still fits inside the square. */
const FIT = 0.48 / (1 + ORB_SWELL);
/** The dots never move against each other, so they are placed once. */
const FLAT = POINTS.map((point) => project(point, ORB_ANGLE, ORB_TILT, 1));

/**
 * The examiner's orb in a voice round (docs/DESIGN_GUIDE.md, section 5). While
 * the examiner speaks it swells with `level`, the loudness of the voice being
 * played, and that is its only movement. The moment the voice stops it is
 * back at rest. With reduced motion it never moves. It is drawn in the
 * examiner's colour and says nothing to a screen reader: the status line and
 * the question carry the state.
 */
export function Orb({ speaking, level }: { speaking: boolean; level: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef(0);
  const levelNow = useRef(level);
  useEffect(() => {
    levelNow.current = level;
  });

  useEffect(() => {
    const el = canvas.current;
    const context = el?.getContext("2d");
    if (!el || !context) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = performance.now();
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
      const radius = size * FIT * orbScale(shown.current);
      const dots = FLAT.map((dot) => ({ x: dot.x * radius, y: dot.y * radius, near: dot.near }));
      for (const [a, b] of EDGES) {
        const from = dots[a];
        const to = dots[b];
        if (!from || !to) continue;
        context.globalAlpha = 0.12 + 0.28 * ((from.near + to.near) / 2);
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
      shown.current = easeLevel(shown.current, Math.max(0, Math.min(1, levelNow.current())), now - last);
      last = now;
      draw();
      frame = requestAnimationFrame(tick);
    };

    // Only the examiner's voice moves the orb. When it stops, or the learner speaks over it, the orb is at rest at once.
    const start = () => {
      cancelAnimationFrame(frame);
      shown.current = 0;
      draw();
      if (!speaking || still.matches) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    start();

    // A still orb is drawn again when the theme or the size changes, since no loop is running to do it.
    const redraw = () => {
      colour = getComputedStyle(el).color;
      if (still.matches || !speaking) draw();
    };
    const themes = new MutationObserver(redraw);
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", redraw);
    still.addEventListener("change", start);
    const sized = new ResizeObserver(redraw);
    sized.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      themes.disconnect();
      sized.disconnect();
      scheme.removeEventListener("change", redraw);
      still.removeEventListener("change", start);
    };
  }, [speaking]);

  return <canvas className="orb" ref={canvas} aria-hidden="true" />;
}
