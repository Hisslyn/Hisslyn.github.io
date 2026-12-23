(function () {
  var STORAGE_KEY = 'promoDrawerOpen';
  var drawer = document.getElementById('promo-drawer');
  var toggle = document.getElementById('drawer-toggle');

  if (!drawer || !toggle) return;

  // The promo animation is the heaviest file on the page, so it is fetched only when the drawer
  // is open or about to be opened (pointer over, or keyboard focus on, the toggle).
  function loadImage() {
    var img = drawer.querySelector('img[data-src]');
    if (!img) return;
    img.src = img.getAttribute('data-src');
    img.removeAttribute('data-src');
  }

  function applyState(open, animate) {
    if (!animate) {
      drawer.classList.add('drawer--no-transition');
    }
    if (open) {
      loadImage();
      drawer.setAttribute('data-open', 'true');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-label', 'Close promo panel');
      toggle.textContent = '<';
    } else {
      drawer.removeAttribute('data-open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open promo panel');
      toggle.textContent = '>';
    }
    if (!animate) {
      drawer.getBoundingClientRect();
      drawer.classList.remove('drawer--no-transition');
    }
  }

  var isOpen = localStorage.getItem(STORAGE_KEY) === 'true';
  applyState(isOpen, false);

  toggle.addEventListener('pointerenter', loadImage);
  toggle.addEventListener('focus', loadImage);
  toggle.addEventListener('click', function () {
    isOpen = !isOpen;
    localStorage.setItem(STORAGE_KEY, isOpen ? 'true' : 'false');
    applyState(isOpen, true);
    if (!isOpen) {
      toggle.focus();
    }
  });
}());
