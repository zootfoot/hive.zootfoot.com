// Autosave, and the menu for switching between saves.
// The page always starts from the open save, so switching to another one just reloads it.
import { account } from './account/account.js';
import { emptyHive, plannerReady, planState, restorePlan } from './plan.js';
import { blankSave, isSave, newName, readLayout, readSave } from './saves.js';
import { changed, custom, data, meta, saves, swap } from './state.js';
import { $, download, el, formState, setStatus } from './ui.js';
import { openHive, setHive } from './your-hive.js';

const MAX_JSON_BYTES = 1024 * 1024;
const FULL =
  'Could not save in this browser. Its storage may be full or blocked. Export this hive to keep it, or delete one you no longer need.';
let { name } = saves.save;
// Saving starts once the page shows the open save, and stops for good when the page is about to reload.
let saving = false;
let timer;

const current = () =>
  saving
    ? {
        ...saves.save,
        name,
        hive: swap.hive,
        review: swap.scan && { check: [...swap.scan.check], guesses: swap.scan.guesses },
        account: account.state,
        settings: { form: formState(), custom: { ...custom, tuning: meta.assume } },
        plan: planState(),
        parked: meta.parked,
        locks: meta.locks,
        picks: meta.picks
      }
    : { ...saves.save, name };

function saveNow() {
  clearTimeout(timer);
  if (!saving) return true;
  const ok = saves.write(current());
  $('saveError').textContent = ok ? '' : FULL;
  return ok;
}
function saveSoon() {
  clearTimeout(timer);
  timer = setTimeout(saveNow, 300);
}
for (const type of ['hivechange', 'change']) document.addEventListener(type, saveSoon);
document.addEventListener('visibilitychange', () => document.hidden && saveNow());
window.addEventListener('pagehide', saveNow);

function reload() {
  saving = false;
  location.reload();
}
// Another tab changed or deleted this save. Show its version instead of overwriting it.
window.addEventListener('storage', (e) => {
  if (saves.key && (e.key === saves.key || e.key === null)) reload();
});

async function restore() {
  await plannerReady;
  if (!meta.rows.length) return; // The site data didn't load, and the page already says so.
  const { bees } = await data;
  try {
    const { hive, review, plan, parked, picks, ...read } = readSave(saves.save, bees);
    // Combos used to be locked in their slots. Now they are set to Always, unless the user has since chosen Never.
    const locks = read.locks.filter((lock) => !lock.combo);
    for (const { combo } of read.locks)
      if (combo && ![...custom.always, ...custom.never].includes(combo)) custom.always.push(combo);
    const showHive = async () => {
      if (hive) await openHive(hive, review && { ...review, check: new Set(review.check) });
      Object.assign(meta, { parked, locks, picks }); // opening a hive clears these
    };
    await showHive();
    try {
      if (plan) await restorePlan(plan);
    } catch (err) {
      // The hive is fine without its plan, which Optimize can make again.
      console.error(err);
      emptyHive();
      await showHive();
    }
  } catch (err) {
    console.error(err);
    return setStatus('This hive could not be opened, so changes to it are not saved. Export or delete it.', true);
  }
  saving = true;
  changed();
}
// The page now shows the real thing, or an error, so end the skeleton.
restore().finally(() => delete document.documentElement.dataset.load);

// Menu
const menu = $('saveMenu');
const showName = () => ($('saveName').textContent = name);

function open(id) {
  if (!saveNow()) return menu.hidePopover();
  saves.activate(id);
  reload();
}
function create(save) {
  const id = saveNow() && saves.add(save);
  if (id) return open(id);
  $('saveError').textContent = FULL;
  menu.hidePopover();
}

menu.addEventListener('beforetoggle', (e) => {
  if (e.newState !== 'open') return;
  saveNow();
  const box = $('saveButton').getBoundingClientRect();
  menu.style.left = box.left + scrollX + 'px';
  menu.style.top = box.bottom + scrollY + 8 + 'px';
  menu.style.width = box.width + 'px';
  $('saveTitle').value = name;
  $('deleteSave').textContent = 'Delete';
  const list = $('saveList');
  list.replaceChildren();
  for (const save of saves.list()) {
    const b = el(list, 'button', '', save.id === saves.id ? name : save.name);
    b.type = 'button';
    if (save.id === saves.id) b.setAttribute('aria-current', 'true');
    b.onclick = () => (save.id === saves.id ? menu.hidePopover() : open(save.id));
  }
});
$('saveTitle').oninput = () => {
  name = $('saveTitle').value.trim() || saves.save.name;
  showName();
  const row = $('saveList').querySelector('[aria-current]');
  if (row) row.textContent = name;
  saveSoon();
};
$('saveTitle').onkeydown = (e) => {
  if (e.key === 'Enter') menu.hidePopover();
};
$('newSave').onclick = () => {
  const save = blankSave(newName(saves.list().map((s) => s.name)));
  save.settings.form.view = formState().view;
  create(save);
};
$('copySave').onclick = () => create({ ...current(), name: name.slice(0, 35) + ' copy' });
$('exportSave').onclick = () => download(name, current());
$('deleteSave').onclick = () => {
  const button = $('deleteSave');
  if (button.textContent === 'Delete') return (button.textContent = 'Delete for good?');
  saves.remove();
  reload();
};

// A full save is added next to the others. A file with only bees replaces the hive in this one.
$('jsonFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  menu.hidePopover();
  if (!file) return;
  if (file.size > MAX_JSON_BYTES) return setStatus('JSON file is too large (1 MB max).', true);
  const { bees } = await data;
  let raw;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    return setStatus('That file is not JSON.', true);
  }
  try {
    if (isSave(raw)) create(readSave(raw, bees));
    else await setHive(readLayout(raw, bees));
  } catch (err) {
    setStatus(err.message, true);
  }
};
showName();
