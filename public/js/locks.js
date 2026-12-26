// Bees the user locked, for both hive views. See withLocks in swaps.js.
// A lock with `anywhere` keeps the bee, whatever slot it ends up in. The others also keep it in its slot.
import { meta } from './state.js';
import { sameKind } from './swaps.js';

// The slot of each locked bee that is in this hive, with its lock.
export function lockedBees(layout) {
  const places = new Map();
  const is = (i, lock) => !places.has(i) && sameKind(layout[i]) === sameKind(lock);
  for (const lock of meta.locks) if (!lock.anywhere && is(lock.index, lock)) places.set(lock.index, lock);
  for (const lock of meta.locks) {
    if (!lock.anywhere) continue;
    const index = is(lock.index, lock) ? lock.index : layout.findIndex((_, i) => is(i, lock));
    if (index >= 0) places.set(index, lock);
  }
  return places;
}
// The slots that have to stay as they are.
export const lockedSlots = (layout) =>
  new Set([...lockedBees(layout)].filter(([, lock]) => !lock.anywhere).map(([index]) => index));

// How a bee is locked: '' (not), 'bee' or 'slot'. These are the choices in both editors.
export function lockOf(layout, index) {
  const lock = lockedBees(layout).get(index);
  return !lock ? '' : lock.anywhere ? 'bee' : 'slot';
}
export function setLock(layout, index, choice) {
  const places = lockedBees(layout);
  const own = places.get(index);
  const { bee, gifted, mutation } = layout[index];
  // Slots locked in the other view that don't match this hive go, because the bees can't be in two places.
  const others = meta.locks.filter((lock) => lock !== own && (lock.anywhere || places.get(lock.index) === lock));
  const lock = { index, bee, gifted: gifted !== false, mutation: mutation || null };
  meta.locks = choice ? [...others, { ...lock, ...(choice === 'bee' && { anywhere: true }) }] : others;
  locksChanged();
}
const locksChanged = () => document.dispatchEvent(new CustomEvent('lockschange'));
export function unlockAll() {
  meta.locks = [];
  locksChanged();
}
// After an edit: a bee that is gone, or moved out of the slot it was locked in, isn't locked anymore.
export function dropLocks(before, after) {
  const had = new Set(lockedBees(before).values());
  const has = new Set(lockedBees(after).values());
  if ([...had].some((lock) => !has.has(lock)))
    meta.locks = meta.locks.filter((lock) => !had.has(lock) || has.has(lock));
}
