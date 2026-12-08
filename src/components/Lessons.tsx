// Get started: the lessons, at the top of Batches until they're done or it's closed (More has them
// too), and starting, stopping and finishing one. The lesson itself is shown by Coach.

import { useState } from 'react';
import { loadSettings, saveSettings, useFeatures, useSettings } from '../db/store.ts';
import { clearSampleData, hasSampleData, loadSampleData } from '../db/sample.ts';
import type { Settings } from '../db/types.ts';
import { lessonsFor, type Lesson } from '../lib/lessons.ts';
import { navigate } from '../lib/router.tsx';
import { Icon } from '../icons/Icon.tsx';
import { ConfirmSheet, toast } from './ui.tsx';

type LessonState = NonNullable<Settings['lessons']>;
const stateOf = (s: Settings): LessonState => s.lessons ?? { done: [], active: null };

/** Starts a lesson from its first step, on its first screen (with the sample batches, if they've gone). */
export async function startLesson(lesson: Lesson): Promise<void> {
  const settings = await loadSettings();
  if (!hasSampleData(settings)) await loadSampleData();
  await saveSettings({ lessons: { ...stateOf(settings), active: { id: lesson.id, step: 0 } } });
  navigate(lesson.steps[0].at);
}

/** Moves the lesson going on to a step. */
export async function goToStep(step: number): Promise<void> {
  const state = stateOf(await loadSettings());
  if (state.active) await saveSettings({ lessons: { ...state, active: { ...state.active, step } } });
}

/** Stops the lesson going on, leaving it not done. */
export async function stopLesson(): Promise<void> {
  const state = stateOf(await loadSettings());
  await saveSettings({ lessons: { ...state, active: null } });
}

/** The lesson going on is done. */
export async function finishLesson(): Promise<void> {
  const state = stateOf(await loadSettings());
  if (!state.active) return;
  const done = state.done.includes(state.active.id) ? state.done : [...state.done, state.active.id];
  await saveSettings({ lessons: { ...state, done, active: null } });
}

/** A confirmation, then the sample data goes. */
export function ClearSampleSheet({ onClose }: { onClose: () => void }) {
  return (
    <ConfirmSheet
      title="Clear the sample data?"
      message="The sample batches, recipes, bottles and supplies go, with anything you added to them. Your own batches and your ingredient library stay."
      confirmLabel="Clear the sample data"
      onClose={onClose}
      onConfirm={async () => {
        onClose();
        await clearSampleData();
        toast('Sample data cleared');
      }}
    />
  );
}

/** The lessons, each with Start (or Again, once done), the next one picked out. */
export function LessonList() {
  const settings = useSettings();
  const lessons = lessonsFor(useFeatures());
  const state = stateOf(settings);
  const next = lessons.find((l) => !state.done.includes(l.id));
  return (
    <ol className="lesson-list">
      {lessons.map((lesson, n) => {
        const done = state.done.includes(lesson.id);
        return (
          <li key={lesson.id} className={lesson === next ? 'lesson lesson-next' : 'lesson'}>
            <span className={done ? 'lesson-check lesson-check-done' : 'lesson-check'} aria-hidden="true">
              {done ? <Icon name="check" size={14} /> : n + 1}
            </span>
            <span className="lesson-text">
              <strong>
                Lesson {n + 1}: {lesson.title}
              </strong>
              <span className="field-hint">{lesson.about}</span>
            </span>
            <button type="button" className={lesson === next ? 'btn btn-small btn-primary' : 'btn btn-small'} aria-label={`${done ? 'Take again' : 'Start'}: ${lesson.title}`} onClick={() => void startLesson(lesson)}>
              {done ? 'Again' : 'Start'}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Get started, at the top of Batches: until every lesson's done or it's closed, and not during a lesson. */
export function GetStarted() {
  const settings = useSettings();
  const lessons = lessonsFor(useFeatures());
  const [clearing, setClearing] = useState(false);
  const state = settings.lessons;
  if (!state || state.closed || state.active) return null;
  const done = lessons.filter((l) => state.done.includes(l.id)).length;
  const all = done === lessons.length;
  const close = () => saveSettings({ lessons: { ...state, closed: true } });
  return (
    <section className="card get-started" aria-label="Get started">
      <div className="checklist-head">
        <strong>
          {all ? "You're all set" : 'Get started'}
          <span className="muted"> · {done} of {lessons.length} lessons</span>
        </strong>
        <button type="button" className="icon-btn" aria-label="Close Get started" onClick={() => void close()}>
          <Icon name="close" size={18} />
        </button>
      </div>
      {all ? (
        <>
          <p className="checklist-done">That's every lesson. {hasSampleData(settings) ? 'Clear the sample batches to start on your own, or keep them a while.' : ''} Lessons stay in More.</p>
          <div className="button-row">
            {hasSampleData(settings) && (
              <button type="button" className="btn btn-primary" onClick={() => setClearing(true)}>
                Clear the sample data
              </button>
            )}
            <button type="button" className="btn" onClick={() => void close()}>
              Done
            </button>
          </div>
        </>
      ) : (
        <LessonList />
      )}
      {clearing && <ClearSampleSheet onClose={() => setClearing(false)} />}
    </section>
  );
}
