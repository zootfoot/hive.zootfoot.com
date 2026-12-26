// Bees the user locked in place, for both hive views. See withLocks in swaps.js.
import { meta } from './state.js';
import { sameKind } from './swaps.js';

const holds = (layout, lock) => sameKind(layout[lock.index]) === sameKind(lock);

// The slots of a hive whose locked bee is in place.
export const lockedSlots = (layout) =>
  new Set(meta.locks.filter((lock) => holds(layout, lock)).map((lock) => lock.index));

// Older saves can have a locked combo. Unlocking one of its bees unlocks the combo.
function unlock(cells) {
  const freed = meta.locks.filter((lock) => cells.includes(lock.index));
  if (!freed.length) return;
  const combos = new Set(freed.map((lock) => lock.combo).filter(Boolean));
  meta.locks = meta.locks.filter((lock) => !freed.includes(lock) && !combos.has(lock.combo));
}
export function setLock(layout, cells, on) {
  unlock(cells);
  // Locks from the other view that don't match this hive go, because the bees can't be in two places.
  if (on)
    meta.locks = [
      ...meta.locks.filter((lock) => holds(layout, lock)),
      ...cells.map((index) => {
        const { bee, gifted, mutation } = layout[index];
        return { index, bee, gifted: gifted !== false, mutation: mutation || null };
      })
    ];
  locksChanged();
}
const locksChanged = () => document.dispatchEvent(new CustomEvent('lockschange'));
export function unlockAll() {
  meta.locks = [];
  locksChanged();
}
// After an edit: a slot with another bee in it isn't locked anymore.
export const dropLocks = (before, after) =>
  unlock([...before.keys()].filter((i) => sameKind(before[i]) !== sameKind(after[i])));
