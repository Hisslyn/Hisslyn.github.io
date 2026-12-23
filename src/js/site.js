// Shared behaviour for every page: the full-page menu and its keyboard shortcut.
(function () {
  var menu = document.getElementById('menu');
  var opener = document.querySelector('[data-menu-open]');
  if (!menu || !menu.showModal || !opener) return; // the link then jumps to the footer site map

  var filter = document.getElementById('menu-filter');
  var empty = menu.querySelector('.menu__empty');
  var items = Array.prototype.slice.call(menu.querySelectorAll('.menu__list li'));

  opener.setAttribute('role', 'button');
  opener.setAttribute('aria-haspopup', 'dialog');

  function visibleLinks() {
    return items.filter(function (li) { return !li.hidden; }).map(function (li) { return li.firstElementChild; });
  }

  function applyFilter() {
    var q = filter.value.trim().toLowerCase();
    items.forEach(function (li) { li.hidden = li.textContent.toLowerCase().indexOf(q) === -1; });
    empty.hidden = visibleLinks().length > 0;
  }

  function open() {
    if (menu.open) return;
    filter.value = '';
    applyFilter();
    menu.showModal();
    // On touch screens, focusing the field would cover the list with a keyboard.
    if (matchMedia('(pointer: fine)').matches) filter.focus();
  }

  opener.addEventListener('click', function (e) { e.preventDefault(); open(); });
  opener.addEventListener('keydown', function (e) {
    if (e.key === ' ') { e.preventDefault(); open(); }
  });
  menu.querySelector('[data-menu-close]').addEventListener('click', function () { menu.close(); });
  menu.addEventListener('click', function (e) { if (e.target === menu) menu.close(); });
  filter.addEventListener('input', applyFilter);

  menu.addEventListener('keydown', function (e) {
    var links = visibleLinks();
    var at = links.indexOf(document.activeElement);
    if (e.key === 'Enter' && document.activeElement === filter && links[0]) {
      e.preventDefault();
      links[0].click();
    } else if (e.key === 'ArrowDown' && links.length) {
      e.preventDefault();
      links[(at + 1) % links.length].focus();
    } else if (e.key === 'ArrowUp' && links.length) {
      e.preventDefault();
      if (at <= 0) filter.focus(); else links[at - 1].focus();
    }
  });

  document.addEventListener('keydown', function (e) {
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    var slash = e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey;
    var cmdK = e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey);
    if (slash || cmdK) { e.preventDefault(); open(); }
  });
}());
