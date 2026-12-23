// Chess rules and search, with no DOM. Used by the page, by the worker and by Node tests.
//
// Board: 0x88. A square is rank * 16 + file, so `sq & 0x88` is non-zero off the board.
// Pieces: 1-6 are white P N B R Q K; add 8 for black.
// A move is one integer: from | to << 7 | promotion << 14 | flag << 17.
(function (root) {
  'use strict';

  var P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
  var DOUBLE = 1, EN_PASSANT = 2, CASTLE = 3;
  var LETTERS = ' PNBRQK';
  var START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  var KNIGHT = [-33, -31, -18, -14, 14, 18, 31, 33];
  var DIAGONAL = [-17, -15, 15, 17];
  var STRAIGHT = [-16, -1, 1, 16];
  var ALL = DIAGONAL.concat(STRAIGHT);
  var STEPS = [null, null, KNIGHT, DIAGONAL, STRAIGHT, ALL, ALL];

  // Moving from or to these squares ends castling rights (1 K, 2 Q, 4 k, 8 q).
  var RIGHTS = new Uint8Array(128).fill(15);
  RIGHTS[0x00] = 13; RIGHTS[0x04] = 12; RIGHTS[0x07] = 14;
  RIGHTS[0x70] = 7; RIGHTS[0x74] = 3; RIGHTS[0x77] = 11;

  function from(m) { return m & 127; }
  function to(m) { return m >> 7 & 127; }
  function promotion(m) { return m >> 14 & 7; }
  function flag(m) { return m >> 17; }
  function name(sq) { return 'abcdefgh'[sq & 7] + ((sq >> 4) + 1); }
  function square(text) { return (text.charCodeAt(1) - 49) * 16 + text.charCodeAt(0) - 97; }
  function uci(m) { return name(from(m)) + name(to(m)) + ' nbrq'.charAt(promotion(m) - 1).trim(); }

  /* ---------- evaluation tables, middlegame and endgame ---------- */

  var MG = [0, 88, 320, 332, 500, 960, 0];
  var EG = [0, 112, 300, 318, 535, 955, 0];
  var PHASE = [0, 0, 1, 1, 2, 4, 0];
  var KING_FILE = [18, 26, 12, -14, 0, -16, 34, 22];

  function squareValue(type, rank, file) {
    var off = Math.abs(file - 3.5) + Math.abs(rank - 3.5) - 1; // 0 in the centre, 6 in a corner
    var centreFile = 3.5 - Math.abs(file - 3.5);
    switch (type) {
      case P: return [
        [0, 0, 3, 8, 18, 36, 70, 0][rank] + (rank === 3 ? centreFile * 8 : rank === 2 ? centreFile * 3 : 0) -
          (rank === 1 && centreFile === 3 ? 20 : 0),
        [0, 0, 6, 16, 34, 62, 100, 0][rank]];
      case N: return [22 - 9 * off - (rank === 0 ? 10 : 0), 10 - 8 * off];
      case B: return [14 - 5 * off - (rank === 0 ? 10 : 0), 6 - 4 * off];
      case R: return [centreFile * 3 + (rank === 6 ? 22 : 0), rank === 6 ? 14 : 0];
      case Q: return [4 - 2 * off, 12 - 6 * off];
      default: return [rank === 0 ? KING_FILE[file] : -22 - 16 * Math.min(rank, 4), 26 - 12 * off];
    }
  }

  var mgTable = new Int16Array(16 * 128);
  var egTable = new Int16Array(16 * 128);
  var keyLo = new Int32Array(17 * 128); // Zobrist keys; the last row holds side, castling and en passant
  var keyHi = new Int32Array(17 * 128);

  (function fillTables() {
    var seed = 0x9e3779b9;
    function random() {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      return seed | 0;
    }
    for (var i = 0; i < keyLo.length; i++) { keyLo[i] = random(); keyHi[i] = random(); }
    for (var type = P; type <= K; type++) {
      for (var sq = 0; sq < 128; sq++) {
        if (sq & 0x88) continue;
        var v = squareValue(type, sq >> 4, sq & 7);
        mgTable[type << 7 | sq] = MG[type] + v[0];
        egTable[type << 7 | sq] = EG[type] + v[1];
        mgTable[(type | 8) << 7 | sq ^ 0x70] = -MG[type] - v[0];
        egTable[(type | 8) << 7 | sq ^ 0x70] = -EG[type] - v[1];
      }
    }
  }());

  var SIDE = 16 << 7, CASTLING = SIDE + 1, EP = SIDE + 32;

  /* ---------- position ---------- */

  function Position(fen) {
    var parts = (fen || START).split(' ');
    this.board = new Uint8Array(128);
    this.kings = [0, 0];
    this.lo = this.hi = this.mg = this.eg = this.phase = 0;
    this.history = [];
    var sq = 0x70;
    for (var i = 0; i < parts[0].length; i++) {
      var c = parts[0][i];
      if (c === '/') sq -= 24;
      else if (c > '0' && c < '9') sq += +c;
      else {
        var type = LETTERS.indexOf(c.toUpperCase());
        this.put(sq++, c === LETTERS[type] ? type : type | 8);
      }
    }
    this.turn = parts[1] === 'b' ? 1 : 0;
    this.castling = 0;
    for (var j = 0; j < 4; j++) if (parts[2].indexOf('KQkq'[j]) >= 0) this.castling |= 1 << j;
    this.ep = parts[3] === '-' ? -1 : square(parts[3]);
    this.half = +parts[4] || 0;
    this.full = +parts[5] || 1;
    if (this.turn) { this.lo ^= keyLo[SIDE]; this.hi ^= keyHi[SIDE]; }
    this.xorState();
  }

  Position.prototype.xorState = function () {
    this.lo ^= keyLo[CASTLING + this.castling];
    this.hi ^= keyHi[CASTLING + this.castling];
    if (this.ep >= 0) { this.lo ^= keyLo[EP + (this.ep & 7)]; this.hi ^= keyHi[EP + (this.ep & 7)]; }
  };

  Position.prototype.put = function (sq, piece) {
    var i = piece << 7 | sq;
    this.board[sq] = piece;
    this.lo ^= keyLo[i]; this.hi ^= keyHi[i];
    this.mg += mgTable[i]; this.eg += egTable[i];
    this.phase += PHASE[piece & 7];
    if ((piece & 7) === K) this.kings[piece >> 3] = sq;
  };

  Position.prototype.remove = function (sq) {
    var piece = this.board[sq];
    var i = piece << 7 | sq;
    this.board[sq] = 0;
    this.lo ^= keyLo[i]; this.hi ^= keyHi[i];
    this.mg -= mgTable[i]; this.eg -= egTable[i];
    this.phase -= PHASE[piece & 7];
  };

  Position.prototype.attacked = function (sq, by) {
    var b = this.board, side = by << 3, i, t, p, step;
    var pawn = by ? 16 : -16;
    if (!((sq + pawn - 1) & 0x88) && b[sq + pawn - 1] === (P | side)) return true;
    if (!((sq + pawn + 1) & 0x88) && b[sq + pawn + 1] === (P | side)) return true;
    for (i = 0; i < 8; i++) {
      t = sq + KNIGHT[i];
      if (!(t & 0x88) && b[t] === (N | side)) return true;
    }
    for (i = 0; i < 8; i++) {
      step = ALL[i];
      t = sq + step;
      if (t & 0x88) continue;
      if (b[t] === (K | side)) return true;
      while (!(t & 0x88) && !b[t]) t += step;
      if (t & 0x88) continue;
      p = b[t];
      if (p === (Q | side) || p === ((i < 4 ? B : R) | side)) return true;
    }
    return false;
  };

  Position.prototype.inCheck = function () {
    return this.attacked(this.kings[this.turn], this.turn ^ 1);
  };

  // Pseudo-legal moves: the king may still be left in check. `noisy` keeps captures and queen promotions only.
  Position.prototype.generate = function (noisy) {
    var b = this.board, us = this.turn, side = us << 3, out = [];
    var forward = us ? -16 : 16, home = us ? 6 : 1, last = us ? 0 : 7;

    function pawnMove(f, t, kind) {
      if (t >> 4 !== last) { out.push(f | t << 7 | kind << 17); return; }
      for (var piece = Q; piece >= (noisy ? Q : N); piece--) out.push(f | t << 7 | piece << 14);
    }

    for (var sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var piece = b[sq], t, i;
      if (!piece || piece >> 3 !== us) continue;
      var type = piece & 7;
      if (type === P) {
        t = sq + forward;
        if (!b[t] && (!noisy || t >> 4 === last)) {
          pawnMove(sq, t, 0);
          if (sq >> 4 === home && !b[t + forward] && !noisy) out.push(sq | t + forward << 7 | DOUBLE << 17);
        }
        for (i = -1; i <= 1; i += 2) {
          if ((t + i) & 0x88) continue;
          if (b[t + i] ? b[t + i] >> 3 !== us : false) pawnMove(sq, t + i, 0);
          else if (t + i === this.ep) pawnMove(sq, t + i, EN_PASSANT);
        }
        continue;
      }
      var steps = STEPS[type], slides = type >= B && type <= Q;
      for (i = 0; i < steps.length; i++) {
        t = sq + steps[i];
        while (!(t & 0x88)) {
          if (b[t]) {
            if (b[t] >> 3 !== us) out.push(sq | t << 7);
            break;
          }
          if (!noisy) out.push(sq | t << 7);
          if (!slides) break;
          t += steps[i];
        }
      }
    }

    if (!noisy && this.castling >> us * 2 & 3 && !this.inCheck()) {
      var king = this.kings[us], them = us ^ 1;
      if (this.castling >> us * 2 & 1 && b[king + 3] === (R | side) && !b[king + 1] && !b[king + 2] &&
        !this.attacked(king + 1, them)) out.push(king | king + 2 << 7 | CASTLE << 17);
      if (this.castling >> us * 2 & 2 && b[king - 4] === (R | side) && !b[king - 1] && !b[king - 2] && !b[king - 3] &&
        !this.attacked(king - 1, them)) out.push(king | king - 2 << 7 | CASTLE << 17);
    }
    return out;
  };

  Position.prototype.make = function (m) {
    var f = m & 127, t = m >> 7 & 127, kind = m >> 17, us = this.turn;
    var piece = this.board[f];
    var takenOn = kind === EN_PASSANT ? t + (us ? 16 : -16) : t;
    var taken = this.board[takenOn];
    this.history.push({
      move: m, taken: taken, takenOn: takenOn, piece: piece, castling: this.castling, ep: this.ep,
      half: this.half, lo: this.lo, hi: this.hi, mg: this.mg, eg: this.eg, phase: this.phase
    });
    this.xorState();
    if (taken) this.remove(takenOn);
    this.remove(f);
    this.put(t, promotion(m) ? promotion(m) | us << 3 : piece);
    if (kind === CASTLE) {
      var rook = t > f ? t + 1 : t - 2;
      this.put(t > f ? t - 1 : t + 1, this.board[rook]);
      this.remove(rook);
    }
    this.castling &= RIGHTS[f] & RIGHTS[t];
    this.half = taken || (piece & 7) === P ? 0 : this.half + 1;
    if (us) this.full++;
    this.turn = us ^ 1;
    this.lo ^= keyLo[SIDE]; this.hi ^= keyHi[SIDE];
    this.ep = kind === DOUBLE && this.canTakeEnPassant(t) ? (f + t) / 2 : -1;
    this.xorState();
  };

  // The en passant square only counts when the capture is legal. Otherwise two positions
  // that FIDE treats as the same would not match for threefold repetition.
  Position.prototype.canTakeEnPassant = function (pawn) {
    var b = this.board, us = this.turn, target = pawn + (us ? -16 : 16), legal = false;
    for (var i = -1; i <= 1 && !legal; i += 2) {
      var f = pawn + i;
      if (f & 0x88 || b[f] !== (P | us << 3)) continue;
      var victim = b[pawn];
      b[target] = b[f]; b[f] = b[pawn] = 0;
      legal = !this.attacked(this.kings[us], us ^ 1);
      b[f] = b[target]; b[target] = 0; b[pawn] = victim;
    }
    return legal;
  };

  Position.prototype.restore = function (h) {
    this.castling = h.castling; this.ep = h.ep; this.half = h.half;
    this.lo = h.lo; this.hi = h.hi; this.mg = h.mg; this.eg = h.eg; this.phase = h.phase;
    this.turn ^= 1;
  };

  Position.prototype.undo = function () {
    var h = this.history.pop(), m = h.move, f = m & 127, t = m >> 7 & 127, b = this.board;
    this.restore(h);
    b[t] = 0;
    b[h.takenOn] = h.taken;
    b[f] = h.piece;
    if ((h.piece & 7) === K) this.kings[this.turn] = f;
    if (m >> 17 === CASTLE) {
      b[t > f ? t + 1 : t - 2] = b[t > f ? t - 1 : t + 1];
      b[t > f ? t - 1 : t + 1] = 0;
    }
    if (this.turn) this.full--;
    return m;
  };

  Position.prototype.makeNull = function () {
    this.history.push({
      move: 0, castling: this.castling, ep: this.ep, half: this.half,
      lo: this.lo, hi: this.hi, mg: this.mg, eg: this.eg, phase: this.phase
    });
    this.xorState();
    this.ep = -1;
    this.half = 0;
    this.turn ^= 1;
    this.lo ^= keyLo[SIDE]; this.hi ^= keyHi[SIDE];
    this.xorState();
  };

  Position.prototype.undoNull = function () { this.restore(this.history.pop()); };

  // Call right after make(): did the side that moved leave its own king in check?
  Position.prototype.leftInCheck = function () {
    return this.attacked(this.kings[this.turn ^ 1], this.turn);
  };

  Position.prototype.moves = function () {
    var self = this;
    return this.generate(false).filter(function (m) {
      self.make(m);
      var ok = !self.leftInCheck();
      self.undo();
      return ok;
    });
  };

  // How many earlier positions match this one.
  Position.prototype.repeats = function () {
    var h = this.history, n = 0;
    for (var i = h.length - 2, stop = h.length - this.half; i >= 0 && i >= stop; i -= 2) {
      if (h[i].lo === this.lo && h[i].hi === this.hi) n++;
    }
    return n;
  };

  // No sequence of legal moves can give mate: bare kings, one minor piece, or bishops all on one colour.
  Position.prototype.deadMaterial = function () {
    var minors = 0, knights = 0, colours = 0;
    for (var sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var type = this.board[sq] & 7;
      if (!type || type === K) continue;
      if (type !== N && type !== B) return false;
      minors++;
      if (type === N) knights++;
      else colours |= 1 << ((sq >> 4) + sq & 1);
    }
    return minors < 2 || (!knights && colours !== 3);
  };

  // null while the game goes on, otherwise { winner: 0 | 1 | null, reason }.
  Position.prototype.result = function () {
    if (!this.moves().length) {
      return this.inCheck() ? { winner: this.turn ^ 1, reason: 'checkmate' } : { winner: null, reason: 'stalemate' };
    }
    if (this.deadMaterial()) return { winner: null, reason: 'material' };
    if (this.repeats() >= 2) return { winner: null, reason: 'repetition' };
    if (this.half >= 100) return { winner: null, reason: 'fifty' };
    return null;
  };

  // Standard algebraic notation for a legal move in this position.
  Position.prototype.san = function (m) {
    var f = from(m), t = to(m), type = this.board[f] & 7, text = '';
    if (flag(m) === CASTLE) text = t > f ? 'O-O' : 'O-O-O';
    else {
      var takes = this.board[t] || flag(m) === EN_PASSANT;
      if (type === P) text = takes ? name(f)[0] : '';
      else {
        var piece = this.board[f], board = this.board;
        var rivals = this.moves().filter(function (o) { return to(o) === t && from(o) !== f && board[from(o)] === piece; });
        text = LETTERS[type];
        if (rivals.length) {
          var sameFile = rivals.some(function (o) { return (from(o) & 7) === (f & 7); });
          var sameRank = rivals.some(function (o) { return from(o) >> 4 === f >> 4; });
          text += !sameFile ? name(f)[0] : !sameRank ? name(f)[1] : name(f);
        }
      }
      text += (takes ? 'x' : '') + name(t) + (promotion(m) ? '=' + LETTERS[promotion(m)] : '');
    }
    this.make(m);
    if (this.inCheck()) text += this.moves().length ? '+' : '#';
    this.undo();
    return text;
  };

  Position.prototype.find = function (text) {
    return this.moves().filter(function (m) { return uci(m) === text; })[0] || 0;
  };

  Position.prototype.fen = function () {
    var rows = [];
    for (var rank = 7; rank >= 0; rank--) {
      var row = '', empty = 0;
      for (var file = 0; file < 8; file++) {
        var piece = this.board[rank * 16 + file];
        if (!piece) { empty++; continue; }
        if (empty) row += empty;
        empty = 0;
        row += piece & 8 ? LETTERS[piece & 7].toLowerCase() : LETTERS[piece];
      }
      rows.push(row + (empty || ''));
    }
    var rights = '';
    for (var i = 0; i < 4; i++) if (this.castling & 1 << i) rights += 'KQkq'[i];
    return [rows.join('/'), this.turn ? 'b' : 'w', rights || '-', this.ep < 0 ? '-' : name(this.ep), this.half, this.full].join(' ');
  };

  /* ---------- evaluation, from the point of view of the side to move ---------- */

  var PASSED_MG = [0, 2, 4, 10, 22, 45, 80, 0];
  var PASSED_EG = [0, 8, 14, 28, 52, 95, 150, 0];
  var fileCount = [new Int8Array(10), new Int8Array(10)]; // pawns per file, with an empty column each side
  var rearmost = [new Int8Array(10), new Int8Array(10)];  // the rank of the pawn nearest home on that file

  function evaluate(pos) {
    var b = pos.board, mg = pos.mg, eg = pos.eg, bishops = [0, 0], sq, piece, f, r, side, sign;
    for (side = 0; side < 2; side++) { fileCount[side].fill(0); rearmost[side].fill(side ? 0 : 7); }
    for (sq = 16; sq < 112; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      piece = b[sq];
      if ((piece & 7) !== P) continue;
      side = piece >> 3; f = (sq & 7) + 1; r = sq >> 4;
      fileCount[side][f]++;
      rearmost[side][f] = side ? Math.max(rearmost[side][f], r) : Math.min(rearmost[side][f], r);
    }
    for (sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      piece = b[sq];
      if (!piece) continue;
      side = piece >> 3; sign = side ? -1 : 1; f = (sq & 7) + 1; r = sq >> 4;
      var own = fileCount[side], foe = fileCount[side ^ 1], back = rearmost[side ^ 1];
      switch (piece & 7) {
        case P:
          if (own[f] > 1) { mg -= sign * 6; eg -= sign * 12; }
          if (!own[f - 1] && !own[f + 1]) { mg -= sign * 12; eg -= sign * 10; }
          var passed = side
            ? (!foe[f - 1] || back[f - 1] >= r) && (!foe[f] || back[f] >= r) && (!foe[f + 1] || back[f + 1] >= r)
            : (!foe[f - 1] || back[f - 1] <= r) && (!foe[f] || back[f] <= r) && (!foe[f + 1] || back[f + 1] <= r);
          if (passed) { mg += sign * PASSED_MG[side ? 7 - r : r]; eg += sign * PASSED_EG[side ? 7 - r : r]; }
          break;
        case B:
          if (++bishops[side] === 2) { mg += sign * 28; eg += sign * 42; }
          break;
        case R:
          if (!own[f]) mg += sign * (foe[f] ? 10 : 22);
          break;
        case K:
          var front = sq + (side ? -16 : 16);
          for (var i = -1; i <= 1; i++) {
            if (!((front + i) & 0x88) && b[front + i] === (P | side << 3)) mg += sign * 10;
          }
      }
    }
    // With a won ending, push the losing king to the edge and bring the other king closer.
    if (Math.abs(eg) > 350 && pos.phase < 10) {
      var loser = eg > 0 ? 1 : 0, k = pos.kings[loser], w = pos.kings[loser ^ 1];
      if (!fileCount[loser].some(Boolean)) {
        var push = 14 * (Math.abs((k & 7) - 3.5) + Math.abs((k >> 4) - 3.5)) -
          6 * (Math.abs((k & 7) - (w & 7)) + Math.abs((k >> 4) - (w >> 4)));
        eg += loser ? push : -push;
      }
    }
    var phase = Math.min(pos.phase, 24);
    var score = Math.round((mg * phase + eg * (24 - phase)) / 24);
    return (pos.turn ? -score : score) + 8;
  }

  /* ---------- search ---------- */

  var MATE = 30000, INFINITE = 32000, MAX_PLY = 64;
  var TABLE = 1 << 19;
  var EXACT = 1, LOWER = 2, UPPER = 3;
  var table = null; // allocated on first use: the page itself only needs the rules

  function now() { return performance.now(); }

  function Search(pos, limits) {
    if (!table) {
      table = {
        key: new Int32Array(TABLE), move: new Int32Array(TABLE), score: new Int16Array(TABLE),
        depth: new Int8Array(TABLE), bound: new Uint8Array(TABLE)
      };
    }
    this.pos = pos;
    this.nodes = 0;
    this.depth = 0;
    this.stopped = false;
    this.started = now();
    this.deadline = this.started + limits.time;
    this.maxDepth = limits.depth;
    this.killers = new Int32Array(2 * (MAX_PLY + 1));
    this.quiet = new Int32Array(16 << 7);
  }

  Search.prototype.tick = function () {
    if ((++this.nodes & 1023) === 0 && now() > this.deadline) this.stopped = true;
    return this.stopped;
  };

  Search.prototype.order = function (moves, best, ply) {
    var b = this.pos.board, scores = new Int32Array(moves.length);
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], taken = b[to(m)] & 7;
      scores[i] = m === best ? 1e9
        : taken || flag(m) === EN_PASSANT ? 1e8 + (taken || P) * 16 - (b[from(m)] & 7)
        : promotion(m) === Q ? 1e8
        : m === this.killers[ply * 2] ? 9e7
        : m === this.killers[ply * 2 + 1] ? 8e7
        : this.quiet[b[from(m)] << 7 | to(m)];
    }
    return scores;
  };

  // Bring the best remaining move to index i. Cheaper than sorting, as most nodes stop early.
  function pick(moves, scores, i) {
    var best = i;
    for (var j = i + 1; j < moves.length; j++) if (scores[j] > scores[best]) best = j;
    var m = moves[best], s = scores[best];
    moves[best] = moves[i]; scores[best] = scores[i];
    moves[i] = m; scores[i] = s;
    return m;
  }

  // Follow captures until the position is calm, so the search never stops mid-exchange.
  Search.prototype.quiesce = function (alpha, beta, ply) {
    if (this.tick()) return 0;
    var pos = this.pos, check = pos.inCheck(), best = -MATE + ply;
    if (ply >= MAX_PLY) return evaluate(pos);
    if (!check) {
      best = evaluate(pos);
      if (best >= beta) return best;
      if (best > alpha) alpha = best;
    }
    var moves = pos.generate(!check), scores = this.order(moves, 0, ply);
    for (var i = 0; i < moves.length; i++) {
      pos.make(pick(moves, scores, i));
      if (pos.leftInCheck()) { pos.undo(); continue; }
      var score = -this.quiesce(-beta, -alpha, ply + 1);
      pos.undo();
      if (this.stopped) return 0;
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  };

  Search.prototype.alphaBeta = function (depth, alpha, beta, ply, afterNull) {
    var pos = this.pos, check = pos.inCheck();
    if (check) depth++;
    if (depth <= 0) return this.quiesce(alpha, beta, ply);
    if (this.tick()) return 0;
    if (pos.half >= 100 || pos.repeats() || (pos.phase < 3 && pos.deadMaterial())) return 0;
    if (ply >= MAX_PLY) return evaluate(pos);

    var slot = pos.lo & TABLE - 1, best = 0, start = alpha, score;
    if (table.key[slot] === pos.hi && table.bound[slot]) {
      best = table.move[slot];
      if (table.depth[slot] >= depth) {
        score = table.score[slot];
        // Mates are stored as distance from this position, and used as distance from the root.
        if (score > MATE - 500) score -= ply; else if (score < 500 - MATE) score += ply;
        var bound = table.bound[slot];
        if (bound === EXACT || (bound === LOWER && score >= beta) || (bound === UPPER && score <= alpha)) return score;
      }
    }

    // If passing the turn still fails high, a real move will too. Unsafe in pawn endings (zugzwang).
    if (!check && !afterNull && depth >= 3 && pos.phase > 4 && evaluate(pos) >= beta) {
      pos.makeNull();
      score = -this.alphaBeta(depth - 3 - (depth > 6 ? 1 : 0), -beta, 1 - beta, ply + 1, true);
      pos.undoNull();
      if (this.stopped) return 0;
      if (score >= beta) return score > MATE - 500 ? beta : score;
    }

    var moves = pos.generate(false), scores = this.order(moves, best, ply), tried = 0, top = -INFINITE;
    for (var i = 0; i < moves.length; i++) {
      var m = pick(moves, scores, i);
      var calm = !pos.board[to(m)] && !promotion(m) && flag(m) !== EN_PASSANT;
      pos.make(m);
      if (pos.leftInCheck()) { pos.undo(); continue; }
      tried++;
      if (tried === 1) score = -this.alphaBeta(depth - 1, -beta, -alpha, ply + 1, false);
      else {
        // Later moves get a quick look first, and a full search only if they beat the best so far.
        var less = calm && !check && depth >= 3 && tried > 4 && !pos.inCheck() ? (tried > 14 && depth > 5 ? 2 : 1) : 0;
        score = -this.alphaBeta(depth - 1 - less, -alpha - 1, -alpha, ply + 1, false);
        if (score > alpha && less) score = -this.alphaBeta(depth - 1, -alpha - 1, -alpha, ply + 1, false);
        if (score > alpha && score < beta) score = -this.alphaBeta(depth - 1, -beta, -alpha, ply + 1, false);
      }
      pos.undo();
      if (this.stopped) return 0;
      if (score > top) { top = score; best = m; }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (calm) {
          if (this.killers[ply * 2] !== m) {
            this.killers[ply * 2 + 1] = this.killers[ply * 2];
            this.killers[ply * 2] = m;
          }
          var q = pos.board[from(m)] << 7 | to(m);
          this.quiet[q] = Math.min(this.quiet[q] + depth * depth, 7e7);
        }
        break;
      }
    }
    if (!tried) return check ? ply - MATE : 0;

    table.key[slot] = pos.hi;
    table.move[slot] = best;
    table.depth[slot] = depth;
    table.bound[slot] = top <= start ? UPPER : top >= beta ? LOWER : EXACT;
    table.score[slot] = top > MATE - 500 ? top + ply : top < 500 - MATE ? top - ply : top;
    return top;
  };

  // Deepen one ply at a time until the depth or time limit. Returns [{ move, score }], best first.
  // With `margin`, scores within that distance of the best are exact; the rest are upper bounds.
  Search.prototype.run = function (margin) {
    var pos = this.pos;
    var lines = pos.moves().map(function (m) { return { move: m, score: 0 }; });
    for (var depth = 1; depth <= this.maxDepth; depth++) {
      var best = -INFINITE, done = [];
      for (var i = 0; i < lines.length; i++) {
        pos.make(lines[i].move);
        var floor = Math.max(best - margin, -INFINITE);
        var score = pos.result() ? (pos.inCheck() && !pos.moves().length ? MATE - 1 : 0)
          : -this.alphaBeta(depth - 1, -INFINITE, -floor, 1, false);
        pos.undo();
        if (this.stopped) break;
        done.push({ move: lines[i].move, score: score });
        if (score > best) best = score;
      }
      // A stopped pass still counts for the moves it finished, as the previous best was searched first.
      if (done.length) {
        done.sort(function (a, b) { return b.score - a.score; });
        lines = done.concat(lines.slice(done.length));
      }
      if (this.stopped) break;
      this.depth = depth;
      if (Math.abs(best) > MATE - 500 && MATE - Math.abs(best) <= depth) break;
      if (now() - this.started > (this.deadline - this.started) * 0.55) break;
    }
    return lines;
  };

  // blunder: the chance of playing a bad move on purpose.
  var LEVELS = [
    { depth: 2, time: 600, blunder: 0.22 },
    { depth: 3, time: 1000, blunder: 0 },
    { depth: MAX_PLY, time: 1800, blunder: 0 }
  ];

  // Returns { move, score, depth, nodes, onPurpose }. The score is in centipawns for the side to move.
  function think(pos, level, random) {
    var settings = LEVELS[level], chance = random || Math.random;
    var opening = pos.history.length < 8;
    var search = new Search(pos, settings);
    var lines = search.run(settings.blunder ? INFINITE : opening ? 12 : 0);
    var best = lines[0], choice = best, onPurpose = false;

    if (settings.blunder && !opening && best.score > -900 && chance() < settings.blunder) {
      var bad = lines.filter(function (line) {
        var loss = best.score - line.score;
        return loss >= 150 && loss <= 1000 && line.score > -MATE / 2;
      });
      if (bad.length) {
        choice = bad[Math.floor(chance() * bad.length)];
        onPurpose = true;
      }
    }
    if (!onPurpose && opening) { // vary the first moves among near-equal ones
      var close = lines.filter(function (line) { return best.score - line.score <= 10; });
      choice = close[Math.floor(chance() * close.length)];
    }
    return { move: choice.move, score: choice.score, depth: search.depth, nodes: search.nodes, onPurpose: onPurpose };
  }

  root.ChessEngine = {
    Position: Position, Search: Search, think: think, evaluate: evaluate, uci: uci, from: from, to: to,
    promotion: promotion, name: name, square: square, MATE: MATE
  };
}(typeof self === 'undefined' ? globalThis : self));
