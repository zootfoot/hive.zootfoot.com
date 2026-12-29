// The uploaded hive: reading a screenshot, reviewing it and editing it.
import { account } from './account/account.js';
import { comboItem, otherCombos, ruleSwitch } from './combo-item.js';
import { detectHiveInBrowser } from './detector.js';
import { renderEstimate } from './estimate.js';
import { Hive } from './hive.js';
import { dropLocks, lockedBees, lockOf, setLock } from './locks.js';
import { emptyHive, forgetHive, plannerReady, planHolds, profileChanged, showStale, syncWorkspace } from './plan.js';
import { goalScores, inferHiveGoal } from './solver.js';
import { beesOf, data, meta, statsView, swap } from './state.js';
import { renderHiveStats } from './stats-view.js';
import { matchCombos, swapComboIn, swapComboOut, takeStep } from './swaps.js';
import { $, EDIT_HINT, el, lockHiveSize, metrics, playstyle, setStatus, showEditing } from './ui.js';

// With more unsure slots than this the whole picture was hard to read, and a list of them doesn't help.
const MOST_CHECKS = 15;
function slotsToCheck({ low_confidence, layout }) {
  const unsure = (field) => layout.flatMap((b, i) => (b.unsure?.includes(field) ? [i] : []));
  const mutations = unsure('mutation');
  return new Set([
    ...low_confidence,
    ...unsure('bee'),
    ...unsure('gifted'),
    ...(mutations.length > MOST_CHECKS ? [] : mutations)
  ]);
}

function beeChip(parent, d, b, i) {
  const span = el(parent, 'span', 'inline-flex items-center gap-1.5');
  Hive.tile(span, b.bee, 'size-6 shrink-0 rounded');
  el(span, 'span', 'font-medium', b.bee);
  el(span, 'span', 'text-stone-500', Hive.where(i));
  return span;
}

function setScanEdit(on) {
  swap.edit = on;
  showEditing($('scanEdit'), on);
  $('scanPalette').hidden = !on;
  $('scanHint').hidden = !on;
  $('scanHint').textContent = EDIT_HINT;
}

// Load a scan or imported layout for review.
export async function setHive(layout, scanResult = null) {
  await plannerReady;
  const d = await data;
  // A grid adjustment is still the same upload. Keep any manual goal selection.
  if (!scanResult?.adjusted) {
    const inferred = inferHiveGoal(layout, meta.rows, d.bees);
    if (inferred && $('profile').value !== inferred) {
      $('profile').value = inferred;
      profileChanged();
    }
  }
  const hive = layout.map((b) => ({
    bee: b.bee,
    gifted: b.gifted !== false,
    mutation: b.mutation || null,
    ...(b.level && { level: b.level })
  }));
  const note = scanResult ? takeDetails(layout) : '';
  await openHive(hive, scanResult);
  if (note) setStatus(note);
}
// Puts the levels and beequips of a scan into the settings, and says so.
function takeDetails(layout) {
  const notes = [];
  const levels = layout.map((b) => b.level).filter(Boolean);
  if (levels.length > layout.length / 2) {
    $('level').value = Math.round(levels.reduce((a, b) => a + b) / levels.length);
    $('level').dispatchEvent(new Event('change', { bubbles: true }));
    notes.push('Bee level set to ' + $('level').value + '.');
  }
  const unread = (field) => layout.filter((b) => b.unsure?.includes(field)).length > MOST_CHECKS;
  if (!unread('beequip')) {
    const found = layout.map((b) => b.beequip).filter(Boolean);
    const added = account.addScanned(found, $('profile').value + '/' + playstyle.value);
    if (added) notes.push('Added ' + added + (added === 1 ? ' beequip' : ' beequips') + ' with typical stats.');
  }
  if (unread('mutation')) notes.push('Some mutations were hard to read, so check them.');
  return notes.join(' ');
}
// scanResult has no dataUrl when it comes from a save, because screenshots aren't kept.
export function openHive(hive, scanResult) {
  const screenshot = scanResult?.dataUrl;
  forgetHive();
  meta.working = null;
  // Older saves have every corrected slot marked as one to keep. Only locks do that here now.
  swap.hive = hive.map(({ editedFrom, ...b }) => b);
  swap.editing = null;
  swap.history = [];
  $('editor').hidden = true;
  setStatus('');
  $('uploadLabel').textContent = 'Upload new screenshot';
  $('compareScan').setAttribute('aria-pressed', 'false');
  $('dropHint').hidden = true;
  swap.scan = scanResult;
  if (screenshot) $('originalImage').src = screenshot;
  else $('originalImage').removeAttribute('src');
  $('corners').hidden = !screenshot;
  $('corners').open = false;
  $('clearHive').hidden = false;
  $('size').value = swap.hive.length;
  lockHiveSize(true);

  return review();
}

$('startHive').onclick = async () => {
  await plannerReady;
  const slot = { bee: null, gifted: false, mutation: null };
  const size = Math.min(50, Math.max(1, Math.round(+$('size').value) || 50));
  await openHive(
    Array.from({ length: size }, () => ({ ...slot })),
    null
  );
  setScanEdit(true);
  openEditor(0, null, false);
};

async function scan(dataUrl, corners = null) {
  $('rescan').disabled = true;
  setStatus('Loading the scanner…');
  try {
    const res = await detectHiveInBrowser(dataUrl, { corners, onProgress: setStatus });
    swap.scan = {
      adjusted: !!corners,
      dataUrl,
      corners: res.corners.map((p) => [...p]),
      centers: res.centers,
      check: slotsToCheck(res),
      guesses: res.layout.map((x) => x.top3 || []),
      img: await new Promise((ok) => {
        const im = new Image();
        im.onload = () => ok(im);
        im.src = dataUrl;
      })
    };
    $('corners').hidden = false;
    drawCorners();
    await setHive(res.layout, swap.scan);
  } catch (err) {
    console.error(err);
    const msg =
      err?.message && /too many|busy|scanner|classification failed/i.test(err.message)
        ? err.message
        : 'Could not read that screenshot. Try a clearer one that shows the whole hive.';
    setStatus(msg, true);
  } finally {
    $('rescan').disabled = false;
  }
}

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

function readImage(file) {
  if (!file || !file.type.startsWith('image/')) return setStatus('That file is not an image.', true);
  if (file.size > MAX_IMAGE_BYTES) return setStatus('Image is too large (20 MB max).', true);
  const reader = new FileReader();
  reader.onload = () => scan(reader.result);
  reader.readAsDataURL(file);
}
$('file').onchange = (e) => {
  readImage(e.target.files[0]);
  e.target.value = '';
};
const drop = $('drop');
drop.ondragover = (e) => {
  e.preventDefault();
  drop.classList.add('border-amber-400');
};
drop.ondragleave = () => drop.classList.remove('border-amber-400');
drop.ondrop = (e) => {
  e.preventDefault();
  drop.classList.remove('border-amber-400');
  readImage(e.dataTransfer.files[0]);
};
window.addEventListener('paste', (e) => {
  if ($('scanPanel').hidden || $('hivePanel').hidden) return;
  const item = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith('image/'));
  if (item) {
    e.preventDefault();
    readImage(item.getAsFile());
  }
});

// Corner adjustment canvas
function drawCorners() {
  const s = swap.scan,
    cv = $('scanCanvas');
  if (!s) return;
  const W = s.img.naturalWidth,
    H = s.img.naturalHeight,
    k = Math.max(1, Math.max(W, H) / 600);
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.drawImage(s.img, 0, 0);
  ctx.lineWidth = 3 * k;
  ctx.strokeStyle = '#fbbf24';
  ctx.beginPath();
  s.corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.stroke();
  for (const [x, y] of s.corners) {
    ctx.beginPath();
    ctx.arc(x, y, 10 * k, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
  }
}
let dragging = -1;
const canvasPoint = (e) => {
  const cv = $('scanCanvas'),
    r = cv.getBoundingClientRect();
  return [((e.clientX - r.left) * cv.width) / r.width, ((e.clientY - r.top) * cv.height) / r.height];
};
$('scanCanvas').onpointerdown = (e) => {
  if (!swap.scan) return;
  const [x, y] = canvasPoint(e),
    cv = $('scanCanvas');
  const reach = Math.max(24, Math.max(cv.width, cv.height) * 0.045);
  dragging = swap.scan.corners.findIndex(([cx, cy]) => Math.hypot(x - cx, y - cy) < reach);
  if (dragging >= 0) cv.setPointerCapture(e.pointerId);
};
$('scanCanvas').onpointermove = (e) => {
  if (dragging < 0) return;
  const [x, y] = canvasPoint(e),
    cv = $('scanCanvas');
  swap.scan.corners[dragging] = [Math.max(0, Math.min(cv.width, x)), Math.max(0, Math.min(cv.height, y))];
  drawCorners();
};
$('scanCanvas').onpointerup = $('scanCanvas').onpointercancel = () => {
  dragging = -1;
};
$('rescan').onclick = () => swap.scan && scan(swap.scan.dataUrl, swap.scan.corners);

export function review() {
  swap.planned = false;
  statsView.source = 'yours';
  syncWorkspace(true);
  return render();
}
$('clearHive').onclick = () => {
  swap.hive = swap.scan = swap.editing = null;
  swap.history = [];
  setScanEdit(false);
  swap.planned = false;
  $('file').value = '';
  $('uploadLabel').textContent = 'Upload hive screenshot';
  $('dropHint').hidden = false;
  for (const id of ['clearHive', 'editor', 'corners', 'checkList']) $(id).hidden = true;
  $('originalImage').removeAttribute('src');
  $('hive').replaceChildren();
  $('checkSlots').replaceChildren();
  setStatus('');
  $('size').value = 50;
  lockHiveSize(false);
  statsView.source = 'meta';
  emptyHive();
};

// Slot editor. On a phone it is far above the bee palette, so using the palette doesn't scroll to it.
export async function openEditor(i, e, scroll = true) {
  if (e?.shiftKey && swap.editing != null && swap.editing !== i) return swapSlots(swap.editing, i);
  const d = await data;
  swap.editing = i;
  $('editor').hidden = false;
  $('editorTitle').textContent = 'Slot ' + Hive.where(i);
  const b = swap.hive[i];
  $('editBee').value = b.bee || '';
  $('editGifted').checked = b.gifted || !b.bee;
  $('editMutation').value = b.mutation || '';
  const guesses = $('guesses');
  guesses.replaceChildren();
  for (const g of swap.scan?.guesses[i] || []) {
    if (!d.bees[g.bee]) continue;
    const btn = el(guesses, 'button', 'btn py-1', g.bee + ' ' + Math.round(g.prob * 100) + '%');
    btn.type = 'button';
    btn.onclick = () => {
      $('editBee').value = g.bee;
      saveEdit();
    };
  }
  await render();
  Hive.focus($('hive'), [i]);
  // Drawing the hive again drops the keyboard focus.
  if (e?.type === 'keydown') $('editBee').focus({ preventScroll: true });
  if (scroll) $('editor').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
// Edits to a plan were for the hive as it was, unless it only came closer to that plan.
function forgetEdits() {
  if (swap.planned && meta.build && planHolds()) return;
  meta.working = null;
  if (meta.parked) meta.parked = { ...meta.parked, working: null };
}
// Every edit to the uploaded hive goes through here so it can be undone.
function changeHive(edit, step = false) {
  const { hive, scan } = swap;
  swap.history.push({ hive, check: new Set(scan?.check), guesses: [...(scan?.guesses || [])], step });
  swap.hive = structuredClone(hive);
  edit(swap.hive);
  forgetEdits();
  dropLocks(hive, swap.hive);
  return render();
}
export function setSlot(i, { bee, gifted, mutation }, step) {
  changeHive((hive) => {
    const { level } = hive[i]; // a bee changed with jelly keeps its level
    hive[i] = bee ? { bee, gifted, mutation, ...(level && { level }) } : { bee: null, gifted: false, mutation: null };
    swap.scan?.check.delete(i);
  }, step);
}
export function swapSlots(i, j, step) {
  changeHive((hive) => {
    [hive[i], hive[j]] = [hive[j], hive[i]];
    if (!swap.scan) return;
    const { check, guesses } = swap.scan;
    [guesses[i], guesses[j]] = [guesses[j], guesses[i]];
    const [a, b] = [check.delete(i), check.delete(j)];
    if (a) check.add(j);
    if (b) check.add(i);
  }, step);
  if (swap.editing != null) openEditor(j);
}
// Does a step of the plan to the uploaded hive, and gives the steps that are left.
export function doStep(steps, step) {
  swap.editing = null;
  const { hive, steps: left } = takeStep(swap.hive, steps, step);
  if (step.swap) swapSlots(step.index, step.other, true);
  else setSlot(step.index, hive[step.index], true);
  return left;
}
function saveEdit() {
  setSlot(swap.editing, {
    bee: $('editBee').value || null,
    gifted: $('editGifted').checked,
    mutation: $('editMutation').value || null
  });
}
$('editBee').onchange = $('editGifted').onchange = $('editMutation').onchange = saveEdit;
$('editLock').onchange = () => setLock(swap.hive, swap.editing, $('editLock').value);
document.addEventListener('lockschange', () => {
  if (!$('swapView').hidden) render();
});
function closeEditor() {
  swap.editing = null;
  $('editor').hidden = true;
  render();
}
$('editorClose').onclick = closeEditor;
$('scanEdit').onclick = () => {
  setScanEdit(!swap.edit);
  closeEditor();
};
export function undoHive() {
  const { hive, check, guesses } = swap.history.pop();
  dropLocks(swap.hive, hive);
  swap.hive = hive;
  forgetEdits();
  if (swap.scan) Object.assign(swap.scan, { check, guesses });
  closeEditor();
}
$('scanUndo').onclick = undoHive;

data
  .then((d) => {
    $('editBee').add(new Option('Empty', ''));
    for (const bee of Object.keys(d.bees).sort()) $('editBee').add(new Option(bee, bee));
    $('editMutation').add(new Option('None', ''));
    for (const m of new Set(d.combos.map((c) => c.mutation).filter(Boolean))) $('editMutation').add(new Option(m, m));
  })
  .catch((err) => setStatus(err.message, true));

async function render() {
  const d = await data;
  if (!swap.hive) return;
  const active = matchCombos(swap.hive, d.combos);
  const svg = $('hive');
  const marks = {};
  for (const i of swap.scan?.check || []) marks[i] = '?';
  Hive.renderHive(svg, swap.hive, {
    active,
    marks,
    level: statsView.level,
    locked: lockedBees(swap.hive),
    outlines: $('scanOutlines').getAttribute('aria-pressed') === 'true',
    onPick: openEditor
  });
  if (swap.editing != null) {
    Hive.focus(svg, [swap.editing]);
    $('editLock').value = lockOf(swap.hive, swap.editing);
    $('editLock').disabled = !swap.hive[swap.editing].bee;
  }

  // Slots to check
  const check = [...(swap.scan?.check || [])];
  $('checkList').hidden = !check.length;
  const slots = $('checkSlots');
  slots.replaceChildren();
  for (const i of check) {
    const b = el(slots, 'button', 'btn py-1');
    b.type = 'button';
    beeChip(b, d, swap.hive[i], i);
    b.onclick = () => {
      syncWorkspace(true);
      openEditor(i);
    };
  }

  const combos = $('combos');
  combos.replaceChildren();
  const weights = goalScores(d.scores, $('profile').value, playstyle.value).combos;
  for (const c of active) {
    const li = comboItem(combos, d, c, () => Hive.focus(svg, c.cells, [c.id]));
    const head = li.querySelector('div > div');
    const rm = el(head, 'button', 'btn ml-auto py-0.5 text-xs', 'Remove');
    rm.type = 'button';
    rm.onclick = (e) => {
      e.stopPropagation();
      const res = swapComboOut(swap.hive, d.combos, c.id, weights);
      if (res) changeHive((hive) => hive.splice(0, hive.length, ...res.layout));
    };
    ruleSwitch(li, c, true);
  }
  otherCombos(combos, d, {
    layout: swap.hive,
    active,
    weights,
    title: 'Possible with your roster',
    view: swap,
    async place({ id }, ready) {
      const res = swapComboIn(swap.hive, d.combos, id, weights, !ready);
      if (!res) return;
      await changeHive((hive) => hive.splice(0, hive.length, ...res.layout));
      const placed = res.active.find((x) => x.id === id);
      if (placed) Hive.focus(svg, placed.cells, [placed.id]);
    }
  });
  $('scanUndo').hidden = !swap.history.length;
  showStale();
  $('compareScan').hidden = !swap.scan?.dataUrl;
  $('originalImage').hidden = $('compareScan').hidden || $('compareScan').getAttribute('aria-pressed') !== 'true';
  $('comboTitle').hidden = combos.hidden = !combos.children.length;
  const bees = beesOf(swap.hive).length;
  metrics($('swapMetrics'), [
    ['Bees', bees < swap.hive.length ? bees + '/' + swap.hive.length : bees],
    ['Combos', active.length],
    ['To review', check.length]
  ]);
  renderEstimate();
  renderHiveStats();
}
for (const id of ['scanOutlines', 'compareScan']) {
  $(id).onclick = () => {
    $(id).setAttribute('aria-pressed', String($(id).getAttribute('aria-pressed') !== 'true'));
    render();
  };
}
$('level').onchange = () => {
  statsView.level = Math.min(25, Math.max(1, Math.round(+$('level').value || 20)));
  $('level').value = statsView.level;
  if (swap.hive) {
    // One level for all of them, so the levels read from the screenshot no longer hold.
    swap.hive = swap.hive.map(({ level, ...b }) => b);
    return render();
  }
  renderEstimate();
  renderHiveStats();
};

$('showOriginal').onclick = () => {
  syncWorkspace(true);
  render();
  $('originalShown').focus();
};
