// Chess page: draws the board, takes moves from mouse, touch and keyboard, and asks the worker for replies.
(function () {
  'use strict';

  var E = window.ChessEngine;
  var KEY = 'chessGame';
  var PIECES = '../../assets/pieces/';
  var NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
  var WORTH = [0, 1, 3, 3, 5, 9, 0];
  var LEVELS = [
    'Looks one move ahead. Now and then it plays a bad move on purpose.',
    'Looks a move and a half ahead, and never plays a bad move on purpose.',
    'Thinks for up to two seconds and looks as far ahead as it can.'
  ];
  var ENDINGS = {
    stalemate: 'Stalemate. Nobody wins.',
    material: 'Draw. Not enough pieces left to win.',
    repetition: 'Draw. Same position three times.',
    fifty: 'Draw. Fifty moves without a capture or a pawn move.'
  };

  var HELP = matchMedia('(pointer: coarse)').matches
    ? 'Tap a piece, then a square. Or drag it.'
    : 'Click a piece and then a square, or drag it. Arrow keys and Enter work too.';

  function $(id) { return document.getElementById(id); }
  function make(tag, className) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    return el;
  }
  function image(code) { return PIECES + (code & 8 ? 'b' : 'w') + ' pnbrqk'[code & 7] + '.svg'; }
  function calm() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }

  var table = $('table'), board = $('board'), layer = $('pieces'), dialog = $('promotion');
  var levels = Array.prototype.slice.call(document.querySelectorAll('input[name="level"]'));

  var pos, game, sans;     // game: what gets saved. sans: the same moves in chess notation.
  var previous = null;     // the game a new one replaced, so Undo can bring it back
  var level = 0;
  var over = null;         // the result, once there is one
  var picked = -1;         // square of the piece in hand
  var targets = [];        // legal moves for that piece
  var held = null;         // a drag in progress
  var men = [];            // { el, img, code, sq } for every piece on the board
  var focusAt = 52;        // index of the one square in the tab order
  var worker = null, request = 0, thinking = false, remark = null;

  /* ---------- squares: cells keep their place on screen, and flipping changes which square they show ---------- */

  var cells = [];
  for (var r = 0; r < 8; r++) {
    var row = make('div', 'board__row');
    row.setAttribute('role', 'row');
    for (var c = 0; c < 8; c++) {
      var cell = make('div', 'square' + ((r + c) % 2 ? ' square--dark' : ''));
      cell.setAttribute('role', 'gridcell');
      row.appendChild(cell);
      cells.push(cell);
    }
    board.appendChild(row);
  }

  function indexOf(sq) {
    var i = (7 - (sq >> 4)) * 8 + (sq & 7);
    return game.flipped ? 63 - i : i;
  }
  function squareAt(i) {
    if (game.flipped) i = 63 - i;
    return (7 - (i >> 3)) * 16 + (i & 7);
  }
  function cellOf(sq) { return cells[indexOf(sq)]; }
  function mine(sq) { return pos.board[sq] && pos.board[sq] >> 3 === game.colour; }
  function myTurn() { return !over && pos.turn === game.colour; }

  /* ---------- saving ---------- */

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        moves: game.moves.join(' '), colour: game.colour, flipped: game.flipped, onPurpose: game.onPurpose, level: level
      }));
    } catch (e) { /* private mode or a full disk: the game still works, it just will not survive a reload */ }
  }

  function load() {
    var saved;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* not JSON */ }
    if (!saved || typeof saved !== 'object') return null;
    if (LEVELS[saved.level]) level = +saved.level;
    if (typeof saved.moves !== 'string') return null;
    var found = {
      moves: saved.moves ? saved.moves.split(' ') : [],
      colour: saved.colour === 1 ? 1 : 0,
      flipped: saved.flipped === true,
      onPurpose: Array.isArray(saved.onPurpose) ? saved.onPurpose.filter(Number.isInteger) : []
    };
    return replay(found) ? found : null;
  }

  // Rebuild the position from a move list. False if any move in it is not legal.
  function replay(next) {
    var p = new E.Position(), text = [];
    for (var i = 0; i < next.moves.length; i++) {
      var m = p.find(next.moves[i]);
      if (!m || p.result()) return false;
      text.push(p.san(m));
      p.make(m);
    }
    pos = p; sans = text; game = next;
    over = pos.result();
    return true;
  }

  /* ---------- drawing ---------- */

  function settle(man) {
    var i = indexOf(man.sq);
    man.el.style.transform = 'translate(' + (i % 8) * 100 + '%,' + (i >> 3) * 100 + '%)';
  }

  function addMan(code, sq) {
    var man = { el: make('div', 'man'), img: make('img'), code: code, sq: sq };
    man.img.alt = '';
    man.img.draggable = false;
    man.img.src = image(code);
    man.el.appendChild(man.img);
    settle(man);
    layer.appendChild(man.el);
    return man;
  }

  // Reuse each piece's element so it slides to its new square, whatever changed: a move, an undo or a new game.
  function drawMen() {
    var wanted = [], free = men.slice(), next = [], sq;
    for (sq = 0; sq < 120; sq++) if (!(sq & 0x88) && pos.board[sq]) wanted.push({ code: pos.board[sq], sq: sq });

    function claim(test) {
      wanted = wanted.filter(function (w) {
        for (var i = 0; i < free.length; i++) {
          if (!test(free[i], w)) continue;
          var man = free.splice(i, 1)[0];
          if (man.code !== w.code) { man.code = w.code; man.img.src = image(w.code); }
          man.sq = w.sq;
          next.push(man);
          return false;
        }
        return true;
      });
    }
    var last = pos.history[pos.history.length - 1];
    claim(function (man, w) { return man.code === w.code && man.sq === w.sq; });
    claim(function (man, w) { return last && man.sq === E.from(last.move) && w.sq === E.to(last.move); }); // also a promoting pawn
    claim(function (man, w) { return man.code === w.code; });

    free.forEach(function (man) {
      man.el.classList.add('is-gone');
      setTimeout(function () { man.el.remove(); }, 320);
    });
    wanted.forEach(function (w) { next.push(addMan(w.code, w.sq)); });
    men = next;
    men.forEach(function (man) {
      man.el.className = 'man';
      man.img.src = image(man.code); // a king may have thrown its cap
      settle(man);
      if (over && (man.code & 7) === 6) pose(man);
    });
  }

  // At the end the losing king falls over. After a draw the two kings bow to each other.
  function pose(man) {
    var side = man.code >> 3;
    if (over.winner === null) man.el.classList.add(side === (game.flipped ? 1 : 0) ? 'is-leaning' : 'is-leaning-left');
    else if (side !== over.winner) man.el.classList.add('is-fallen');
  }

  function drawCells() {
    var last = pos.history[pos.history.length - 1];
    var checked = pos.inCheck() ? pos.kings[pos.turn] : -1;
    cells.forEach(function (cell, i) {
      var sq = squareAt(i), code = pos.board[sq];
      var target = targets.some(function (m) { return E.to(m) === sq; });
      var list = cell.classList;
      list.toggle('is-last', !!last && (sq === E.from(last.move) || sq === E.to(last.move)));
      list.toggle('is-picked', sq === picked);
      list.toggle('is-target', target);
      list.toggle('is-check', sq === checked);
      list.toggle('is-mine', myTurn() && !!mine(sq));
      list.toggle('is-taken', target && !!code);
      cell.tabIndex = i === focusAt ? 0 : -1;
      cell.setAttribute('aria-selected', sq === picked);
      cell.setAttribute('aria-label', E.name(sq) + ', ' + (code ? (code & 8 ? 'black ' : 'white ') + NAMES[code & 7] : 'empty') +
        (sq === checked ? ', in check' : '') + (target ? ', can move here' : ''));
      if (i % 8 === 0) cell.dataset.rank = (sq >> 4) + 1;
      if (i > 55) cell.dataset.file = 'abcdefgh'[sq & 7];
    });
  }

  function drawBar(bar, side) {
    var taken = pos.history.filter(function (h) { return h.taken && h.taken >> 3 !== side; })
      .map(function (h) { return h.taken; }).sort(function (a, b) { return (b & 7) - (a & 7); });
    var lead = 0;
    pos.board.forEach(function (code) { if (code) lead += (code >> 3 === side ? 1 : -1) * WORTH[code & 7]; });

    var face = make('img', 'player-bar__face'), who = make('span', 'player-bar__name'), haul = make('span', 'player-bar__taken');
    face.src = image(side << 3 | 6); face.alt = '';
    face.width = face.height = 32;
    who.textContent = side === game.colour ? 'You' : 'My website';
    taken.forEach(function (code) {
      var img = make('img');
      img.src = image(code); img.alt = '';
      img.width = img.height = 28;
      haul.appendChild(img);
    });
    if (taken.length) {
      var count = make('span', 'visually-hidden');
      count.textContent = ' has taken ' + NAMES.map(function (name, type) {
        var n = taken.filter(function (code) { return (code & 7) === type; }).length;
        return n ? n + ' ' + name + (n > 1 ? 's' : '') : '';
      }).filter(Boolean).reverse().join(', ');
      haul.appendChild(count);
    }
    if (lead > 0) {
      var plus = make('span', 'data');
      plus.textContent = '+' + lead;
      haul.appendChild(plus);
    }
    bar.classList.toggle('is-active', !over && pos.turn === side);
    bar.classList.toggle('is-site', side !== game.colour);
    bar.replaceChildren(face, who, haul);
  }

  function drawMoves() {
    var list = $('move-list');
    list.replaceChildren();
    for (var i = 0; i < sans.length; i += 2) {
      var item = make('li');
      sans.slice(i, i + 2).forEach(function (text, j) {
        var move = make('span', i + j === sans.length - 1 ? 'is-latest' : '');
        move.textContent = text;
        if (game.onPurpose.indexOf(i + j) >= 0) {
          var mark = make('b');
          mark.textContent = '??';
          mark.title = 'Bad on purpose';
          move.appendChild(mark);
        }
        item.appendChild(move);
      });
      list.appendChild(item);
    }
  }

  function mood(answer) {
    if (answer.onPurpose) return 'That was a bad move, on purpose. Can you see why?';
    var s = answer.score, mate = Math.ceil((E.MATE - Math.abs(s)) / 2);
    var view = mate < 200 ? (s > 0 ? 'It sees mate in ' + mate + '.' : 'It can see itself getting mated.')
      : s > 300 ? 'It thinks it is winning.'
      : s > 80 ? 'It likes its position.'
      : s > -80 ? 'It calls this even.'
      : s > -300 ? 'It would rather be you.'
      : 'It knows it is losing.';
    return 'It checked ' + answer.nodes.toLocaleString('en') + ' positions. ' + view;
  }

  function summary() {
    var moves = Math.ceil(sans.length / 2), bad = game.onPurpose.length;
    return 'That took ' + moves + (moves === 1 ? ' move.' : ' moves.') +
      (bad ? ' ' + bad + ' of my website\u2019s ' + (bad === 1 ? 'was' : 'were') + ' bad on purpose.' : '');
  }

  function verdict() {
    if (over) return over.reason !== 'checkmate' ? ENDINGS[over.reason] : over.winner === game.colour ? 'Checkmate. You win.' : 'Checkmate. My website wins.';
    if (!myTurn()) return 'Thinking.';
    return pos.inCheck() ? 'Check. Your move.' : 'Your move.';
  }

  function draw() {
    drawMen();
    drawCells();
    var top = game.flipped ? 0 : 1;
    drawBar($('bar-top'), top);
    drawBar($('bar-bottom'), top ^ 1);
    drawMoves();
    $('status').textContent = verdict();
    $('detail').textContent = over ? summary() : remark ||
      (sans.length ? 'Picked up where you left off.' : HELP);
    var restore = !sans.length && previous;
    $('undo').textContent = restore ? 'Back to last game' : 'Undo';
    $('undo').disabled = !restore && sans.length <= game.colour;
    table.dataset.state = over ? 'over' : myTurn() ? 'you' : 'site';
    document.querySelectorAll('[data-new]').forEach(function (b) { b.classList.toggle('button--quiet', !over); });
    levels.forEach(function (input) { input.checked = +input.value === level; });
    $('strength-note').textContent = LEVELS[level];
    $('moves').scrollTop = 1e6; // last, once the panel has its final height
  }

  /* ---------- playing ---------- */

  function inWords(m) {
    var code = pos.board[E.from(m)], taken = pos.board[E.to(m)] || (m >> 17 === 2 ? 1 : 0);
    if (m >> 17 === 3) return 'castles ' + (E.to(m) > E.from(m) ? 'kingside' : 'queenside');
    return NAMES[code & 7] + ' ' + E.name(E.from(m)) + (taken ? ' takes ' + NAMES[taken & 7] + ' on ' : ' to ') + E.name(E.to(m)) +
      (E.promotion(m) ? ', promotes to ' + NAMES[E.promotion(m)] : '');
  }

  function play(m) {
    var words = (pos.turn === game.colour ? 'You: ' : 'My website: ') + inWords(m) + '. ';
    if (game.onPurpose.indexOf(game.moves.length) >= 0) words += 'Bad on purpose. ';
    game.moves.push(E.uci(m));
    sans.push(pos.san(m));
    pos.make(m);
    over = pos.result();
    drop();
    save();
    draw();
    $('announcer').textContent = words + (pos.turn === game.colour || over ? verdict() : pos.inCheck() ? 'Check.' : '');
    if (over) celebrate();
    else if (!myTurn()) ask();
  }

  function drop() { picked = -1; targets = []; }

  function pickUp(sq) {
    picked = sq;
    targets = pos.moves().filter(function (m) { return E.from(m) === sq; });
    drawCells();
  }

  // Move the piece in hand to sq if that is legal. Asks which piece when a pawn promotes.
  function placeOn(sq) {
    var options = targets.filter(function (m) { return E.to(m) === sq; });
    if (!options.length) return false;
    if (options.length === 1) play(options[0]);
    else choosePromotion(sq, options);
    return true;
  }

  function choose(sq) {
    if (!myTurn()) return;
    if (picked >= 0 && placeOn(sq)) return;
    if (mine(sq) && sq !== picked) { pickUp(sq); return; }
    drop();
    drawCells();
  }

  function choosePromotion(sq, options) {
    var box = cellOf(sq).getBoundingClientRect();
    var size = Math.max(box.width, 48);
    dialog.returnValue = '';
    dialog.style.width = size + 'px';
    dialog.style.left = Math.max(0, Math.min(box.left, document.documentElement.clientWidth - size)) + 'px';
    dialog.style.top = Math.max(0, Math.min(indexOf(sq) < 8 ? box.top : box.bottom - size * 4, innerHeight - size * 4)) + 'px';
    dialog.querySelectorAll('button').forEach(function (b) {
      b.firstElementChild.src = PIECES + (game.colour ? 'b' : 'w') + b.dataset.piece + '.svg';
    });
    dialog.onclose = function () {
      var m = options.filter(function (o) { return E.uci(o).slice(4) === dialog.returnValue; })[0];
      if (m) play(m);
      else { drop(); draw(); }
      cells[focusAt].focus({ preventScroll: true });
    };
    dialog.showModal();
  }

  dialog.addEventListener('click', function (e) {
    var button = e.target.closest('button');
    dialog.close(button ? button.dataset.piece : '');
  });
  dialog.addEventListener('keydown', function (e) {
    var step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    var buttons = Array.prototype.slice.call(dialog.querySelectorAll('button'));
    buttons[(buttons.indexOf(document.activeElement) + step + 4) % 4].focus();
  });

  /* ---------- the website's turn ---------- */

  function ask() {
    var id = ++request, asked = performance.now();
    thinking = true;

    function answer(reply) {
      if (reply.id !== request) return;
      // Give the visitor's own move time to land before replying.
      setTimeout(function () {
        if (id !== request) return;
        thinking = false;
        if (reply.onPurpose) game.onPurpose.push(game.moves.length);
        remark = mood(reply);
        play(pos.find(reply.move));
      }, Math.max(0, 550 - (performance.now() - asked)));
    }

    function withoutWorker() {
      worker = null;
      setTimeout(function () {
        if (id !== request) return;
        var reply = E.think(pos, level);
        reply.move = E.uci(reply.move);
        reply.id = id;
        answer(reply);
      }, 60);
    }

    try {
      worker = worker || new Worker('../js/chess-worker.min.js');
      worker.onmessage = function (e) { answer(e.data); };
      worker.onerror = withoutWorker;
      worker.postMessage({ id: id, moves: game.moves, level: level });
    } catch (e) { withoutWorker(); }
  }

  function interrupt() {
    request++;
    if (thinking && worker) { worker.terminate(); worker = null; }
    thinking = false;
  }

  function begin(next) {
    interrupt();
    clearCaps();
    drop();
    replay(next);
    remark = null;
    save();
    draw();
    if (!over && !myTurn()) ask();
  }

  /* ---------- the ending ---------- */

  var sky = null; // holds the flying caps

  function clearCaps() {
    if (sky) sky.remove();
    sky = null;
  }

  // The winning side throws its graduation caps, like the one in the logo. When the website wins, only its king does.
  function celebrate() {
    if (over.winner === null) return;
    var winners = men.filter(function (man) {
      return man.code >> 3 === over.winner && (over.winner === game.colour || (man.code & 7) === 6);
    });
    if (calm()) {
      winners.forEach(function (man) { if ((man.code & 7) !== 6) man.el.classList.add('is-capped'); });
      return;
    }
    setTimeout(function () { if (over) toss(winners); }, 420);
  }

  function toss(winners) {
    clearCaps();
    sky = make('div', 'sky');
    sky.setAttribute('aria-hidden', 'true');
    document.body.appendChild(sky);
    var size = cells[0].offsetWidth;
    winners.forEach(function (man) {
      var box = man.el.getBoundingClientRect(), cap = make('img', 'sky__cap');
      if ((man.code & 7) === 6) man.img.src = image(man.code).replace('.svg', '-bare.svg');
      cap.src = PIECES + 'cap.svg';
      cap.alt = '';
      cap.width = size;
      cap.style.left = box.left + 'px';
      cap.style.top = box.top + 'px';
      sky.appendChild(cap);

      var up = Math.min(box.top + size, 6.5 * size) * (0.75 + Math.random() * 0.35), side = (Math.random() - 0.5) * 3 * size;
      var spin = (Math.random() < 0.5 ? -1 : 1) * (200 + Math.random() * 500), frames = [];
      var fall = innerHeight - box.top + size;
      var rise = Math.sqrt(up), total = rise + Math.sqrt(up + fall); // time in units where gravity is 2
      for (var i = 0; i <= 30; i++) {
        var t = total * i / 30, y = (t - rise) * (t - rise) - up;
        frames.push({ transform: 'translate(' + side * t / total + 'px,' + y + 'px) rotate(' + spin * i / 30 + 'deg)' });
      }
      cap.animate(frames, { duration: total * 58, delay: Math.random() * 260, fill: 'both' });
    });
    setTimeout(clearCaps, 5000);
  }

  /* ---------- mouse and touch ---------- */

  function under(e) {
    var box = board.getBoundingClientRect(), size = box.width / 8;
    var x = Math.floor((e.clientX - box.left) / size), y = Math.floor((e.clientY - box.top) / size);
    return x < 0 || x > 7 || y < 0 || y > 7 ? -1 : y * 8 + x;
  }

  var dragged = false; // swallows the click that follows a drag

  board.addEventListener('click', function (e) {
    var i = cells.indexOf(e.target.closest('.square'));
    if (i < 0 || dragged) return;
    focusAt = i;
    choose(squareAt(i));
  });

  board.addEventListener('pointerdown', function (e) {
    var i = under(e);
    if (e.button || held || i < 0 || !myTurn() || !mine(squareAt(i))) return;
    var sq = squareAt(i);
    held = {
      pointer: e.pointerId, sq: sq, x: e.clientX, y: e.clientY, moving: false, over: -1, touch: e.pointerType !== 'mouse',
      man: men.filter(function (man) { return man.sq === sq; })[0]
    };
  });

  document.addEventListener('pointermove', function (e) {
    if (!held || e.pointerId !== held.pointer) return;
    if (!held.moving) {
      if (Math.hypot(e.clientX - held.x, e.clientY - held.y) < 6) return;
      held.moving = true;
      pickUp(held.sq);
      held.man.el.classList.add('is-held');
    }
    var box = board.getBoundingClientRect(), size = box.width / 8;
    var x = e.clientX - box.left - size / 2, y = e.clientY - box.top - size / 2 - (held.touch ? size * 0.7 : 0);
    held.man.el.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + (held.touch ? 1.5 : 1.12) + ')';
    mark(under(e));
  });

  function mark(i) {
    if (held.over === i) return;
    if (held.over >= 0) cells[held.over].classList.remove('is-over');
    held.over = i;
    if (i >= 0) cells[i].classList.add('is-over');
  }

  function letGo(e) {
    if (!held || e.pointerId !== held.pointer) return;
    var drag = held, i = e.type === 'pointerup' ? under(e) : -1;
    if (drag.moving) {
      mark(-1);
      drag.man.el.classList.remove('is-held');
      dragged = true;
      setTimeout(function () { dragged = false; }, 0);
    }
    held = null;
    if (!drag.moving) return;
    if (i >= 0) focusAt = i;
    if (i >= 0 && placeOn(squareAt(i))) return;
    settle(drag.man);
    if (i < 0 || squareAt(i) !== drag.sq) { drop(); drawCells(); }
  }
  document.addEventListener('pointerup', letGo);
  document.addEventListener('pointercancel', letGo);

  /* ---------- keyboard ---------- */

  board.addEventListener('focusin', function (e) {
    var i = cells.indexOf(e.target);
    if (i < 0 || i === focusAt) return;
    cells[focusAt].tabIndex = -1;
    cells[i].tabIndex = 0;
    focusAt = i;
  });

  board.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var x = focusAt % 8, y = focusAt >> 3;
    switch (e.key) {
      case 'ArrowLeft': x = Math.max(0, x - 1); break;
      case 'ArrowRight': x = Math.min(7, x + 1); break;
      case 'ArrowUp': y = Math.max(0, y - 1); break;
      case 'ArrowDown': y = Math.min(7, y + 1); break;
      case 'Home': x = 0; break;
      case 'End': x = 7; break;
      case 'Enter':
      case ' ':
        choose(squareAt(focusAt));
        break;
      case 'Escape':
        drop();
        drawCells();
        break;
      default: return;
    }
    e.preventDefault();
    cells[y * 8 + x].focus();
  });

  /* ---------- controls ---------- */

  $('undo').addEventListener('click', function () {
    if (!sans.length && previous) {
      var back = previous;
      previous = null;
      begin(back);
      return;
    }
    var moves = game.moves.slice();
    do moves.pop(); while (moves.length % 2 !== game.colour);
    begin({
      moves: moves, colour: game.colour, flipped: game.flipped,
      onPurpose: game.onPurpose.filter(function (ply) { return ply < moves.length; })
    });
    remark = 'Taken back.';
    $('detail').textContent = remark;
    $('announcer').textContent = 'Taken back. ' + verdict();
  });

  $('flip').addEventListener('click', function () {
    game.flipped = !game.flipped;
    save();
    draw();
  });

  document.querySelectorAll('[data-new]').forEach(function (button) {
    button.addEventListener('click', function () {
      var colour = +button.dataset.new;
      if (sans.length > 1) previous = game;
      begin({ moves: [], colour: colour, flipped: colour === 1, onPurpose: [] });
      $('announcer').textContent = 'New game. You are ' + (colour ? 'black. ' : 'white. ') + verdict();
    });
  });

  levels.forEach(function (input) {
    input.addEventListener('change', function () {
      level = +input.value;
      save();
      $('strength-note').textContent = LEVELS[level];
    });
  });

  begin(load() || { moves: [], colour: 0, flipped: false, onPurpose: [] });
}());
