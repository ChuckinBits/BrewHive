// Lessons: short guided walks through BrewHive. Each step points at something on screen (by its
// data-tour tag), says what it is, and either waits for it to be done or has Next. Lessons can be
// taken in any order, and again.

import type { Settings } from '../db/types.ts';
import type { FeatureId } from './features.ts';

export interface StepContext {
  path: string;
  settings: Settings;
  features: Record<FeatureId, boolean>;
}

export interface LessonStep {
  /** The screen it happens on. Elsewhere, the tip offers to go there. */
  at: string;
  /** What to point at: a data-tour tag. None: the tip alone. */
  target?: string;
  title: string;
  text: string | ((c: StepContext) => string);
  /** Done by doing it: the lesson moves on when this is true. Without it, the tip has Next. */
  doneWhen?: (c: StepContext) => boolean;
  /** Left out when false, such as currency with costs switched off. */
  shows?: (c: StepContext) => boolean;
}

export interface Lesson {
  id: string;
  title: string;
  /** One line, for the list of lessons. */
  about: string;
  steps: LessonStep[];
  /** Only in Advanced, with these features on. */
  needs?: FeatureId[];
}

const view = (c: StepContext, screen: string) => c.settings.views?.[screen] ?? 'shelf';
const SCREENS: Record<string, string> = { '/': 'Batches', '/recipes': 'Recipes', '/cellar': 'Cellar', '/more': 'More', '/settings': 'Settings' };
export const screenName = (path: string) => SCREENS[path] ?? 'that screen';

export const LESSONS: Lesson[] = [
  {
    id: 'getting-around',
    title: 'Getting around',
    about: 'The four tabs, Shelf and List, and setting BrewHive up for you in Settings.',
    steps: [
      {
        at: '/',
        title: 'Batches',
        text: "BrewHive has four tabs along the bottom. This is Batches: every brew you're making or have made, each in its vessel on a shelf.",
      },
      {
        at: '/',
        target: 'view-list',
        title: 'List view',
        text: 'Tap List view to see your batches as a list instead.',
        doneWhen: (c) => view(c, 'batches') === 'list',
      },
      {
        at: '/',
        target: 'view-shelf',
        title: 'Shelf view',
        text: 'Tap Shelf view to go back. Each screen remembers the view you pick.',
        doneWhen: (c) => view(c, 'batches') === 'shelf',
      },
      {
        at: '/',
        target: 'batch-filters',
        title: 'Where each batch is',
        text: 'Active, Bottled and Archived sort your batches by where they are. The bell at the top shows reminders that are due.',
      },
      {
        at: '/',
        target: 'tab-recipes',
        title: 'Recipes',
        text: 'Tap Recipes.',
        doneWhen: (c) => c.path === '/recipes',
      },
      {
        at: '/recipes',
        target: 'view',
        title: 'Recipes',
        text: "A recipe is a way to make something you'll brew again, such as a mead you liked. You start a batch from one. Shelf and List work here too.",
      },
      {
        at: '/recipes',
        target: 'tab-cellar',
        title: 'Cellar',
        text: 'Tap Cellar.',
        doneWhen: (c) => c.path === '/cellar',
      },
      {
        at: '/cellar',
        target: 'view',
        title: 'Cellar',
        text: "The cellar holds the bottles you've made: how many are left, how they're aging, and each one you open. Shelf and List here too.",
      },
      {
        at: '/cellar',
        target: 'tab-more',
        title: 'More',
        text: 'Tap More.',
        doneWhen: (c) => c.path === '/more',
      },
      {
        at: '/more',
        title: 'More',
        text: 'More has the ingredient library, calculators, statistics, reminders and backups, and the settings.',
      },
      {
        at: '/more',
        target: 'backup',
        title: 'Your brew log is yours',
        text: "Everything you log stays on this device: there's no account, and no copy of your brew log anywhere else. Save a backup file now and then, so you never lose it.",
      },
      {
        at: '/more',
        target: 'more-settings',
        title: 'Settings',
        text: "Let's set BrewHive up for you. Tap Settings.",
        doneWhen: (c) => c.path === '/settings',
      },
      {
        at: '/settings',
        target: 'brews',
        title: 'What you mostly brew',
        text: 'New batches, recipes and bottles start as this, with its icon. You can still brew anything: pick another type as you add it.',
      },
      {
        at: '/settings',
        target: 'more-mode',
        title: 'Mode',
        text: (c) =>
          (c.settings.mode ?? 'advanced') === 'simple'
            ? "You're in Simple. Switch to Advanced here any time for costs, stock, equipment and more."
            : "You're in Advanced. Customize turns off what you don't use, and Simple keeps just the log.",
      },
      {
        at: '/settings',
        target: 'units-volume',
        title: 'Volume and weight',
        text: 'Pick US (gallons, ounces, pounds) or Metric (liters, grams).',
      },
      {
        at: '/settings',
        target: 'units-temp',
        title: 'Temperature',
        text: 'And °F or °C.',
      },
      {
        at: '/settings',
        target: 'units-currency',
        title: 'Currency',
        text: 'The currency for prices and what batches cost.',
        shows: (c) => c.features.costs,
      },
      {
        at: '/settings',
        target: 'appearance',
        title: 'Appearance',
        text: 'Light, Dark, or Auto to follow your device.',
      },
      {
        at: '/settings',
        target: 'sample-data',
        title: 'All set',
        text: "That's BrewHive set up. When you're done with the sample batches, clear them here.",
      },
    ],
  },
];

/** The lessons on offer: Advanced ones only with their features on. */
export const lessonsFor = (features: Record<FeatureId, boolean>) => LESSONS.filter((l) => (l.needs ?? []).every((f) => features[f]));

/** A lesson's steps, as they are now (some show only with a feature on). */
export const stepsOf = (lesson: Lesson, c: StepContext) => lesson.steps.filter((s) => !s.shows || s.shows(c));

export const lessonById = (id: string) => LESSONS.find((l) => l.id === id);
