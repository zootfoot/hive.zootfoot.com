// Editing a hive by hand: dragging bees to swap them, and the bee palette.
import { Hive } from './hive.js';
import { change, pick, swapPlanSlots } from './plan.js';
import { data, meta, swap } from './state.js';
import { $, el } from './ui.js';
import { openEditor, setSlot, swapSlots } from './your-hive.js';

// Drag one bee onto another to swap them while the hive is being edited.
function mountSwapDrag(board, isEditing, onSwap) {
  let drag = null,
    blockClick = false;
  const slotAt = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest('#' + board.id + ' .slot');
  function finish() {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.ghost) setTimeout(() => (blockClick = false), 0);
    d.origin.classList.remove('origin');
    d.target?.classList.remove('destination');
    d.ghost?.remove();
    if (board.hasPointerCapture(d.id)) board.releasePointerCapture(d.id);
  }
  document.addEventListener('metachange', finish);
  board.addEventListener('dragstart', (e) => e.preventDefault());
  board.addEventListener(
    'click',
    (e) => {
      if (blockClick) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true
  );
  board.addEventListener('pointerdown', (e) => {
    blockClick = false;
    const origin = e.target.closest('.slot');
    if (!origin || !isEditing() || drag || e.button !== 0 || !e.isPrimary) return;
    drag = { origin, id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  board.addEventListener('pointermove', (e) => {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      board.setPointerCapture(d.id);
      blockClick = true;
      const rect = d.origin.getBoundingClientRect();
      const ghost = board.cloneNode(false);
      ghost.id = 'movingBee';
      ghost.setAttribute('class', '');
      ghost.setAttribute('viewBox', '-53 -47 106 94');
      ghost.style.width = rect.width * 1.15 + 'px';
      const g = d.origin.cloneNode(true);
      g.removeAttribute('transform');
      g.removeAttribute('tabindex');
      ghost.append(g);
      document.body.append(ghost);
      d.ghost = ghost;
      d.origin.classList.add('origin');
      Hive.focus(board);
    }
    d.ghost.style.left = e.clientX + 'px';
    d.ghost.style.top = e.clientY + 'px';
    d.target?.classList.remove('destination');
    d.target = slotAt(e);
    if (d.target !== d.origin) d.target?.classList.add('destination');
  });
  window.addEventListener('pointerup', (e) => {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    const target = slotAt(e);
    finish();
    if (!d.ghost) return;
    if (!target || target === d.origin) return;
    onSwap(+d.origin.dataset.i, +target.dataset.i);
  });
  for (const type of ['pointercancel', 'blur']) window.addEventListener(type, finish);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') finish();
  });
}
mountSwapDrag($('metaHive'), () => meta.mode === 'edit', swapPlanSlots);
mountSwapDrag($('hive'), () => swap.edit, swapSlots);

// Bee palette grouped by rarity like the in-game bee grid: drag a bee onto a slot, or click it to fill the selected slot.
data.then((d) => {
  const mutations = [...new Set(d.combos.map((c) => c.mutation).filter(Boolean))].sort();

  function mountPalette(container, board, selectedSlot, place) {
    const bar = el(container, 'div', 'mb-3 flex items-center gap-3');
    const mutation = el(bar, 'select', 'input mt-0 min-w-0 flex-1 py-1.5 text-xs');
    mutation.setAttribute('aria-label', 'Mutation for placed bees');
    mutation.add(new Option('No mutation', ''));
    for (const m of mutations) mutation.add(new Option(m, m));
    const giftLabel = el(bar, 'label', 'flex items-center gap-1.5 text-xs text-stone-300');
    const gifted = el(giftLabel, 'input', 'size-4 accent-amber-400');
    gifted.type = 'checkbox';
    gifted.checked = true;
    giftLabel.append('Gifted');

    let held = null;
    const put = (i, bee) => place(i, { bee, gifted: gifted.checked, mutation: mutation.value || null });
    const slotAt = (e) => {
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.slot');
      return hit && board.contains(hit) ? hit : null;
    };
    const drop = () => {
      held?.target?.classList.remove('destination');
      held?.ghost.remove();
      held = null;
    };
    const follow = (e) => {
      held.ghost.style.left = e.clientX + 'px';
      held.ghost.style.top = e.clientY + 'px';
      held.target?.classList.remove('destination');
      held.target = slotAt(e);
      held.target?.classList.add('destination');
    };
    window.addEventListener('pointermove', (e) => {
      if (held && e.pointerId === held.id) follow(e);
    });
    window.addEventListener('pointerup', (e) => {
      if (!held || e.pointerId !== held.id) return;
      const { bee } = held,
        target = slotAt(e);
      drop();
      if (target) put(+target.dataset.i, bee);
    });
    for (const type of ['pointercancel', 'blur']) window.addEventListener(type, drop);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') drop();
    });

    // The palette starts hidden, so its pictures wait until it is first shown.
    new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      for (const rarity of ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Event']) {
        el(container, 'div', 'mb-1 mt-2 text-sm font-semibold', rarity === 'Common' ? 'Basic' : rarity);
        const row = el(container, 'div', 'flex flex-wrap gap-1.5');
        for (const bee of Object.keys(d.bees).sort()) {
          if (d.bees[bee].rarity !== rarity) continue;
          const button = el(
            row,
            'button',
            'size-11 cursor-grab select-none overflow-hidden rounded-lg ring-1 ring-white/15 hover:ring-2 hover:ring-amber-400 focus-visible:outline-2 focus-visible:outline-amber-400'
          );
          button.type = 'button';
          button.title = bee + ' Bee';
          Hive.tile(button, bee, 'pointer-events-none size-full');
          button.onclick = () => {
            const i = selectedSlot();
            if (i != null) put(i, bee);
          };
          button.onpointerdown = (e) => {
            // Touch keeps scrolling the page; tap a slot, then a bee.
            if (e.button !== 0 || !e.isPrimary || e.pointerType === 'touch') return;
            e.preventDefault();
            const ghost = Hive.tile(document.body, bee, 'size-12 rounded-lg');
            ghost.id = 'movingBee';
            held = { id: e.pointerId, bee, ghost, target: null };
            follow(e);
          };
        }
      }
    }).observe(container);
  }

  mountPalette(
    $('metaPalette'),
    $('metaHive'),
    () => meta.editing,
    async (i, spec) => {
      await change((layout) => {
        layout[i] = { ...layout[i], editedFrom: layout[i].editedFrom || layout[i].bee, ...spec };
      });
      pick(i);
    }
  );
  mountPalette(
    $('scanPalette'),
    $('hive'),
    () => swap.editing,
    (i, spec) => {
      const wasEmpty = !swap.hive[i].bee;
      setSlot(i, spec);
      if (swap.editing == null) return;
      // Move on to the next empty slot, so a hive can be filled by clicking one bee after another.
      const next = wasEmpty ? swap.hive.findIndex((b, j) => j > i && !b.bee) : -1;
      openEditor(next < 0 ? i : next, null, false);
    }
  );
});
