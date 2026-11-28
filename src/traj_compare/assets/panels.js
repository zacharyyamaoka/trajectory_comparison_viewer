/* Panels at the playhead (traj_compare.panels, 2026-11-27): what a run view shows besides curves.
 *
 *   - the step band `[data-tc-step-band]` above the stage and the tabs: one row per StepTrack, one block per StepSpan on
 *     the run's clock, a line at the playhead, and under it each track's current block written out whole (a block is
 *     rarely wide enough for its text). Click a block: go to its start. Press and drag on the rows: scrub.
 *   - a PlayheadTable tab `[data-tc-playhead-table]`: one table read at the playhead (a constant, the newest sample at
 *     or before it, or the value in force since its last change).
 *   - a TimeTable tab `[data-tc-time-table]`: time-stamped rows; the newest at or before the playhead is marked (per
 *     level), later rows are dim, a click goes to the row's time; deeper levels fold; kinds have filter chips.
 *
 * WHY here and not in a page of its own (Zach, 2026-11-27, the JointCommandSequence viewer: "grow it out of Trajectory
 * Comparison ... reduce as much code duplication as possible"): the 3D, the plots, the tabs and the time lane are
 * plots.js's; this file adds only what a recorded procedure has on top, and everything it draws follows the page's one
 * transport (page.transport: eff() is the hovered time, else the committed one, else the end of the run).
 *
 * plots.js calls TrajComparePanels.band(page, root) from buildPage and TrajComparePanels.tab(page, record, host, panel)
 * the first time a panel tab opens. Text is the caller's, shown as given: a long cell wraps, it is never cut.
 */
var TrajComparePanels = (function () {
  'use strict';

  var KIND_COLOURS = 8;  // .tc-pn-k0 ... k7 (style.css), assigned to kinds in the order they first appear

  function el(tag, className, parent, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    if (parent) parent.appendChild(node);
    return node;
  }
  function store(key, value) { try { localStorage.setItem('traj-compare:panel:' + key, JSON.stringify(value)); } catch (e) {} }
  function recall(key, fallback) {
    try {
      var raw = localStorage.getItem('traj-compare:panel:' + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function now(page) { return page.transport ? page.transport.eff() : 0; }
  function goTo(page, time) {
    if (!page.transport) return;
    page.transport.pause();
    page.transport.setScrub(time);
  }
  // the index of the last entry of a sorted list whose time (read by ``at``) is <= ``time``; -1 before the first
  function lastAtOrBefore(list, time, at) {
    var lo = 0, hi = list.length - 1, hit = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (at(list[mid]) <= time + 1e-9) { hit = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return hit;
  }
  function niceStep(span, px) {
    var raw = span / Math.max(1, px / 70);
    var power = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var mantissa = raw / power;
    return (mantissa <= 1 ? 1 : mantissa <= 2 ? 2 : mantissa <= 5 ? 5 : 10) * power;
  }
  function seconds(value) { return (Math.round(value * 1000) / 1000).toFixed(value % 1 === 0 ? 1 : value < 10 ? 2 : 1); }

  /* ---------------- the step band ---------------- */

  // ``given`` (a PanelTab's tracks) draws the band inside a tab; without it, the comparison's own tracks above the stage
  function band(page, root, given) {
    var tracks = given || (page.data.panels && page.data.panels.tracks) || [];
    if (!tracks.length || !page.transport) return null;
    var transport = page.transport;
    var t0 = transport.tMin, t1 = transport.tMax, length = Math.max(t1 - t0, 1e-9);
    var host = el('section', 'tc-pn-band' + (given ? ' in-tab' : ''), root);
    host.setAttribute('data-tc-step-band', '');
    host.setAttribute('aria-label', 'Steps over time');

    var kinds = [];
    tracks.forEach(function (track) {
      track.spans.forEach(function (span) { if (span.kind && kinds.indexOf(span.kind) === -1) kinds.push(span.kind); });
    });
    function kindClass(span) {
      return span.kind ? ' tc-pn-k' + (kinds.indexOf(span.kind) % KIND_COLOURS) : ' tc-pn-k0';
    }

    var rowsEl = el('div', 'tc-pn-rows', host);
    var records = tracks.map(function (track, index) {
      var row = el('div', 'tc-pn-row', rowsEl);
      row.setAttribute('data-tc-step-track', track.title);
      var name = el('div', 'tc-pn-name', row);
      el('span', 'tc-pn-name-title', name, track.title);
      if (track.words) el('span', 'tc-pn-name-words', name, track.words);
      var lane = el('div', 'tc-pn-lane' + (track.mono ? ' mono' : ''), row);
      var blocks = track.spans.map(function (span) {
        var instant = span.t1 - span.t0 <= 1e-9;
        var block = el('button', 'tc-pn-span' + kindClass(span) + (instant ? ' instant' : '') +
          (span.tone ? ' tone-' + span.tone : ''), lane, instant ? '' : span.label);
        block.type = 'button';
        block.setAttribute('data-tc-step', span.label);
        block.style.left = ((span.t0 - t0) / length * 100) + '%';
        if (!instant) block.style.width = ((span.t1 - span.t0) / length * 100) + '%';
        block.title = span.label + (span.detail ? '\n' + span.detail : '') + '\n' + seconds(span.t0) +
          (instant ? ' s' : ' – ' + seconds(span.t1) + ' s') + (span.kind ? ' · ' + span.kind : '');
        if (span.color) { block.style.background = span.color; block.style.borderColor = span.color; }
        block.addEventListener('click', function (event) { event.stopPropagation(); goTo(page, span.t0); });
        return block;
      });
      return { track: track, index: index, lane: lane, blocks: blocks, current: -2 };
    });

    // the ruler under the rows, on the rows' own x pixels
    var rulerRow = el('div', 'tc-pn-row tc-pn-ruler-row', rowsEl);
    el('div', 'tc-pn-name', rulerRow, 't [s]');
    var ruler = el('div', 'tc-pn-lane tc-pn-ruler', rulerRow);
    function paintRuler() {
      ruler.textContent = '';
      var width = ruler.clientWidth || 600;
      var step = niceStep(length, width);
      for (var tick = Math.ceil(t0 / step) * step; tick <= t1 + 1e-9; tick += step) {
        var mark = el('span', 'tc-pn-tick', ruler, (Math.round(tick * 1000) / 1000).toString());
        mark.style.left = ((tick - t0) / length * 100) + '%';
      }
    }
    var line = el('div', 'tc-pn-line', rowsEl);
    line.setAttribute('data-tc-step-line', '');
    var ghost = el('div', 'tc-pn-line ghost', rowsEl);

    // press and drag on the rows: scrub (a click on a block goes to its start instead)
    function timeAt(clientX) {
      var box = records[0].lane.getBoundingClientRect();
      return t0 + Math.min(1, Math.max(0, (clientX - box.left) / Math.max(box.width, 1))) * length;
    }
    rowsEl.addEventListener('pointerdown', function (event) {
      if (event.button !== 0 || (event.target.closest && event.target.closest('.tc-pn-span, .tc-pn-name'))) return;
      event.preventDefault();
      goTo(page, timeAt(event.clientX));
      function move(moveEvent) { transport.setScrub(timeAt(moveEvent.clientX)); }
      function up() {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      }
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });

    // under the band: each track's current block, written out whole
    var readout = el('div', 'tc-pn-readout', host);
    readout.setAttribute('data-tc-step-readout', '');
    var lines = records.map(function (record) {
      var row = el('div', 'tc-pn-read-row', readout);
      row.setAttribute('data-tc-step-now', record.track.title);
      el('span', 'tc-pn-read-name', row, record.track.title);
      var body = el('span', 'tc-pn-read-body', row);
      return {
        row: row,
        count: el('span', 'tc-pn-read-count', body),
        label: el(record.track.mono ? 'code' : 'strong', 'tc-pn-read-label', body),
        detail: el('span', 'tc-pn-read-detail', body),
      };
    });
    // one line when no track has a block at the playhead (between steps, after the last one), instead of a "nothing"
    // line per track: six tracks of two goals said it six times
    var idle = el('div', 'tc-pn-read-row tc-pn-idle', readout);
    idle.setAttribute('data-tc-step-idle', '');
    el('span', 'tc-pn-read-name', idle, '');
    el('span', 'tc-pn-read-body tc-pn-read-detail', idle, 'nothing running at this time');
    if (kinds.length > 1) {
      var legend = el('div', 'tc-pn-legend', host);
      kinds.forEach(function (kind, index) {
        var item = el('span', 'tc-pn-legend-item', legend);
        el('span', 'tc-pn-swatch tc-pn-k' + (index % KIND_COLOURS), item);
        item.appendChild(document.createTextNode(kind));
      });
    }

    // the block the playhead is on: the last one, in the track's order, that holds ``time``
    function currentOf(spans, time) {
      var hit = -1;
      for (var i = 0; i < spans.length; i++) {
        if (spans[i].t0 > time + 1e-9) break;
        if (time <= spans[i].t1 + 1e-9) hit = i;
      }
      return hit;
    }
    function place(element, time) {
      var lane = records[0].lane;
      var x = lane.offsetLeft + (time - t0) / length * lane.clientWidth;
      element.style.left = x + 'px';
    }
    function paint() {
      var time = now(page);
      place(line, time);
      var hover = transport.hoverT;
      ghost.style.display = hover === null || hover === undefined ? 'none' : '';
      if (hover !== null && hover !== undefined) { place(ghost, hover); place(line, transport.t === null ? t1 : transport.t); }
      records.forEach(function (record, index) {
        var spans = record.track.spans;
        var current = currentOf(spans, time);
        if (current === record.current) return;
        if (record.current >= 0) record.blocks[record.current].classList.remove('now');
        if (current >= 0) record.blocks[current].classList.add('now');
        record.current = current;
        var span = current >= 0 ? spans[current] : null;
        lines[index].row.hidden = !span;
        lines[index].count.textContent = span ? (current + 1) + ' of ' + spans.length : '';
        lines[index].label.textContent = span ? span.label : '';
        lines[index].detail.textContent = span ? span.detail : '';
      });
      idle.hidden = records.some(function (record) { return record.current >= 0; });
    }
    transport.onChange(paint);
    window.addEventListener('resize', function () { paintRuler(); paint(); });
    paintRuler();
    paint();
    // the rows have no width until the page is laid out
    if (window.requestAnimationFrame) requestAnimationFrame(function () { paintRuler(); paint(); });
    // in a tab the rows get their width only when the tab is shown: lay the ruler and the line out again then
    return { paint: function () { paintRuler(); paint(); } };
  }

  /* ---------------- a table read at the playhead ---------------- */

  function numberText(value, column) {
    if (value === null || value === undefined) return '—';
    if (typeof value !== 'number') return String(value);
    var text = value.toFixed(column.decimals);
    if (parseFloat(text) === 0) text = (0).toFixed(column.decimals);  // never "-0.00"
    return (column.signed && parseFloat(text) > 0 ? '+' : '') + text;
  }

  function playheadTable(page, record, host, panel) {
    var block = el('div', 'tc-pn-table-wrap', host);
    block.setAttribute('data-tc-playhead-table', panel.id);
    var clock = el('p', 'tc-pn-clock', block);
    var table = el('table', 'tc-pn-table tc-pn-playhead', block);
    var head = el('thead', '', table);
    var groups = el('tr', 'tc-pn-groups', head);
    el('th', '', groups);
    var anyGroup = panel.columns.some(function (column) { return column.group; });
    var last = null;
    panel.columns.forEach(function (column) {
      if (last && last.group === column.group) { last.cell.colSpan += 1; return; }
      last = { group: column.group, cell: el('th', column.group ? 'group' : '', groups, column.group) };
    });
    if (!anyGroup) groups.hidden = true;
    var titles = el('tr', '', head);
    el('th', 'row-title', titles, panel.row_title);
    panel.columns.forEach(function (column, index) {
      var th = el('th', (index && panel.columns[index - 1].group !== column.group) ? 'group-start' : '', titles, column.title);
      if (column.unit) el('span', 'unit', th, ' [' + column.unit + ']');
      if (column.words) th.title = column.words;
    });
    var body = el('tbody', '', table);
    var cells = panel.rows.map(function (rowTitle, rowIndex) {
      var tr = el('tr', '', body);
      tr.setAttribute('data-tc-row', rowTitle);
      el('th', 'row-title', tr, rowTitle);
      return panel.columns.map(function (column, index) {
        var td = el('td', (column.mono ? 'mono ' : '') + ((index && panel.columns[index - 1].group !== column.group) ? 'group-start' : ''), tr);
        td.setAttribute('data-tc-cell', column.title);
        var cell = column.cells[rowIndex];
        if ('c' in cell) {
          td.textContent = numberText(cell.c === '' ? null : cell.c, column);
          td.classList.add(typeof cell.c === 'number' ? 'num' : 'text');
          td.classList.add('const');
        } else {
          // a value in force since its last change is a number when every change is one (a cap, a gain)
          var numeric = 's' in cell || (cell.k.length > 0 && cell.k.every(function (change) {
            return change[1] === null || typeof change[1] === 'number';
          })) || (cell.k.length === 0 && column.cells.some(function (other) { return 's' in other; }));
          td.classList.add(numeric ? 'num' : 'text');
        }
        return { td: td, cell: cell, column: column, shown: undefined };
      });
    });
    if (panel.description) el('p', 'tc-pn-note', block, panel.description);

    function paint() {
      if (record.panel.hidden) return;
      var time = now(page);
      clock.textContent = 'at t = ' + time.toFixed(2) + ' s' +
        (page.transport && page.transport.hoverT !== null && page.transport.hoverT !== undefined ? ' (hovered)' : '');
      var sample = panel.t ? lastAtOrBefore(panel.t, time, function (value) { return value; }) : -1;
      cells.forEach(function (row) {
        row.forEach(function (entry) {
          var cell = entry.cell, value, tone = '';
          if ('c' in cell) return;
          if ('s' in cell) {
            value = sample < 0 ? null : cell.s[sample];
          } else {
            var index = lastAtOrBefore(cell.k, time, function (change) { return change[0]; });
            value = index < 0 ? null : cell.k[index][1];
            tone = index < 0 ? '' : cell.k[index][2];
          }
          var key = value + '|' + tone;
          if (key === entry.shown) return;
          entry.shown = key;
          entry.td.textContent = numberText(value, entry.column);
          entry.td.setAttribute('data-tone', tone || '');
        });
      });
    }
    if (page.transport) page.transport.onChange(paint);
    record.paints.push(paint);
    paint();
  }

  /* ---------------- a table of time-stamped rows ---------------- */

  function timeTable(page, record, host, panel) {
    if (panel.layouts) return layoutTable(page, record, host, panel);
    var block = el('div', 'tc-pn-table-wrap', host);
    block.setAttribute('data-tc-time-table', panel.id);
    var hidden = {};
    var folded = {};
    if (panel.kinds.length) {
      var chips = el('div', 'tc-pn-chips', block);
      el('span', 'tc-pn-chips-label', chips, 'show');
      panel.kinds.forEach(function (kind) {
        hidden[kind[0]] = recall(panel.id + ':hide:' + kind[0], false);
        var chip = el('button', 'tc-pn-chip', chips, kind[1]);
        chip.type = 'button';
        chip.setAttribute('data-tc-kind', kind[0]);
        chip.setAttribute('aria-pressed', hidden[kind[0]] ? 'false' : 'true');
        chip.onclick = function () {
          hidden[kind[0]] = !hidden[kind[0]];
          chip.setAttribute('aria-pressed', hidden[kind[0]] ? 'false' : 'true');
          store(panel.id + ':hide:' + kind[0], hidden[kind[0]]);
          show();
          paint(true);
        };
      });
    }
    var scroll = el('div', 'tc-pn-scroll', block);
    var table = el('table', 'tc-pn-table tc-pn-times', scroll);
    var titles = el('tr', '', el('thead', '', table));
    el('th', 'time', titles, 't [s]');
    panel.columns.forEach(function (column) { el('th', '', titles, column); });
    var body = el('tbody', '', table);
    var deepest = panel.rows.reduce(function (most, row) { return Math.max(most, row.level); }, 0);
    if (deepest > 0) table.classList.add('outline');  // rows fold: the top level reads as headings
    var rows = panel.rows.map(function (row, index) {
      var next = panel.rows[index + 1];
      var parent = !!next && next.level > row.level;
      var tr = el('tr', 'level-' + row.level + (row.tone ? ' tone-' + row.tone : ''), body);
      tr.setAttribute('data-tc-time-row', index);
      if (row.kind) tr.setAttribute('data-kind', row.kind);
      el('td', 'time', tr, row.t === null ? '—' : row.t.toFixed(row.t < 100 ? 3 : 2));  // null: it never happened
      row.cells.forEach(function (text, column) {
        var td = el('td', panel.mono.indexOf(column) !== -1 ? 'mono' : '', tr);
        if (column === 0 && deepest > 0) {
          td.style.paddingLeft = (8 + row.level * 18) + 'px';
          var twist = el('button', 'tc-pn-twist' + (parent ? '' : ' leaf'), td, parent ? '▾' : '');
          twist.type = 'button';
          if (parent) {
            twist.setAttribute('aria-label', 'fold or unfold the rows under this one');
            twist.onclick = function (event) {
              event.stopPropagation();
              folded[index] = !folded[index];
              twist.textContent = folded[index] ? '▸' : '▾';
              show();
            };
            if (row.level >= panel.open_level) { folded[index] = true; twist.textContent = '▸'; }
          }
        }
        // in the tree column the text is a block beside its twist, so a wrapped line stays under its own first line
        if (column === 0 && deepest > 0) el('span', 'tc-pn-treetext', td, text);
        else td.appendChild(document.createTextNode(text));
      });
      tr.addEventListener('click', function () { if (row.t !== null) goTo(page, row.t); });
      return { row: row, tr: tr, state: '' };
    });
    if (panel.description) el('p', 'tc-pn-note', block, panel.description);

    // a row is drawn when its kind is not filtered out and no row above it, of a lower level, is folded
    function show() {
      var closedBelow = null;  // the level of the nearest folded ancestor
      rows.forEach(function (entry, index) {
        var level = entry.row.level;
        if (closedBelow !== null && level <= closedBelow) closedBelow = null;
        entry.tr.hidden = closedBelow !== null || !!hidden[entry.row.kind];
        if (closedBelow === null && folded[index]) closedBelow = level;
      });
    }

    // per level, the newest row at or before the playhead that has not ended is "now"; a row after it is "later"
    function paint() {
      if (record.panel.hidden) return;
      var time = now(page);
      var current = {};
      rows.forEach(function (entry, index) {
        var row = entry.row;
        if (row.t === null || row.t > time + 1e-9) return;
        if (row.end !== null && row.end !== undefined && time > row.end + 1e-9) return;
        current[row.level] = index;
      });
      // a deeper "now" only counts under the current row above it
      rows.forEach(function (entry, index) {
        var state = (entry.row.t === null || entry.row.t > time + 1e-9) ? 'later' : (current[entry.row.level] === index ? 'now' : '');
        if (state === entry.state) return;
        entry.state = state;
        entry.tr.classList.toggle('now', state === 'now');
        entry.tr.classList.toggle('later', state === 'later');
      });
    }
    if (page.transport) page.transport.onChange(paint);
    record.paints.push(paint);
    show();
    paint();
  }

  /* ---------------- an outline drawn five ways (TimeTable(layouts=True), round 5) ----------------
   *
   * Zach, 2026-11-28, on the recipe tree (Step › As Written › Primitive): "Please show 5 different ways to layout the
   * same information." Every layout keeps the three levels (his: he likes the depth) and the time column, folds the
   * same way and marks the row at the playhead the same way; they differ only in how a row says what it is. Picked in
   * the bottom-right drop-down `[data-tc-tree-layout-pick]`, remembered (his standing rule for variants: an in-app
   * drop-down, never a URL flag). Layout 1 is the recommendation. Temporary: the four not picked go once he picks.
   *
   *   1 python  Python outline: a # column, each As Written line as highlighted Python, each primitive as a kind badge
   *             and its compact Python call (its set fields only, angles as deg(...)).
   *   2 grid    Field columns: one fixed column per field a primitive can carry (joint, mode, target, speed, cap,
   *             feedforward, waits and rules), one line per joint.
   *   3 chips   Chips: each field a small key / value pill on the primitive's row.
   *   4 detail  Outline + detail panel: a short tree; the row at the playhead (or the one clicked) written out in full
   *             beside it, as Python and as a key / value table.
   *   5 source  Annotated source: the recipe read as the Python file it is, step(...) around its lines, each line's
   *             primitives as comments under it.
   *
   * Joint names: with aliases (J2 = Joint("elbow")), a switch between the short names and the real ones wherever a
   * layout names a joint. A line As Written is never rewritten: it is shown exactly as typed. */

  var TREE_LAYOUTS = [
    { id: 'python', name: 'Python outline' },
    { id: 'grid', name: 'Field columns' },
    { id: 'chips', name: 'Chips' },
    { id: 'detail', name: 'Outline + detail panel' },
    { id: 'source', name: 'Annotated source' },
  ];
  var layoutTables = [];
  function treeLayout() {
    var chosen = recall('tree-layout', 'python');
    return TREE_LAYOUTS.some(function (entry) { return entry.id === chosen; }) ? chosen : 'python';
  }
  function ensureTreeLayoutPicker() {
    if (document.querySelector('[data-tc-tree-layout-pick]')) return;
    var box = el('label', 'tc-variant-pick', document.body);
    box.setAttribute('data-tc-tree-layout-pick', '');
    box.title = 'The recipe tree: five layouts of the same rows to compare (temporary, remembered)';
    box.appendChild(document.createTextNode('Recipe tree'));
    var select = el('select', '', box);
    TREE_LAYOUTS.forEach(function (entry, index) {
      var option = el('option', '', select, (index + 1) + ' · ' + entry.name + (index === 0 ? ' (recommended)' : ''));
      option.value = entry.id;
    });
    select.value = treeLayout();
    select.addEventListener('change', function () {
      store('tree-layout', select.value);
      layoutTables.forEach(function (table) { table.render(); });
    });
  }

  // Python, highlighted: comments, strings, numbers, keywords, calls, names, punctuation. Text is never changed.
  var PY_TOKEN = /(#[^\n]*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b)|(\b(?:True|False|None|and|or|not|in|is|lambda|def|return|for|if|else)\b)|([A-Za-z_]\w*)(?=\s*\()|([A-Za-z_]\w*)|([()[\]{},.=+\-*/:<>→;])/g;
  var PY_CLASSES = ['com', 'str', 'num', 'kw', 'fn', 'name', 'op'];
  function python(parent, code, names) {
    String(code).split('\n').forEach(function (line, index) {
      var holder = el('span', 'tc-py-line', parent);
      var last = 0, match;
      PY_TOKEN.lastIndex = 0;
      while ((match = PY_TOKEN.exec(line)) !== null) {
        if (match.index > last) holder.appendChild(document.createTextNode(line.slice(last, match.index)));
        var group = 1;
        while (group < match.length && match[group] === undefined) group += 1;
        var kind = PY_CLASSES[group - 1];
        if (kind === 'name' && names && names[match[0]]) kind = 'var';
        el('span', 'tc-py-' + kind, holder, match[0]);
        last = PY_TOKEN.lastIndex;
      }
      if (last < line.length) holder.appendChild(document.createTextNode(line.slice(last)));
    });
    return parent;
  }

  function layoutTable(page, record, host, panel) {
    ensureTreeLayoutPicker();
    var block = el('div', 'tc-pn-table-wrap tc-pn-tree', host);
    block.setAttribute('data-tc-time-table', panel.id);
    var aliases = panel.aliases || {};
    var realNames = Object.keys(aliases).sort(function (a, b) { return b.length - a.length; });
    var shortNames = {};
    realNames.forEach(function (name) { shortNames[aliases[name]] = name; });
    var state = { names: recall(panel.id + ':names', 'short'), folded: {}, selected: null, selectedAt: null };
    var bar = el('div', 'tc-pn-chips', block);
    var namesChip = null;
    if (realNames.length) {
      namesChip = el('button', 'tc-pn-chip', bar, '');
      namesChip.type = 'button';
      namesChip.setAttribute('data-tc-toggle', 'names');
      namesChip.title = 'Joint names: the short names (' + realNames.map(function (n) { return aliases[n] + ' = ' + n; })
        .join(', ') + ') or the real ones. A line As Written is always shown as it was typed.';
      namesChip.onclick = function () {
        state.names = state.names === 'short' ? 'real' : 'short';
        store(panel.id + ':names', state.names);
        render();
      };
    }
    if (panel.preamble) {
      var pre = el('pre', 'tc-py tc-pn-preamble', block);
      pre.setAttribute('data-tc-tree-preamble', '');
      python(pre, panel.preamble, shortNames);
    }
    var body = el('div', 'tc-pn-tree-body', block);
    if (panel.description) el('p', 'tc-pn-note', block, panel.description);

    function escapeRegex(text) { return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    var wordPattern = realNames.length ? new RegExp('(^|[^\\w])(' + realNames.map(escapeRegex).join('|') + ')(?![\\w])', 'g') : null;
    var stringPattern = realNames.length ? new RegExp('"(' + realNames.map(escapeRegex).join('|') + ')"', 'g') : null;
    function short() { return state.names === 'short' && realNames.length; }
    function words(text) {  // a joint named in prose or a cell
      if (!short()) return text;
      return String(text).replace(wordPattern, function (all, before, name) { return before + aliases[name]; });
    }
    function code(text) {   // a joint named in generated code: "elbow" -> J2 (the variable it was declared as)
      if (!short()) return text;
      return String(text).replace(stringPattern, function (all, name) { return aliases[name]; });
    }
    function groups(fields) {  // [key, value] pairs -> one group per "joint" (the rest, before any joint, first)
      var out = [{ joint: '', fields: [] }];
      (fields || []).forEach(function (pair) {
        if (pair[0] === 'joint') out.push({ joint: pair[1], fields: [] });
        else out[out.length - 1].fields.push(pair);
      });
      return out.filter(function (group) { return group.joint || group.fields.length; });
    }
    function badge(parent, row) {
      if (!row.badge) return;
      el('span', 'tc-pn-badge tc-pn-badge-' + row.badge.toLowerCase(), parent, row.badge);
    }
    function treeText(td, row, index, parentRow) {
      var level = row.level;
      td.classList.add('tree');
      td.style.paddingLeft = (8 + level * 18) + 'px';
      var twist = el('button', 'tc-pn-twist' + (parentRow ? '' : ' leaf'), td, parentRow ? (state.folded[index] ? '▸' : '▾') : '');
      twist.type = 'button';
      if (parentRow) {
        twist.setAttribute('aria-label', 'fold or unfold the rows under this one');
        twist.onclick = function (event) {
          event.stopPropagation();
          state.folded[index] = !state.folded[index];
          twist.textContent = state.folded[index] ? '▸' : '▾';
          show();
        };
      }
      var text = el('span', 'tc-pn-treetext', td);
      text.setAttribute('data-tc-tree-text', String(level));
      return text;
    }
    function stepText(holder, row) { holder.classList.add('step'); holder.textContent = row.cells[0]; }
    function writtenText(holder, row) {
      holder.classList.add('tc-py', 'written');
      python(holder, row.code || row.cells[0], shortNames);
    }
    function summary(row) {  // a primitive in a few words: each joint and what it does
      var parts = groups(row.fields).map(function (group) {
        var mode = group.fields.filter(function (pair) { return pair[0] === 'mode'; })[0];
        var amount = group.fields.filter(function (pair) {
          return ['position', 'distance', 'velocity', 'seconds', 'until'].indexOf(pair[0]) !== -1;
        })[0];
        return [group.joint ? words(group.joint) : '', mode ? mode[1] : '', amount ? words(amount[1]) : '']
          .filter(Boolean).join(' ');
      });
      return parts.filter(Boolean).join(' · ');
    }
    var GRID = [
      { key: 'joint', title: 'joint' },
      { key: 'mode', title: 'mode' },
      { key: 'target', title: 'target', fields: ['position', 'distance', 'velocity', 'trajectory', 'via'] },
      { key: 'speed', title: 'speed', fields: ['speed'] },
      { key: 'cap', title: 'effort cap', fields: ['max_effort'] },
      { key: 'ff', title: 'feedforward', fields: ['feedforward_effort'] },
      { key: 'rules', title: 'waits, rules', fields: null },
    ];
    function gridCells(tr, row) {
      var list = groups(row.fields);
      GRID.forEach(function (column) {
        var td = el('td', 'grid grid-' + column.key + (column.key === 'joint' || column.key === 'mode' ? ' mono' : ''), tr);
        td.setAttribute('data-tc-grid', column.key);
        list.forEach(function (group) {
          var line = el('div', 'tc-pn-grid-line', td);
          if (column.key === 'joint') { line.textContent = group.joint ? words(group.joint) : ''; return; }
          if (column.key === 'mode') {
            var mode = group.fields.filter(function (pair) { return pair[0] === 'mode'; })[0];
            line.textContent = mode ? mode[1] : '';
            return;
          }
          var claimed = {};
          GRID.forEach(function (other) { (other.fields || []).forEach(function (key) { claimed[key] = true; }); });
          var mine = group.fields.filter(function (pair) {
            if (pair[0] === 'mode') return false;
            return column.fields ? column.fields.indexOf(pair[0]) !== -1 : !claimed[pair[0]];
          });
          mine.forEach(function (pair, index) {
            if (index) line.appendChild(document.createTextNode(' · '));
            if (column.key === 'target' || column.key === 'rules') el('span', 'tc-pn-key', line, pair[0] + ' ');
            line.appendChild(document.createTextNode(words(pair[1])));
          });
        });
      });
    }
    function chips(holder, row) {
      groups(row.fields).forEach(function (group) {
        var line = el('div', 'tc-pn-chip-line', holder);
        if (group.joint) el('span', 'tc-pn-fchip joint', line, words(group.joint));
        group.fields.forEach(function (pair) {
          var chip = el('span', 'tc-pn-fchip', line);
          el('span', 'tc-pn-key', chip, pair[0]);
          chip.appendChild(document.createTextNode(' ' + words(pair[1])));
        });
      });
    }

    var entries = [], decos = [], detail = null;
    function render() {
      body.textContent = '';
      entries = [];
      decos = [];
      detail = null;
      var layout = treeLayout();
      block.setAttribute('data-tc-tree-layout', layout);
      if (namesChip) {
        namesChip.textContent = 'Joint names: ' + (state.names === 'short'
          ? 'short (' + realNames.slice().reverse().map(function (n) { return aliases[n]; }).sort().slice(0, 3).join(', ') + ' …)'
          : 'real (' + realNames.slice(0, 2).join(', ') + ' …)');
        namesChip.setAttribute('aria-pressed', state.names === 'short' ? 'true' : 'false');
      }
      var host = body;
      if (layout === 'detail') {
        host = el('div', 'tc-pn-split', body);
        var left = el('div', 'tc-pn-split-tree', host);
        detail = el('aside', 'tc-pn-detail', host);
        detail.setAttribute('data-tc-tree-detail', '');
        host = left;
      }
      var scroll = el('div', 'tc-pn-scroll', host);
      var table = el('table', 'tc-pn-table tc-pn-times outline tc-pn-layout-' + layout, scroll);
      // WHY fixed columns: in an auto table the tree's wrapped code let the browser hand the # column a quarter of the
      // width; fixed widths for the narrow columns, the rest to the tree (and, in the grid, to the rules)
      var widths = ['34px', '58px', layout === 'grid' ? '128px' : ''];
      if (layout === 'grid') widths = widths.concat(['150px', '78px', '128px', '86px', '80px', '96px', '']);
      else if (layout !== 'source' && layout !== 'detail') widths = widths.concat(panel.columns.slice(1).map(function () { return '150px'; }));
      var cols = el('colgroup', '', table);
      widths.forEach(function (width) { var col = el('col', '', cols); if (width) col.style.width = width; });
      var titles = el('tr', '', el('thead', '', table));
      el('th', 'number', titles, '#');
      el('th', 'time', titles, 't [s]');
      el('th', 'tree', titles, panel.columns[0]);
      var gridSpan = GRID.length;
      if (layout === 'grid') GRID.forEach(function (column) { el('th', 'grid grid-' + column.key, titles, column.title); });
      else if (layout !== 'source' && layout !== 'detail') {
        panel.columns.slice(1).forEach(function (column) { el('th', '', titles, column); });
      }
      var tbody = el('tbody', '', table);
      var stepOwner = -1;
      panel.rows.forEach(function (row, index) {
        var next = panel.rows[index + 1];
        var parentRow = !!next && next.level > row.level;
        if (row.level === 0) stepOwner = index;
        var tr = el('tr', 'level-' + row.level + (row.tone ? ' tone-' + row.tone : ''), tbody);
        tr.setAttribute('data-tc-time-row', index);
        tr.setAttribute('data-tc-level', row.level);
        el('td', 'number mono', tr, row.number || '');
        el('td', 'time', tr, row.t === null ? '—' : row.t.toFixed(row.t < 100 ? 3 : 2));
        var td = el('td', '', tr);
        var holder = treeText(td, row, index, parentRow);
        if (row.level === 0) {
          if (layout === 'source') {
            holder.classList.add('tc-py');
            python(holder, 'step(' + JSON.stringify(row.cells[0]) + ',', shortNames);
          } else stepText(holder, row);
        } else if (row.level === 1) {
          writtenText(holder, row);
          if (layout === 'source') (holder.lastChild || holder).appendChild(document.createTextNode(','));
        } else if (layout === 'python') {
          badge(holder, row);
          python(el('span', 'tc-py call', holder), code(row.code || row.cells[0]), shortNames);
        } else if (layout === 'grid') {
          badge(holder, row);
        } else if (layout === 'chips') {
          badge(holder, row);
          chips(el('div', 'tc-pn-chips-box', holder), row);
        } else if (layout === 'detail') {
          badge(holder, row);
          el('span', 'tc-pn-summary', holder, summary(row) || row.cells[0]);
        } else {  // source: the primitives as comments under their line
          holder.classList.add('tc-py', 'comment');
          var lines = String(code(row.code || row.cells[0])).split('\n');
          python(holder, lines.map(function (line, i) {
            return '# ' + (i ? '   ' : (row.number || '') + ' ') + (i ? '' : (row.badge || '') + ': ') + line;
          }).join('\n'), shortNames);
        }
        if (layout === 'grid') {
          if (row.level < 2) td.colSpan = 1 + gridSpan;
          else gridCells(tr, row);
        } else if (layout !== 'source' && layout !== 'detail') {
          row.cells.slice(1).forEach(function (text) {
            var cell = el('td', 'joints', tr, words(text));
            cell.title = text;
          });
        }
        tr.addEventListener('click', function () {
          state.selected = index;
          if (row.t !== null) goTo(page, row.t);
          state.selectedAt = now(page);
          paint();
        });
        entries.push({ row: row, tr: tr, state: '', index: index });
        var end = !next || (next.level === 0);
        if (layout === 'source' && end && stepOwner >= 0) {
          var close = el('tr', 'deco level-0', tbody);
          el('td', 'number', close, '');
          el('td', 'time', close, '');
          var closeTd = el('td', 'tree', close);
          closeTd.style.paddingLeft = '8px';
          var closeText = el('span', 'tc-pn-treetext tc-py', closeTd);
          el('span', 'tc-pn-twist leaf', closeTd);
          closeTd.insertBefore(closeTd.lastChild, closeText);
          python(closeText, '),', shortNames);
          decos.push({ tr: close, owner: stepOwner });
        }
      });
      show();
      paint();
    }

    function show() {
      var closedBelow = null;
      entries.forEach(function (entry) {
        var level = entry.row.level;
        if (closedBelow !== null && level <= closedBelow) closedBelow = null;
        entry.tr.hidden = closedBelow !== null;
        if (closedBelow === null && state.folded[entry.index]) closedBelow = level;
      });
      decos.forEach(function (deco) { deco.tr.hidden = entries[deco.owner].tr.hidden; });
    }

    function writeDetail(index) {
      if (!detail) return;
      detail.textContent = '';
      detail.setAttribute('data-tc-tree-detail', String(index));
      var row = index === null || index === undefined ? null : panel.rows[index];
      if (!row) { el('p', 'tc-pn-note', detail, 'Nothing running at this time: click a row to read it here.'); return; }
      detail.setAttribute('data-tc-tree-detail', String(index));
      var head = el('div', 'tc-pn-detail-head', detail);
      if (row.number) el('span', 'tc-pn-detail-number', head, row.number);
      badge(head, row);
      el('span', 'tc-pn-detail-time', head, row.t === null ? 'never reached' : 'at ' + row.t.toFixed(3) + ' s');
      var level = ['Step', 'As Written', 'Primitive'][row.level] || '';
      el('div', 'tc-pn-detail-level', detail, level);
      if (row.level === 0) { el('p', 'tc-pn-detail-step', detail, row.cells[0]); }
      var source = row.level === 1 ? (row.code || row.cells[0]) : row.level === 2 ? code(row.code || row.cells[0]) : '';
      if (source) python(el('pre', 'tc-py tc-pn-detail-code', detail), source, shortNames);
      var list = groups(row.fields);
      if (list.length) {
        var table = el('table', 'tc-pn-table tc-pn-kv', detail);
        list.forEach(function (group) {
          if (group.joint) {
            var head = el('tr', 'kv-joint', table);
            el('th', '', head, 'joint');
            el('td', 'mono', head, words(group.joint) + (short() && aliases[group.joint] ? '  (' + group.joint + ')' : ''));
          }
          group.fields.forEach(function (pair) {
            var tr = el('tr', '', table);
            el('th', '', tr, pair[0]);
            el('td', '', tr, words(pair[1]));
          });
        });
      }
      if (row.cells[1]) el('p', 'tc-pn-note', detail, 'Joint (servo): ' + words(row.cells[1]));
    }

    function paint() {
      if (record.panel.hidden) return;
      var time = now(page);
      var current = {};
      entries.forEach(function (entry) {
        var row = entry.row;
        if (row.t === null || row.t > time + 1e-9) return;
        if (row.end !== null && row.end !== undefined && time > row.end + 1e-9) return;
        current[row.level] = entry.index;
      });
      entries.forEach(function (entry) {
        var stateNow = (entry.row.t === null || entry.row.t > time + 1e-9) ? 'later' : (current[entry.row.level] === entry.index ? 'now' : '');
        if (stateNow === entry.state) return;
        entry.state = stateNow;
        entry.tr.classList.toggle('now', stateNow === 'now');
        entry.tr.classList.toggle('later', stateNow === 'later');
      });
      if (detail) {
        if (state.selected !== null && state.selectedAt !== null && Math.abs(time - state.selectedAt) > 1e-6) state.selected = null;
        var deepest = current[2] !== undefined ? current[2] : current[1] !== undefined ? current[1] : current[0];
        var shown = state.selected !== null ? state.selected : deepest;
        if (detail.getAttribute('data-tc-tree-detail') !== String(shown) || !detail.firstChild) writeDetail(shown);
        entries.forEach(function (entry) { entry.tr.classList.toggle('picked', entry.index === shown); });
      }
    }
    if (page.transport) page.transport.onChange(paint);
    record.paints.push(paint);
    layoutTables.push({ render: render });
    render();
  }

  /* ---------------- a playhead table whose columns pair up as sent / measured ----------------
   *
   * PlayheadColumn(quantity=, role=): the table knows which column is the sent and which the measured value of one
   * quantity, so it can put them beside each other and take their difference. Three switches (Zach, 2026-11-28:
   * "Columns split or side by side / Show measured / Show Error. Those toggles should be enough"). One drawing: numbers
   * side by side, one row per joint. WHY one: round 3 offered five behind a drop-down; Zach picked "Numbers side by
   * side" (2026-11-28), so the other four and the drop-down went (git history keeps them). */


  function cellReader(cell, panel) {
    if ('c' in cell) {
      var constant = cell.c === '' ? null : cell.c;
      return function () { return { value: constant, tone: '' }; };
    }
    if ('s' in cell) {
      return function (time) {
        var index = panel.t ? lastAtOrBefore(panel.t, time, function (value) { return value; }) : -1;
        return { value: index < 0 ? null : cell.s[index], tone: '' };
      };
    }
    return function (time) {
      var index = lastAtOrBefore(cell.k, time, function (change) { return change[0]; });
      return index < 0 ? { value: null, tone: '' } : { value: cell.k[index][1], tone: cell.k[index][2] };
    };
  }
  function pairedTable(page, record, host, panel) {
    var block = el('div', 'tc-pn-table-wrap tc-pn-paired', host);
    block.setAttribute('data-tc-playhead-table', panel.id);
    var state = {
      layout: recall('paired:layout', 'quantity'),   // 'quantity' = side by side, 'source' = all sent, then all measured
      measured: recall('paired:measured', true),
      error: recall('paired:error', true),
    };
    var quantities = {};
    panel.columns.forEach(function (column) {
      if (!column.role) return;
      if (!quantities[column.quantity]) quantities[column.quantity] = { name: column.quantity };
      quantities[column.quantity][column.role] = column;
    });

    var bar = el('div', 'tc-pn-chips', block);
    var clock = el('span', 'tc-pn-clock', bar);
    function toggle(key, label, title, flip) {
      var chip = el('button', 'tc-pn-chip', bar, label);
      chip.type = 'button';
      chip.title = title;
      chip.setAttribute('data-tc-toggle', key);
      chip.onclick = function () { flip(); store('paired:' + key, state[key]); render(); };
      return chip;
    }
    var layoutChip = toggle('layout', '', 'columns: each quantity\'s sent, measured and error side by side, or every sent ' +
      'column together and then every measured one', function () { state.layout = state.layout === 'quantity' ? 'source' : 'quantity'; });
    var measuredChip = toggle('measured', 'Show measured', 'the measured value beside the sent one',
      function () { state.measured = !state.measured; });
    var errorChip = toggle('error', 'Show error', 'error = sent − measured, where both are numbers',
      function () { state.error = !state.error; });
    var body = el('div', 'tc-pn-paired-body', block);
    if (panel.description) el('p', 'tc-pn-note', block, panel.description);
    var live = [];

    function valueNode(node, read, column) {
      live.push(function (time) {
        var got = read(time);
        var text = numberText(got.value, column);
        if (node.textContent !== text) node.textContent = text;
        if ((node.getAttribute('data-tone') || '') !== (got.tone || '')) node.setAttribute('data-tone', got.tone || '');
      });
    }
    function errorOf(quantity, row) {
      var sent = cellReader(quantity.sent.cells[row], panel), measured = cellReader(quantity.measured.cells[row], panel);
      return function (time) {
        var a = sent(time).value, b = measured(time).value;
        return { value: typeof a === 'number' && typeof b === 'number' ? a - b : null, tone: '' };
      };
    }
    function errorFormat(quantity) { return { decimals: quantity.sent.decimals, signed: true }; }
    function unitText(column) { return column.unit ? ' [' + column.unit + ']' : ''; }

    // One spec per value the table can show, in reading order: its columns.
    function specs() {
      var list = [];
      function plain(column) {
        list.push({ key: column.title, group: column.group, title: column.title, unit: column.unit, column: column, kind: 'plain',
          read: function (row) { return cellReader(column.cells[row], panel); } });
      }
      function value(quantity, role, bySource) {
        var column = quantity[role];
        list.push({ key: quantity.name + ':' + role, group: bySource ? column.group : quantity.name + unitText(column),
          title: bySource ? column.title : role, unit: bySource ? column.unit : '', column: column, kind: role,
          words: column.title + (column.words ? ': ' + column.words : ''), start: !bySource && role === 'sent',
          read: function (row) { return cellReader(column.cells[row], panel); } });
      }
      function error(quantity, bySource) {
        list.push({ key: quantity.name + ':error', group: bySource ? 'Error (sent − measured)' : quantity.name + unitText(quantity.sent),
          title: bySource ? quantity.name : 'Δ', unit: bySource ? quantity.sent.unit : '', column: errorFormat(quantity), kind: 'error',
          words: quantity.name + ': sent − measured',
          read: function (row) { return errorOf(quantity, row); } });
      }
      var bySource = state.layout === 'source';
      panel.columns.forEach(function (column) {
        var quantity = quantities[column.quantity];
        if (!column.role) plain(column);
        else if (column.role === 'sent') {
          value(quantity, 'sent', bySource);
          if (!bySource && state.measured && quantity.measured) value(quantity, 'measured', false);
          if (!bySource && state.error && quantity.measured) error(quantity, false);
        } else if (bySource && state.measured) value(quantity, 'measured', true);
      });
      if (bySource && state.error) {
        panel.columns.forEach(function (column) {
          if (column.role === 'sent' && quantities[column.quantity].measured) error(quantities[column.quantity], true);
        });
      }
      return list;
    }

    function headerRows(table, first, list) {
      var head = el('thead', '', table);
      var groups = el('tr', 'tc-pn-groups', head);
      el('th', '', groups);
      var last = null;
      list.forEach(function (spec) {
        if (last && last.group === spec.group) { last.cell.colSpan += 1; return; }
        last = { group: spec.group, cell: el('th', spec.group ? 'group' : '', groups, spec.group) };
      });
      var titles = el('tr', '', head);
      el('th', 'row-title', titles, first);
      list.forEach(function (spec, index) {
        var th = el('th', (index && list[index - 1].group !== spec.group) ? 'group-start' : '', titles, spec.title);
        if (spec.unit) el('span', 'unit', th, ' [' + spec.unit + ']');
        if (spec.words || (spec.column && spec.column.words)) th.title = spec.words || spec.column.words;
      });
    }
    function valueCell(tr, spec, row, start) {
      var numeric = spec.kind !== 'plain' || !spec.column.cells || spec.column.cells.some(function (cell) {
        return 's' in cell || typeof cell.c === 'number' ||
          ('k' in cell && cell.k.some(function (change) { return typeof change[1] === 'number'; }));
      });
      var td = el('td', (numeric ? 'num' : 'text') + ' kind-' + spec.kind + (spec.column.mono ? ' mono' : '') + (start ? ' group-start' : ''), tr);
      td.setAttribute('data-tc-cell', spec.key);
      valueNode(td, spec.read(row), spec.column);
      return td;
    }

    // the table: one row per joint, the specs as columns
    function drawTable() {
      var list = specs();
      var scroll = el('div', 'tc-pn-scroll', body);
      var table = el('table', 'tc-pn-table tc-pn-playhead', scroll);
      headerRows(table, panel.row_title, list);
      var tbody = el('tbody', '', table);
      panel.rows.forEach(function (title, row) {
        var tr = el('tr', '', tbody);
        tr.setAttribute('data-tc-row', title);
        el('th', 'row-title', tr, title);
        list.forEach(function (spec, index) { valueCell(tr, spec, row, index && list[index - 1].group !== spec.group); });
      });
      steadyWidths(table, list);
    }

    /* WHY steady widths (Zach, 2026-11-28, round 5: "It's distracting having the table resize as the values change
     * ... ideally the columns are more fixed width"): an auto-laid-out table re-balances its columns whenever a value
     * gains a digit, so the whole table jumped while scrubbing or playing. Each column is as wide as the widest text
     * it ever shows over the WHOLE run (every sample, every change, its heading), measured once in the cell's own
     * font, and the table is laid out fixed at the sum: nothing the playhead does can move a column. Recomputed only
     * when a switch redraws the table. */
    function candidateTimes() {
      var times = [transportStart()];
      (panel.t || []).forEach(function (value) { times.push(value); });
      panel.columns.forEach(function (column) {
        column.cells.forEach(function (cell) {
          if ('k' in cell) cell.k.forEach(function (change) { times.push(change[0]); });
        });
      });
      return times;
    }
    function transportStart() { return page.transport ? page.transport.tMin : 0; }
    var measureContext = null;
    function textWidth(text, font) {
      if (!measureContext) measureContext = document.createElement('canvas').getContext('2d');
      measureContext.font = font;
      return measureContext.measureText(text).width;
    }
    // WHY built by hand: with font-variant-numeric set, the computed `font` shorthand is "" (it cannot express it), and
    // a canvas handed an invalid font keeps 10px sans-serif, which measured every column too narrow and clipped it
    function cssFont(node) {
      var css = getComputedStyle(node);
      return [css.fontStyle, css.fontWeight, css.fontSize, css.fontFamily].join(' ');
    }
    function boxExtra(node) {
      var css = getComputedStyle(node);
      return parseFloat(css.paddingLeft) + parseFloat(css.paddingRight) + parseFloat(css.borderLeftWidth) +
        parseFloat(css.borderRightWidth);
    }
    function steadyWidths(table, list) {
      var head = table.tHead.rows[table.tHead.rows.length - 1];
      var bodyRows = [].slice.call(table.tBodies[0].rows);
      if (!bodyRows.length) return;
      var times = candidateTimes();
      var widths = [];
      // the row titles: constant text
      var titleFont = cssFont(bodyRows[0].cells[0]);
      widths.push(Math.max(textWidth(head.cells[0].textContent, cssFont(head.cells[0])),
        Math.max.apply(null, bodyRows.map(function (tr) { return textWidth(tr.cells[0].textContent, titleFont); }))) +
        boxExtra(bodyRows[0].cells[0]));
      list.forEach(function (spec, index) {
        var cell = bodyRows[0].cells[index + 1];
        var font = cssFont(cell);
        var widest = textWidth(head.cells[index + 1].textContent, cssFont(head.cells[index + 1]));
        bodyRows.forEach(function (tr, row) {
          var read = spec.read(row), seen = {};
          widest = Math.max(widest, textWidth(numberText(null, spec.column), font));
          times.forEach(function (time) {
            var text = numberText(read(time).value, spec.column);
            if (seen[text]) return;
            seen[text] = true;
            widest = Math.max(widest, textWidth(text, font));
          });
        });
        widths.push(widest + boxExtra(cell));
      });
      // a group heading (Sent, Simulator) spans its columns: widen its last column if they are narrower than it
      var groupRow = table.tHead.rows.length > 1 ? table.tHead.rows[0] : null;
      if (groupRow) {
        var column = 1;
        [].slice.call(groupRow.cells, 1).forEach(function (cell) {
          var span = cell.colSpan || 1;
          var need = textWidth(cell.textContent, cssFont(cell)) + boxExtra(cell);
          var have = widths.slice(column, column + span).reduce(function (sum, width) { return sum + width; }, 0);
          if (need > have) widths[column + span - 1] += need - have;
          column += span;
        });
      }
      // +4 px: canvas text metrics round down where the layout rounds up, and a bold heading is a hair wider
      widths = widths.map(function (width) { return Math.ceil(width) + 4; });
      var group = document.createElement('colgroup');
      widths.forEach(function (width) {
        var col = document.createElement('col');
        col.style.width = width + 'px';
        group.appendChild(col);
      });
      table.insertBefore(group, table.firstChild);
      table.classList.add('steady');
      table.style.width = widths.reduce(function (sum, width) { return sum + width; }, 0) + 'px';
      table.setAttribute('data-tc-steady-widths', widths.join(' '));
    }

    function paint() {
      if (record.panel.hidden) return;
      var time = now(page);
      clock.textContent = 'at t = ' + time.toFixed(2) + ' s' +
        (page.transport && page.transport.hoverT !== null && page.transport.hoverT !== undefined ? ' (hovered)' : '');
      live.forEach(function (update) { update(time); });
    }
    function render() {
      body.textContent = '';
      live = [];
      layoutChip.textContent = 'Columns: ' + (state.layout === 'quantity' ? 'side by side' : 'split by source');
      layoutChip.setAttribute('aria-pressed', state.layout === 'quantity' ? 'true' : 'false');
      measuredChip.setAttribute('aria-pressed', state.measured ? 'true' : 'false');
      errorChip.setAttribute('aria-pressed', state.error ? 'true' : 'false');
      drawTable();
      paint();
    }
    if (page.transport) page.transport.onChange(paint);
    record.paints.push(paint);
    render();
  }

  /* ---------------- a tab of videos ----------------
   *
   * VideoTab (2026-11-28, Zach on the JointCommandSequence viewer: "Please add another tab for Videos — there you can
   * put lots of different types of videos"): a grid of videos grouped by kind, each muted, looping, with controls.
   * WHY they play only while on screen: a dozen looping videos decoding in a hidden tab cost the page's plots their
   * frame rate. They are not tied to the playhead; the stage's Situation.video is the synced one. */
  function videoTab(page, record, host, panel) {
    var block = el('div', 'tc-pn-videos', host);
    block.setAttribute('data-tc-video-tab', panel.id);
    var videos = panel.videos || [];
    if (!videos.length) {
      var empty = el('p', 'tc-pn-video-empty', block, panel.empty);
      empty.setAttribute('data-tc-video-empty', '');
    }
    var kinds = [];
    videos.forEach(function (video) { if (kinds.indexOf(video.kind) === -1) kinds.push(video.kind); });
    var players = [];
    kinds.forEach(function (kind) {
      if (kind) el('h4', 'tc-pn-subheading', block, kind);
      var grid = el('div', 'tc-pn-video-grid', block);
      videos.filter(function (video) { return video.kind === kind; }).forEach(function (video) {
        var figure = el('figure', 'tc-pn-video', grid);
        figure.setAttribute('data-tc-video', video.title);
        var player = el('video', '', figure);
        player.muted = true;
        player.defaultMuted = true;
        player.loop = true;
        player.controls = true;
        player.playsInline = true;
        player.preload = 'metadata';
        player.setAttribute('muted', '');
        player.setAttribute('loop', '');
        player.setAttribute('playsinline', '');
        if (video.poster) player.poster = video.poster;
        player.src = video.src || (video.file ? 'file://' + video.file : '');
        var caption = el('figcaption', '', figure);
        el('strong', '', caption, video.title);
        if (video.caption) el('span', '', caption, video.caption);
        var link = el('a', 'tc-pn-video-open', caption, 'open the file');
        link.href = player.src;
        link.target = '_blank';
        link.rel = 'noopener';
        players.push(player);
      });
    });
    if ((panel.missing || []).length) {
      var list = el('ul', 'tc-pn-video-missing', block);
      list.setAttribute('data-tc-video-missing', '');
      panel.missing.forEach(function (entry) {
        var item = el('li', '', list);
        el('strong', '', item, entry[0] + ': ');
        item.appendChild(document.createTextNode(entry[1]));
      });
    }
    function play(player, on) {
      if (on && player.paused) { var started = player.play(); if (started && started.catch) started.catch(function () {}); }
      if (!on && !player.paused) player.pause();
    }
    if (window.IntersectionObserver) {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) { play(entry.target, entry.isIntersecting && !record.panel.hidden); });
      }, { threshold: 0.25 });
      players.forEach(function (player) { observer.observe(player); });
    }
  }

  function part(page, record, host, panel, grouped) {
    if (grouped && panel.heading) el('h4', 'tc-pn-subheading', host, panel.heading);
    if (panel.kind === 'band') {
      var drawn = band(page, host, panel.tracks);
      if (drawn) record.paints.push(drawn.paint);
    } else if (panel.kind === 'playhead') {
      if (panel.columns.some(function (column) { return column.role; })) pairedTable(page, record, host, panel);
      else playheadTable(page, record, host, panel);
    } else if (panel.kind === 'times') timeTable(page, record, host, panel);
    else if (panel.kind === 'videos') videoTab(page, record, host, panel);
    else el('p', 'tc-empty', host, 'This report was written by a newer traj_compare: no view for a "' + panel.kind + '" panel.');
  }

  function tab(page, record, host, panel) {
    record.paints = [];
    record.paintPanel = function () { record.paints.forEach(function (paint) { paint(); }); };
    if (panel.kind === 'group') panel.parts.forEach(function (inner) { part(page, record, host, inner, true); });
    else part(page, record, host, panel, false);
  }

  return { band: band, tab: tab, treeLayouts: TREE_LAYOUTS };
})();
