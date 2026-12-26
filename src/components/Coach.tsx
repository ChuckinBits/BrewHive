// A lesson on screen: a glowing ring around what to tap, a tip pinned above the tab bar that stays
// as the page scrolls, and an arrow when what to tap is above or below the screen (tap it to
// scroll there). The ring is pinned to the page, not the screen, so it scrolls (and bounces) with
// what it points at instead of chasing it; it never blocks a tap.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFeatures, useSettings } from '../db/store.ts';
import { lessonById, screenName, stepsOf, type StepContext } from '../lib/lessons.ts';
import { navigate, useRoute } from '../lib/router.tsx';
import { Icon } from '../icons/Icon.tsx';
import { finishLesson, goToStep, stopLesson } from './Lessons.tsx';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: number;
  /** In the tab bar, which stays put: placed on the screen rather than the page. */
  fixed: boolean;
}

/** The first element with a data-tour tag that's showing. */
function findTarget(tag: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${tag}"]`)) {
    if (el.offsetParent !== null || getComputedStyle(el).position === 'fixed') return el;
  }
  return null;
}

const same = (a: Box | null, b: Box | null) => !!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height && a.fixed === b.fixed;

/**
 * Scrolls the page so `el` sits in the middle of the clear space above the tip. It moves the page a
 * frame at a time rather than with the browser's smooth scrolling, which some phones (Android's in
 * particular) cut short after a few pixels; a touch or the wheel stops it.
 */
function glideTo(el: HTMLElement, tipHeight: number) {
  const tabbar = document.querySelector<HTMLElement>('.tabbar')?.offsetHeight ?? 0;
  const clear = window.innerHeight - tipHeight - tabbar;
  const r = el.getBoundingClientRect();
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const from = window.scrollY;
  const to = Math.max(0, Math.min(max, Math.round(from + r.top + r.height / 2 - clear / 2)));
  if (Math.abs(to - from) < 2) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    window.scrollTo(0, to);
    return;
  }
  const ms = Math.min(600, 250 + Math.abs(to - from) / 4);
  const start = performance.now();
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  const events = ['touchstart', 'wheel'] as const;
  events.forEach((e) => window.addEventListener(e, stop, { passive: true, once: true }));
  const step = (now: number) => {
    if (stopped) return;
    const t = Math.min(1, (now - start) / ms);
    const eased = 1 - Math.pow(1 - t, 3);
    window.scrollTo(0, Math.round(from + (to - from) * eased));
    if (t < 1) requestAnimationFrame(step);
    else events.forEach((e) => window.removeEventListener(e, stop));
  };
  requestAnimationFrame(step);
}

export function Coach() {
  const settings = useSettings();
  const features = useFeatures();
  const { path } = useRoute();
  const active = settings.lessons?.active ?? null;
  const lesson = active ? lessonById(active.id) : undefined;
  const ctx: StepContext = { path, settings, features };
  const steps = lesson ? stepsOf(lesson, ctx) : [];
  const index = active ? Math.min(active.step, steps.length - 1) : 0;
  const step = steps[index];
  const tip = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [away, setAway] = useState<'up' | 'down' | null>(null);
  // Folded down to its top line, to see more of the screen. Kept per step: a new step opens it again.
  const [foldedAt, setFoldedAt] = useState<string | null>(null);
  const last = steps.length - 1;
  const doneNow = !!step?.doneWhen?.(ctx);

  // Done by doing it: on to the next step (or the end).
  useEffect(() => {
    if (!step || !doneNow) return;
    const t = setTimeout(() => void (index >= last ? finishLesson() : goToStep(index + 1)), 450);
    return () => clearTimeout(t);
  }, [doneNow, index, last, step]);

  // The tip's height, for the page to leave room under its content.
  useLayoutEffect(() => {
    const height = tip.current?.offsetHeight ?? 0;
    document.documentElement.style.setProperty('--coach-h', `${height}px`);
    document.documentElement.style.setProperty('--tabbar-h', `${document.querySelector<HTMLElement>('.tabbar')?.offsetHeight ?? 0}px`);
  });
  // Room under the page while a lesson's on. Only added and removed when a lesson starts or ends:
  // taking it away for a moment on every redraw could pull a page scrolled to the bottom up.
  const coaching = !!step;
  useLayoutEffect(() => {
    document.body.classList.toggle('coaching', coaching);
    return () => document.body.classList.remove('coaching');
  }, [coaching]);

  // Follow what's pointed at, frame by frame, while a step is on screen.
  useEffect(() => {
    if (!step?.target || path !== step.at) {
      setBox(null);
      setAway(null);
      return;
    }
    // Each step starts afresh: an arrow or a ring left from the one before would stay.
    setBox(null);
    setAway(null);
    let frame = 0;
    let current: Box | null = null;
    let dir: 'up' | 'down' | null = null;
    const tick = () => {
      const el = findTarget(step.target as string);
      let next: Box | null = null;
      let nextDir: 'up' | 'down' | null = null;
      if (el) {
        const r = el.getBoundingClientRect();
        const tabbar = document.querySelector<HTMLElement>('.tabbar')?.offsetHeight ?? 0;
        const bottomEdge = window.innerHeight - (tip.current?.offsetHeight ?? 0) - tabbar - 8;
        // A tab is always on screen (the tab bar stays put); anything else can be scrolled off it.
        const fixed = !!el.closest('.tabbar');
        if (!fixed && r.bottom < 8) nextDir = 'up';
        else if (!fixed && r.top > bottomEdge) nextDir = 'down';
        const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 8;
        // Page coordinates (screen + scroll) stay the same while the page scrolls, so nothing
        // changes here as it moves: the browser carries the ring along with the page.
        const dy = fixed ? 0 : window.scrollY;
        const dx = fixed ? 0 : window.scrollX;
        next = { fixed, top: Math.round(r.top + dy), left: Math.round(r.left + dx), width: Math.round(r.width), height: Math.round(r.height), radius };
      }
      if (!same(next, current)) {
        current = next;
        setBox(next);
      }
      if (nextDir !== dir) {
        dir = nextDir;
        setAway(nextDir);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [step?.target, step?.at, path]);

  if (!lesson || !step) return null;
  const elsewhere = path !== step.at && !doneNow;
  const text = typeof step.text === 'function' ? step.text(ctx) : step.text;
  const scrollTo = () => {
    const el = step.target ? findTarget(step.target) : null;
    if (el) glideTo(el, tip.current?.offsetHeight ?? 0);
  };
  /** Back a step, on the step's own screen: one done by going to another tab would only move on again. */
  const back = () => {
    navigate(steps[index - 1].at);
    void goToStep(index - 1);
  };
  const pad = 6;
  // In the tab bar, the ring keeps its glow on the screen: its edges are the screen's.
  const edge = (at: number, size: number) => (box?.fixed ? Math.min(at, size - 4) : at);
  const start = (at: number) => (box?.fixed ? Math.max(at, 4) : at);
  const stepKey = `${lesson.id}:${index}`;
  const folded = foldedAt === stepKey;

  return (
    <>
      {box &&
        !away &&
        !elsewhere &&
        createPortal(
          <div
            className={box.fixed ? 'coach-ring coach-ring-fixed' : 'coach-ring'}
            aria-hidden="true"
            style={{
              top: box.top - pad,
              left: start(box.left - pad),
              width: edge(box.left + box.width + pad, window.innerWidth) - start(box.left - pad),
              height: edge(box.top + box.height + pad, window.innerHeight) - (box.top - pad),
              borderRadius: box.radius + pad,
            }}
          />,
          document.body,
        )}
      {away && !elsewhere && (
        <button type="button" className={`coach-arrow coach-arrow-${away}`} aria-label={away === 'down' ? 'Scroll down to it' : 'Scroll up to it'} onClick={scrollTo}>
          {/* The arrow bobs inside a button that keeps still, so it's easy to tap. */}
          <span className="coach-arrow-bob">
            <Icon name="back" size={22} />
          </span>
        </button>
      )}
      <div className={folded ? 'coach-tip coach-tip-folded' : 'coach-tip'} ref={tip} role="region" aria-label={`Lesson: ${lesson.title}`} aria-live="polite">
        <div className="coach-tip-head">
          {folded ? (
            // Folded, the line names the step; tapping it opens the tip again.
            <span className="coach-tip-folded-title" onClick={() => setFoldedAt(null)}>
              {step.title}
            </span>
          ) : (
            <span className="coach-tip-lesson">{lesson.title}</span>
          )}
          <span className="coach-tip-count">
            {folded ? `${index + 1} of ${steps.length}` : `Step ${index + 1} of ${steps.length}`}
          </span>
          <button
            type="button"
            className="icon-btn coach-tip-fold"
            aria-label={folded ? 'Show the tip' : 'Fold the tip'}
            aria-expanded={!folded}
            onClick={() => setFoldedAt(folded ? null : stepKey)}
          >
            <Icon name="chevron" size={18} />
          </button>
          <button type="button" className="icon-btn" aria-label="Stop the lesson" onClick={() => void stopLesson()}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {!folded && (
          <>
            <p className="coach-tip-title">{step.title}</p>
            <p className="coach-tip-text">{elsewhere ? `This step is on ${screenName(step.at)}.` : text}</p>
            <div className="coach-tip-actions">
              {index > 0 && (
                <button type="button" className="btn btn-small" onClick={back}>
                  Back
                </button>
              )}
              {elsewhere ? (
                <button type="button" className="btn btn-small btn-primary" onClick={() => navigate(step.at)}>
                  Go to {screenName(step.at)}
                </button>
              ) : step.doneWhen ? (
                <span className="coach-tip-wait">{doneNow ? 'Done' : 'Your turn'}</span>
              ) : (
                <button type="button" className="btn btn-small btn-primary" onClick={() => void (index >= last ? finishLesson() : goToStep(index + 1))}>
                  {index >= last ? 'Finish' : 'Next'}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
