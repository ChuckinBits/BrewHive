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
    document.body.classList.toggle('coaching', !!step);
    return () => {
      document.body.classList.remove('coaching');
    };
  });

  // Follow what's pointed at, frame by frame, while a step is on screen.
  useEffect(() => {
    if (!step?.target || path !== step.at) {
      setBox(null);
      setAway(null);
      return;
    }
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
  const scrollTo = () => (step.target ? findTarget(step.target)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) : undefined);
  const pad = 6;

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
              left: box.left - pad,
              width: box.width + pad * 2,
              height: box.height + pad * 2,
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
      <div className="coach-tip" ref={tip} role="region" aria-label={`Lesson: ${lesson.title}`} aria-live="polite">
        <div className="coach-tip-head">
          <span className="coach-tip-lesson">{lesson.title}</span>
          <span className="coach-tip-count">
            Step {index + 1} of {steps.length}
          </span>
          <button type="button" className="icon-btn" aria-label="Stop the lesson" onClick={() => void stopLesson()}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <p className="coach-tip-title">{step.title}</p>
        <p className="coach-tip-text">{elsewhere ? `This step is on ${screenName(step.at)}.` : text}</p>
        <div className="coach-tip-actions">
          {index > 0 && (
            <button type="button" className="btn btn-small" onClick={() => void goToStep(index - 1)}>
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
      </div>
    </>
  );
}
