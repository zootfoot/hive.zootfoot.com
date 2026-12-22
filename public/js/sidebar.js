// Icons and +/- steppers for the sidebar.
import { data } from './state.js';
import { $ } from './ui.js';

data.then(({ art }) => {
  let nextId = 0;
  const accountBox = $('accountBox');
  const icons = {
    Equipment: 'img/items/demon-mask.png',
    Amulets: 'img/items/supreme-star-amulet.png',
    Beequips: 'img/beequip.png',
    Badges: 'img/honey-grandmaster.webp',
    Alts: art.Fuzzy,
    'Digital Bee': art.Digital,
    Blooms: 'img/bloom.webp',
    'Apply an endgame preset': art['Candy Ring']
  };
  function decorate() {
    for (const summary of accountBox.querySelectorAll('summary:not([data-icon])')) {
      summary.dataset.icon = 'true';
      const name = summary.textContent;
      if (icons[name]) summary.prepend(Object.assign(document.createElement('img'), { src: icons[name], alt: '' }));
      else
        summary.insertAdjacentHTML(
          'afterbegin',
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 6h18M3 12h18M3 18h18"/><g fill="#19191b"><circle cx="8" cy="6" r="2.5"/><circle cx="16" cy="12" r="2.5"/><circle cx="10" cy="18" r="2.5"/></g></svg>'
        );
    }
    for (const input of document.querySelectorAll('.rail input[type=number]')) {
      if (
        input.closest('.stepper') ||
        !input.closest('label') ||
        input.closest('#tuning') ||
        input.closest('#scanPanel') ||
        input.disabled
      )
        continue;
      const label = input.closest('label'),
        name = label.textContent.trim(),
        box = document.createElement('span');
      // Keep the input label separate from the stepper buttons.
      const row = document.createElement('div');
      row.className = label.className;
      label.before(row);
      row.append(label);
      label.className = 'flex items-center';
      label.htmlFor = input.id ||= 'number-' + ++nextId;
      row.append(input);
      input.setAttribute('aria-label', name);
      box.className = 'stepper';
      input.before(box);
      box.append(input);
      for (const sign of [-1, 1]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = sign > 0 ? '+' : '−';
        b.setAttribute('aria-label', (sign > 0 ? 'Increase ' : 'Decrease ') + name);
        b.onclick = (e) => {
          e.preventDefault();
          const max = input.max ? Number(input.max) : Infinity;
          const delta = input.id === 'budget' ? 25 : 1;
          if (input.placeholder === 'Unlimited' && input.value === '')
            input.value = sign === 1 ? 1 : Math.max(0, Number($('size').value) - 1);
          else if (input.placeholder === 'Unlimited' && +input.value >= Number($('size').value) && sign === 1)
            input.value = '';
          else input.value = Math.min(max, Math.max(Number(input.min) || 0, (+input.value || 0) + sign * delta));
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        };
        if (sign < 0) box.prepend(b);
        else box.append(b);
      }
    }
  }
  decorate();
  new MutationObserver(decorate).observe($('account'), { childList: true, subtree: true });
});
