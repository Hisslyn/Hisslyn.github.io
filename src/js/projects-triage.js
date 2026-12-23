// Heart models: pick a row in the table and see its mistakes among the 184 test patients.
(function () {
  const root = document.getElementById('triage');
  if (!root) return;
  const SICK = 102;
  const WELL = 82;
  const status = root.querySelector('[data-triage-status]');
  const say = (n, what) => n + ' ' + what;

  function fill(name, count) {
    const box = root.querySelector('[data-dots=' + name + ']');
    return Array.from({ length: count }, () => {
      const dot = document.createElement('span');
      dot.className = 'dot';
      box.append(dot);
      return dot;
    });
  }
  const sick = fill('sick', SICK);
  const well = fill('well', WELL);
  const mark = (dots, className, n) => dots.forEach((dot, i) => dot.classList.toggle(className, i >= dots.length - n));

  let last;
  function choose(model) {
    models.forEach(m => m.row.classList.toggle('is-on', m === model));
    mark(sick, 'dot--miss', model.missed);
    mark(well, 'dot--alarm', model.alarms);
    root.querySelector('[data-count=fn]').textContent = model.missed;
    root.querySelector('[data-count=fp]').textContent = model.alarms;
    if (last) {
      status.textContent = model.name + ': ' + say(model.missed, 'missed') + ', ' + say(model.alarms, 'false alarms') +
        '. ' + last.name + ' had ' + last.missed + ' and ' + last.alarms + '.';
    }
    last = model;
  }

  const models = Array.from(root.querySelectorAll('tbody tr'), row => {
    const head = row.cells[0];
    const model = { row, name: head.textContent, missed: +row.cells[1].textContent, alarms: +row.cells[2].textContent };
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'heart-model';
    radio.addEventListener('change', () => choose(model));
    label.append(radio, model.name);
    head.replaceChildren(label);
    row.addEventListener('click', e => { if (!label.contains(e.target)) radio.click(); });
    return model;
  });

  root.querySelector('.triage__dots').hidden = false;
  models[0].row.querySelector('input').checked = true;
  choose(models[0]);
}());
