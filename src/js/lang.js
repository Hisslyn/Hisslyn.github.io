// Shared by translate.html and submitted-translate.html.
// Text comes from data/<lang>.json: every [data-i18n] element shows the string with that key.
(function () {
  const LANGS = ['en', 'ru', 'hy'];
  const STORAGE_KEY = 'translateLang'; // for this tab, so the confirmation page opens in the same language
  const prices = { document: 1, website: 2, subtitles: 3, certified: 5, interpretation: 10, other: 0 };

  const main = document.querySelector('main');
  const buttons = document.querySelectorAll('.languages button');
  const form = document.getElementById('request-form');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let totalText = 'Your total price is: $';
  let removeText = 'Remove';
  let wanted = 'en';

  function showLanguage(lang, text) {
    main.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach(el => {
      if (text[el.dataset.i18n]) el.textContent = text[el.dataset.i18n];
    });
    document.querySelectorAll('option').forEach(option => {
      const price = prices[option.value];
      option.textContent = text.services[option.value] + (price ? ` – $${price}` : '');
    });
    buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    totalText = text.totalPrice;
    removeText = text.removeRequest;
    if (form) updateTotal();
  }

  async function setLanguage(lang) {
    if (!LANGS.includes(lang)) return;
    wanted = lang;
    const res = await fetch(`../../data/${lang}.json`);
    if (!res.ok) return;
    const text = await res.json();
    if (wanted !== lang) return; // another language was picked while this one loaded
    sessionStorage.setItem(STORAGE_KEY, lang);
    if (document.startViewTransition && !calm.matches) document.startViewTransition(() => showLanguage(lang, text));
    else showLanguage(lang, text);
  }

  buttons.forEach(b => b.addEventListener('click', () => setLanguage(b.dataset.lang)));
  const saved = sessionStorage.getItem(STORAGE_KEY);
  if (saved && saved !== 'en') setLanguage(saved);

  if (!form) return;

  /* ---------- requests and total ---------- */

  const container = document.getElementById('requests-container');
  const addButton = document.getElementById('add-request');
  const lines = document.getElementById('order-lines');
  const email = document.getElementById('email');
  let requestCounter = 1;

  function updateTotal() {
    let total = 0;
    lines.textContent = '';
    container.querySelectorAll('select[name="service[]"]').forEach(select => {
      total += prices[select.value] || 0;
      const line = document.createElement('li');
      line.textContent = select.selectedOptions[0].textContent;
      lines.append(line);
    });
    document.getElementById('total-price').textContent = totalText + total;
  }

  function renumber() {
    container.querySelectorAll('.request-number').forEach((el, i) => { el.textContent = i + 1; });
    updateTotal();
  }

  function addRequest() {
    const id = ++requestCounter;
    const block = container.querySelector('.request-block').cloneNode(true);
    const select = block.querySelector('select');
    const textarea = block.querySelector('textarea');
    const error = block.querySelector('.field-error');

    select.id = `service-${id}`;
    textarea.id = `description-${id}`;
    error.id = `description-error-${id}`;
    block.querySelector('[data-i18n="labelService"]').htmlFor = select.id;
    block.querySelector('[data-i18n="labelDescription"]').htmlFor = textarea.id;
    textarea.setAttribute('aria-describedby', error.id);
    textarea.value = '';
    select.selectedIndex = 0;
    showError(textarea, false);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'request-remove';
    remove.dataset.i18n = 'removeRequest';
    remove.textContent = removeText;
    block.append(remove);

    container.append(block);
    renumber();
    select.focus();
  }

  container.addEventListener('click', e => {
    if (!e.target.matches('.request-remove')) return;
    e.target.closest('.request-block').remove();
    renumber();
    addButton.focus();
  });
  container.addEventListener('change', updateTotal);
  addButton.addEventListener('click', addRequest);
  addButton.hidden = false;

  /* ---------- checks before sending ---------- */

  function showError(field, wrong) {
    field.closest('.field').querySelector('.field-error').hidden = !wrong;
    if (wrong) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }

  const isWrong = field => !field.value.trim() || !field.validity.valid;

  form.noValidate = true; // the translated messages replace the browser's own
  form.addEventListener('input', e => {
    if (e.target.hasAttribute('aria-invalid')) showError(e.target, isWrong(e.target));
  });
  form.addEventListener('submit', e => {
    const fields = [...container.querySelectorAll('textarea'), email];
    fields.forEach(field => showError(field, isWrong(field)));
    const first = fields.find(isWrong);
    if (!first) return;
    e.preventDefault();
    first.focus();
  });
  updateTotal(); // browsers can restore an earlier choice on reload
}());
