/* Perk Pop — deterministic, dependency-free match-three game engine. */
(function (root, factory) {
  'use strict';
  const Engine = factory();
  if (typeof module === 'object' && module.exports) module.exports = Engine;
  if (root) root.PerkEngine = Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SIZE = 7;
  const CELLS = SIZE * SIZE;
  const TYPES = 5;
  const METER_TARGET = 32;
  const SPECIALS = new Set([null, 'row', 'col', 'bomb', 'color']);
  const BOOSTERS = ['blast', 'color', 'shuffle', 'row', 'comet'];
  // Keep already-started version-one rounds intact when the campaign is tuned.
  // Only these exact historical targets/move limits are valid migration inputs.
  const LEGACY_LEVELS = [
    [1800,22], [2600,23], [3300,23], [3900,24], [4500,24], [5100,25],
    [5700,25], [6300,26], [7000,27], [7800,28], [8600,29], [9600,30]
  ];
  const LEVELS = Object.freeze([
    { level: 1, title: 'First Spark', target: 1800, moves: 22 },
    { level: 2, title: 'Gemma’s Garden', target: 2800, moves: 22 },
    { level: 3, title: 'Violet Vault', target: 3800, moves: 22 },
    { level: 4, title: 'Golden Hour', target: 4900, moves: 23 },
    { level: 5, title: 'Prism Party', target: 6000, moves: 23 },
    { level: 6, title: 'Cloud Castle', target: 7000, moves: 24 },
    { level: 7, title: 'Midnight Magic', target: 8000, moves: 24 },
    { level: 8, title: 'Diamond District', target: 9000, moves: 25 },
    { level: 9, title: 'Starfall', target: 9800, moves: 25 },
    { level: 10, title: 'Royal Reveal', target: 10600, moves: 26 },
    { level: 11, title: 'Supernova', target: 11400, moves: 27 },
    { level: 12, title: 'The Grand Perk', target: 12200, moves: 28 }
  ].map(Object.freeze));

  function integer(value, min, max) {
    return Number.isInteger(value) && value >= min && value <= max;
  }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function indexValid(index) { return integer(index, 0, CELLS - 1); }
  function adjacent(a, b) {
    return indexValid(a) && indexValid(b) &&
      (Math.abs(a - b) === SIZE || (Math.floor(a / SIZE) === Math.floor(b / SIZE) && Math.abs(a - b) === 1));
  }
  function swapCells(board, a, b) { const t = board[a]; board[a] = board[b]; board[b] = t; }
  function line(board, index, dx, dy) {
    if (!board[index]) return 0;
    const type = board[index].type;
    const x = index % SIZE, y = Math.floor(index / SIZE);
    let count = 1;
    for (const direction of [-1, 1]) {
      for (let step = 1; step < SIZE; step++) {
        const nx = x + dx * step * direction, ny = y + dy * step * direction;
        if (nx < 0 || nx >= SIZE || ny < 0 || ny >= SIZE) break;
        const tile = board[ny * SIZE + nx];
        if (!tile || tile.type !== type) break;
        count++;
      }
    }
    return count;
  }
  function matchAt(board, index) { return line(board, index, 1, 0) >= 3 || line(board, index, 0, 1) >= 3; }
  function specialSwap(board, a, b) {
    return board[a] && board[b] &&
      (board[a].special === 'color' || board[b].special === 'color' || (board[a].special && board[b].special));
  }
  function wouldMatch(board, a, b) {
    if (!adjacent(a, b) || !board[a] || !board[b]) return false;
    if (specialSwap(board, a, b)) return true;
    swapCells(board, a, b);
    const valid = matchAt(board, a) || matchAt(board, b);
    swapCells(board, a, b);
    return valid;
  }
  function findMove(board) {
    for (let i = 0; i < CELLS; i++) {
      if (i % SIZE < SIZE - 1 && wouldMatch(board, i, i + 1)) return { a: i, b: i + 1 };
      if (i < CELLS - SIZE && wouldMatch(board, i, i + SIZE)) return { a: i, b: i + SIZE };
    }
    return null;
  }
  function matches(board) {
    const runs = [];
    for (let orientation = 0; orientation < 2; orientation++) {
      for (let fixed = 0; fixed < SIZE; fixed++) {
        let start = 0;
        while (start < SIZE) {
          const getIndex = position => orientation === 0 ? fixed * SIZE + position : position * SIZE + fixed;
          const first = board[getIndex(start)];
          let end = start + 1;
          while (first && end < SIZE && board[getIndex(end)] && board[getIndex(end)].type === first.type) end++;
          if (first && end - start >= 3) {
            const indices = [];
            for (let p = start; p < end; p++) indices.push(getIndex(p));
            runs.push({ indices, orientation, length: end - start });
          }
          start = end;
        }
      }
    }
    const groups = [];
    for (const run of runs) {
      const joined = [];
      for (let n = 0; n < groups.length; n++) {
        if (run.indices.some(index => groups[n].indices.has(index))) joined.push(n);
      }
      if (!joined.length) groups.push({ indices: new Set(run.indices), runs: [run] });
      else {
        const group = groups[joined[0]];
        run.indices.forEach(index => group.indices.add(index));
        group.runs.push(run);
        for (let n = joined.length - 1; n > 0; n--) {
          const extra = groups[joined[n]];
          extra.indices.forEach(index => group.indices.add(index));
          group.runs.push(...extra.runs);
          groups.splice(joined[n], 1);
        }
      }
    }
    return groups;
  }
  function rowIndices(index) {
    const result = [], base = Math.floor(index / SIZE) * SIZE;
    for (let x = 0; x < SIZE; x++) result.push(base + x);
    return result;
  }
  function colIndices(index) {
    const result = [], x = index % SIZE;
    for (let y = 0; y < SIZE; y++) result.push(y * SIZE + x);
    return result;
  }
  function area(index, radius) {
    const result = [], x = index % SIZE, y = Math.floor(index / SIZE);
    for (let ny = Math.max(0, y - radius); ny <= Math.min(SIZE - 1, y + radius); ny++) {
      for (let nx = Math.max(0, x - radius); nx <= Math.min(SIZE - 1, x + radius); nx++) result.push(ny * SIZE + nx);
    }
    return result;
  }

  class Engine {
    constructor(options) {
      options = options && typeof options === 'object' ? options : {};
      this._rng = integer(options.seed, 0, 4294967295) ? options.seed >>> 0 : (Math.floor(Math.random() * 4294967295) >>> 0);
      if (!this._rng) this._rng = 305419896;
      this._nextId = 1;
      this.restored = false;
      if (options.state !== undefined && this._restore(options.state)) {
        this.restored = true;
        return;
      }
      const level = integer(options.level, 1, LEVELS.length) ? options.level : 1;
      const config = LEVELS[level - 1];
      this.state = {
        board: [], score: 0, moves: config.moves, moveLimit: config.moves, level,
        target: config.target, meter: 0,
        boosters: { blast: 1, color: 1, shuffle: 1, row: 1, comet: 1 },
        status: 'playing', stars: 0
      };
      this.state.board = this._freshBoard();
    }

    _random() {
      let x = this._rng;
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      this._rng = x >>> 0;
      return this._rng / 4294967296;
    }
    _number(max) { return Math.floor(this._random() * max); }
    _tile(type) { return { id: this._nextId++, type: type === undefined ? this._number(TYPES) : type, special: null }; }

    _freshBoard() {
      for (let attempt = 0; attempt < 100; attempt++) {
        const board = [];
        for (let i = 0; i < CELLS; i++) {
          const available = [];
          for (let type = 0; type < TYPES; type++) {
            if (i % SIZE >= 2 && board[i - 1].type === type && board[i - 2].type === type) continue;
            if (i >= SIZE * 2 && board[i - SIZE].type === type && board[i - SIZE * 2].type === type) continue;
            available.push(type);
          }
          board.push(this._tile(available[this._number(available.length)]));
        }
        if (findMove(board)) return board;
      }
      // A constructive final fallback guarantees both a clean board and a move.
      const preset = { 0: 0, 1: 1, 2: 0, 7: 2, 8: 0, 9: 3 };
      const board = [];
      for (let i = 0; i < CELLS; i++) {
        const available = [];
        for (let type = 0; type < TYPES; type++) {
          if (i % SIZE >= 2 && board[i - 1].type === type && board[i - 2].type === type) continue;
          if (i >= SIZE * 2 && board[i - SIZE].type === type && board[i - SIZE * 2].type === type) continue;
          available.push(type);
        }
        board.push(this._tile(Object.prototype.hasOwnProperty.call(preset, i) ? preset[i] : available[this._number(available.length)]));
      }
      return board;
    }

    snapshot() { return clone(this.state); }
    serialize() { return JSON.stringify({ version: 1, state: this.snapshot(), rng: this._rng, nextId: this._nextId }); }

    _restore(input) {
      try {
        const raw = typeof input === 'string' ? JSON.parse(input) : clone(input);
        if (!raw || typeof raw !== 'object' || (raw.version !== undefined && raw.version !== 1)) return false;
        const s = raw.state || raw;
        if (!s || !integer(s.level, 1, LEVELS.length)) return false;
        const config = LEVELS[s.level - 1];
        const historical = LEGACY_LEVELS[s.level - 1];
        const limit = s.target === config.target ? config.moves :
          s.target === historical[0] ? historical[1] : null;
        if (limit === null || (s.moveLimit !== undefined && s.moveLimit !== limit)) return false;
        // Version-one rounds predate the two new powers. Grant their starting
        // stock while preserving the existing three inventories exactly.
        const boosters = s.boosters && typeof s.boosters === 'object' ? Object.assign({}, s.boosters) : null;
        if (boosters) {
          for (const kind of ['row', 'comet']) {
            if (!Object.prototype.hasOwnProperty.call(boosters, kind)) boosters[kind] = 1;
          }
        }
        if (!Array.isArray(s.board) || s.board.length !== CELLS ||
          !integer(s.score, 0, 100000000) || !integer(s.moves, 0, limit) ||
          !integer(s.meter, 0, METER_TARGET - 1) ||
          !boosters || !BOOSTERS.every(name => integer(boosters[name], 0, 99)) ||
          !['playing', 'won', 'lost'].includes(s.status) || !integer(s.stars, 0, 3)) return false;
        const ids = new Set();
        for (const tile of s.board) {
          if (!tile || !integer(tile.id, 1, 1000000000) || ids.has(tile.id) || !integer(tile.type, 0, TYPES - 1) || !SPECIALS.has(tile.special)) return false;
          ids.add(tile.id);
        }
        if (s.status === 'playing' && (s.moves <= 0 || s.score >= s.target || s.stars !== 0)) return false;
        if (s.status === 'won' && (s.score < s.target || s.stars < 1)) return false;
        if (s.status === 'lost' && (s.moves !== 0 || s.score >= s.target || s.stars !== 0)) return false;
        if (matches(s.board).length || (s.status === 'playing' && !findMove(s.board))) return false;
        // Explicitly copy allowed fields; never retain arbitrary parsed properties.
        this.state = {
          board: s.board.map(tile => ({ id: tile.id, type: tile.type, special: tile.special })),
          score: s.score, moves: s.moves, moveLimit: limit, level: s.level, target: s.target,
          meter: s.meter, boosters: Object.fromEntries(BOOSTERS.map(kind => [kind, boosters[kind]])),
          status: s.status, stars: s.stars
        };
        this._nextId = Math.max(...ids) + 1;
        if (integer(raw.nextId, this._nextId, 1000000000)) this._nextId = raw.nextId;
        if (integer(raw.rng, 1, 4294967295)) this._rng = raw.rng >>> 0;
        return true;
      } catch (_) { return false; }
    }

    _frame(phase, extra) { return Object.assign({ phase }, this.snapshot(), extra || {}); }
    _active() { return this.state.status === 'playing' && this.state.moves > 0; }
    hint() { return this._active() ? findMove(this.state.board) : null; }

    swap(a, b) {
      if (!this._active()) return { ok: false, reason: 'finished', frames: [] };
      if (!adjacent(a, b)) return { ok: false, reason: 'adjacent', frames: [] };
      const board = this.state.board;
      const valid = wouldMatch(board, a, b);
      swapCells(board, a, b);
      if (!valid) {
        const frames = [this._frame('swap', { from: a, to: b })];
        swapCells(board, a, b);
        frames.push(this._frame('invalid', { from: b, to: a }));
        return { ok: false, reason: 'no-match', frames };
      }
      this.state.moves--;
      const frames = [this._frame('swap', { from: a, to: b })];
      const forced = new Set();
      const handled = new Set();
      const first = board[a], second = board[b];
      if (first.special === 'color' || second.special === 'color') {
        if (first.special === 'color' && second.special === 'color') {
          for (let i = 0; i < CELLS; i++) forced.add(i);
          handled.add(a); handled.add(b);
        } else {
          const colorIndex = first.special === 'color' ? a : b;
          const otherIndex = colorIndex === a ? b : a;
          const other = board[otherIndex];
          handled.add(colorIndex);
          for (let i = 0; i < CELLS; i++) {
            if (board[i].type === other.type && i !== colorIndex) {
              if (other.special) board[i].special = other.special;
              forced.add(i);
            }
          }
          forced.add(a); forced.add(b);
        }
      } else if (first.special && second.special) {
        handled.add(a); handled.add(b);
        if (first.special === 'bomb' && second.special === 'bomb') area(b, 2).forEach(i => forced.add(i));
        else if (first.special === 'bomb' || second.special === 'bomb') {
          const x = b % SIZE, y = Math.floor(b / SIZE);
          for (let offset = -1; offset <= 1; offset++) {
            if (y + offset >= 0 && y + offset < SIZE) rowIndices((y + offset) * SIZE).forEach(i => forced.add(i));
            if (x + offset >= 0 && x + offset < SIZE) colIndices(x + offset).forEach(i => forced.add(i));
          }
        } else {
          rowIndices(b).forEach(i => forced.add(i));
          colIndices(b).forEach(i => forced.add(i));
        }
        forced.add(a); forced.add(b);
      }
      this._resolve(frames, forced, handled, [b, a], true);
      this._finish(frames);
      return { ok: true, frames };
    }

    booster(kind, index) {
      if (!this._active()) return { ok: false, reason: 'finished', frames: [] };
      if (!BOOSTERS.includes(kind)) return { ok: false, reason: 'booster', frames: [] };
      if (this.state.boosters[kind] < 1) return { ok: false, reason: 'empty', frames: [] };
      if (kind !== 'shuffle' && !indexValid(index)) return { ok: false, reason: 'target', frames: [] };
      this.state.boosters[kind]--;
      const frames = [this._frame('boost', { booster: kind, index: indexValid(index) ? index : null })];
      if (kind === 'shuffle') this._shuffle(frames, 'booster');
      else {
        let affected;
        if (kind === 'blast') affected = area(index, 1);
        else if (kind === 'row') affected = rowIndices(index);
        else if (kind === 'comet') affected = [...rowIndices(index), ...colIndices(index)];
        else affected = this._typeIndices(this.state.board[index].type);
        const forced = new Set(affected);
        // Free powers never refill the meter, including their follow-on
        // cascades. Every mystery award therefore requires finite normal moves.
        this._resolve(frames, forced, new Set(), [], false);
      }
      this._finish(frames);
      return { ok: true, frames };
    }

    _typeIndices(type) {
      const result = [];
      this.state.board.forEach((tile, index) => { if (tile && tile.type === type) result.push(index); });
      return result;
    }
    _commonType() {
      const counts = Array(TYPES).fill(0);
      this.state.board.forEach(tile => { if (tile) counts[tile.type]++; });
      return counts.indexOf(Math.max(...counts));
    }

    _resolve(frames, firstForced, firstHandled, preferred, chargeMeter) {
      let forced = firstForced || new Set();
      let handled = firstHandled || new Set();
      let combo = 0;
      for (;;) {
        const groups = matches(this.state.board);
        if (!groups.length && !forced.size) break;
        combo++;
        if (combo > 40) {
          this._shuffle(frames, 'cascade-limit');
          break;
        }
        const created = [], protectedCells = new Set();
        const clear = new Set(forced);
        // Only regular match waves create new specials, not externally forced blasts.
        for (const group of groups) {
          group.indices.forEach(index => clear.add(index));
          let special = null;
          if (group.runs.some(run => run.length >= 5)) special = 'color';
          else if (group.runs.some(run => run.orientation === 0) && group.runs.some(run => run.orientation === 1)) special = 'bomb';
          else {
            const four = group.runs.find(run => run.length === 4);
            if (four) special = four.orientation === 0 ? 'row' : 'col';
          }
          if (special && !forced.size) {
            const cells = [...group.indices];
            const choices = [...(preferred || []), cells[Math.floor(cells.length / 2)], ...cells];
            const anchor = choices.find(index => group.indices.has(index) && this.state.board[index] && !this.state.board[index].special);
            if (anchor !== undefined) {
              this.state.board[anchor].special = special;
              protectedCells.add(anchor);
              clear.delete(anchor);
              created.push(anchor);
            }
          }
        }
        // Specials activate once per wave; their effects can trigger other specials.
        const queue = [...clear];
        for (let q = 0; q < queue.length; q++) {
          const index = queue[q];
          if (protectedCells.has(index) || handled.has(index)) continue;
          handled.add(index);
          const tile = this.state.board[index];
          if (!tile || !tile.special) continue;
          let affected = [];
          if (tile.special === 'row') affected = rowIndices(index);
          else if (tile.special === 'col') affected = colIndices(index);
          else if (tile.special === 'bomb') affected = area(index, 1);
          else if (tile.special === 'color') affected = this._typeIndices(this._commonType());
          for (const cell of affected) {
            if (!protectedCells.has(cell) && !clear.has(cell)) { clear.add(cell); queue.push(cell); }
          }
        }
        protectedCells.forEach(index => clear.delete(index));
        const cleared = [...clear].filter(index => this.state.board[index]);
        if (!cleared.length) break;
        const points = Math.round(cleared.length * 30 * Math.min(1 + (combo - 1) * 0.35, 3.1) + created.length * 60);
        this.state.score += points;
        if (chargeMeter) this.state.meter += cleared.length;
        const rewards = [];
        while (this.state.meter >= METER_TARGET) {
          this.state.meter -= METER_TARGET;
          const choices = BOOSTERS.filter(kind => this.state.boosters[kind] < 99);
          if (choices.length) {
            const reward = choices[this._number(choices.length)];
            this.state.boosters[reward]++;
            rewards.push(reward);
          }
        }
        frames.push(this._frame('clear', { cleared, created, combo, points, meterEligible: !!chargeMeter }));
        cleared.forEach(index => { this.state.board[index] = null; });
        this._fall();
        frames.push(this._frame('fall', { combo }));
        for (const reward of rewards) frames.push(this._frame('reward', { reward, combo }));
        forced = new Set(); handled = new Set(); preferred = [];
      }
    }

    _fall() {
      const board = this.state.board;
      for (let x = 0; x < SIZE; x++) {
        const kept = [];
        for (let y = SIZE - 1; y >= 0; y--) if (board[y * SIZE + x]) kept.push(board[y * SIZE + x]);
        for (let y = SIZE - 1; y >= 0; y--) board[y * SIZE + x] = kept[SIZE - 1 - y] || this._tile();
      }
    }

    _shuffle(frames, reason) {
      const original = this.state.board.slice();
      const signature = original.map(tile => tile && tile.id).join(',');
      let next = null;
      for (let attempt = 0; attempt < 350; attempt++) {
        const candidate = original.slice();
        for (let i = candidate.length - 1; i > 0; i--) {
          const j = this._number(i + 1);
          swapCells(candidate, i, j);
        }
        if (candidate.map(tile => tile && tile.id).join(',') !== signature && !matches(candidate).length && findMove(candidate)) { next = candidate; break; }
      }
      if (!next) {
        next = this._freshBoard();
        const specialTypes = original.filter(tile => tile && tile.special).map(tile => tile.special);
        const slots = Array.from({ length: CELLS }, (_, i) => i);
        for (const special of specialTypes) {
          const position = this._number(slots.length);
          const index = slots.splice(position, 1)[0];
          next[index].special = special;
        }
      }
      this.state.board = next;
      frames.push(this._frame('shuffle', { reason: reason || 'no-moves' }));
    }

    _finish(frames) {
      if (this.state.score >= this.state.target) {
        this.state.status = 'won';
        const movesFraction = this.state.moves / this.state.moveLimit;
        this.state.stars = this.state.score >= this.state.target * 1.3 || movesFraction >= 0.35 ? 3 :
          this.state.score >= this.state.target * 1.1 || movesFraction >= 0.15 ? 2 : 1;
      } else if (this.state.moves <= 0) {
        this.state.moves = 0;
        this.state.status = 'lost';
        this.state.stars = 0;
      } else if (!findMove(this.state.board)) this._shuffle(frames, 'no-moves');
      frames.push(this._frame('end'));
    }
  }

  Engine.SIZE = SIZE;
  Engine.TYPES = TYPES;
  Engine.METER_TARGET = METER_TARGET;
  Engine.LEVELS = LEVELS;
  Engine.BOOSTERS = Object.freeze(BOOSTERS.slice());
  return Engine;
});
