"use client";

import { useSyncExternalStore } from "react";
import { type StoredRound, getRounds, leftRound, noRounds, roundsUnsaved, subscribeRounds } from "../lib/rounds.ts";
import { type Settings, getSettings, serverSettings, subscribeSettings } from "../lib/settings.ts";

/** The rounds kept in this browser, oldest first. */
export function useRounds(): readonly StoredRound[] {
  return useSyncExternalStore(subscribeRounds, getRounds, noRounds);
}

const noLeftRound = () => null;
/** The round the learner walked away from and has not opened since, if there is one. */
export function useLeftRound(): StoredRound | null {
  return useSyncExternalStore(subscribeRounds, leftRound, noLeftRound);
}

const saved = () => false;
/** True when the browser refused to store the rounds. */
export function useRoundsUnsaved(): boolean {
  return useSyncExternalStore(subscribeRounds, roundsUnsaved, saved);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings, serverSettings);
}

const never = () => () => {};
/** False on the server and during hydration, true after: for what only the browser knows. */
export function useInBrowser(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}
