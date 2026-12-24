/* A small chess board. Pieces come from the <symbol>s at the top of each page. */
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const piece = (p) =>
  `<svg class="pc ${p === p.toUpperCase() ? 'w' : 'b'}" viewBox="0 0 64 64" aria-hidden="true"><use href="#${p.toLowerCase()}"/></svg>`;

function readFen(fen) {
  const at = {};
  fen
    .split(' ')[0]
    .split('/')
    .forEach((row, r) => {
      let f = 0;
      for (const c of row) {
        if (+c) f += +c;
        else at['abcdefgh'[f++] + (8 - r)] = c;
      }
    });
  return at;
}

/* o: { at, flip, top, bottom, targets(square) -> [squares], move(from, to) } */
function Board(el, o) {
  let sel = null,
    last = [],
    arrows = [],
    swallow = false;
  const top = o.top ?? 8,
    bottom = o.bottom ?? 1;
  const files = o.flip ? [...'hgfedcba'] : [...'abcdefgh'];
  const ranks = Array.from({ length: top - bottom + 1 }, (_, i) => (o.flip ? bottom + i : top - i));
  const xy = (s) => [files.indexOf(s[0]), ranks.indexOf(+s[1])];
  el.classList.add('bd');
  el.innerHTML =
    ranks
      .map((r) =>
        files.map((f) => `<button type="button" class="sq" data-s="${f + r}"></button>`).join('')
      )
      .join('') + `<svg class="ar" viewBox="0 0 8 ${ranks.length}" aria-hidden="true"></svg>`;
  const cells = [...el.querySelectorAll('.sq')];
  const cell = (s) => cells.find((c) => c.dataset.s === s);
  cells.forEach((c, i) => (c.tabIndex = i ? -1 : 0));

  function draw(slide) {
    const to = sel ? o.targets(sel) : [];
    for (const c of cells) {
      const s = c.dataset.s,
        p = o.at[s];
      const light = ('abcdefgh'.indexOf(s[0]) + +s[1]) % 2 === 0;
      c.className =
        'sq' +
        (light ? ' l' : '') +
        (last.includes(s) ? ' last' : '') +
        (s === sel ? ' sel' : '') +
        (to.includes(s) ? ' to can' + (p ? ' full' : '') : '') +
        (p && o.targets(s).length ? ' can' : '');
      if (c.dataset.p !== (p ?? '')) {
        c.dataset.p = p ?? '';
        c.innerHTML = p ? piece(p) : '';
      }
      c.setAttribute(
        'aria-label',
        s +
          (p
            ? `, ${p === p.toUpperCase() ? 'white' : 'black'} ${NAME[p.toLowerCase()]}`
            : ', empty') +
          (to.includes(s) ? ', can move here' : '')
      );
    }
    el.querySelector('.ar').innerHTML = arrows
      .map(({ from, to: t, color }) => {
        const [x1, y1] = xy(from),
          [x2, y2] = xy(t),
          n = Math.hypot(x2 - x1, y2 - y1),
          w = 0.13;
        return `<g transform="translate(${x1 + 0.5} ${y1 + 0.5}) rotate(${(Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI})">
        <path d="M.3 ${-w}H${n - 0.42}V-.32L${n - 0.05} 0L${n - 0.42} .32V${w}H.3Z" fill="${color}" stroke="#1d232d" stroke-width=".05" stroke-linejoin="round"/></g>`;
      })
      .join('');
    if (slide && !calm) {
      const [a, b] = slide,
        p = cell(b)?.firstElementChild,
        [x1, y1] = xy(a),
        [x2, y2] = xy(b);
      p?.animate(
        [
          { transform: `translate(${(x1 - x2) * 113.6}%,${(y1 - y2) * 113.6}%)` },
          { transform: 'none' },
        ],
        { duration: 220, easing: 'ease-out' }
      );
    }
    o.drawn?.();
  }
  function pick(s) {
    if (sel && o.targets(sel).includes(s)) {
      const f = sel;
      sel = null;
      o.move(f, s);
      return;
    }
    sel = s !== sel && o.targets(s).length ? s : null;
    draw();
  }
  el.addEventListener('click', (e) => {
    if (swallow) {
      swallow = false;
      return;
    }
    const c = e.target.closest('.sq');
    if (c) pick(c.dataset.s);
  });
  /* Mouse users can also drag. Touch stays tap-tap, so the page still scrolls. */
  el.addEventListener('pointerdown', (e) => {
    swallow = false;
    const c = e.target.closest('.sq');
    if (!c || e.pointerType !== 'mouse' || e.button || !o.targets(c.dataset.s).length) return;
    const p = c.firstElementChild,
      x = e.clientX,
      y = e.clientY;
    let on = false;
    const mv = (m) => {
      if (!on && Math.hypot(m.clientX - x, m.clientY - y) < 6) return;
      if (!on) {
        on = true;
        sel = c.dataset.s;
        draw();
        c.style.zIndex = 9;
      }
      p.style.transform = `translate(${m.clientX - x}px,${m.clientY - y}px)`;
    };
    const up = (u) => {
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      p.style.transform = '';
      c.style.zIndex = '';
      if (!on) return;
      const t = document.elementFromPoint(u.clientX, u.clientY)?.closest('.sq');
      swallow = t === c;
      if (t && t !== c && el.contains(t) && o.targets(sel).includes(t.dataset.s)) {
        const f = sel;
        sel = null;
        o.move(f, t.dataset.s, true);
      } else {
        sel = null;
        draw();
      }
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  });
  el.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key],
      i = cells.indexOf(e.target);
    if (!d || i < 0) return;
    e.preventDefault();
    const n = cells[i + d];
    if (!n || (Math.abs(d) === 1 && Math.floor(i / 8) !== Math.floor((i + d) / 8))) return;
    cells[i].tabIndex = -1;
    n.tabIndex = 0;
    n.focus();
  });
  draw();
  return {
    set(at, { from, to, still } = {}) {
      o.at = at;
      sel = null;
      last = from ? [from, to] : [];
      draw(from && !still ? [from, to] : null);
    },
    arrows(list) {
      arrows = list;
      draw();
    },
    redraw: () => draw(),
  };
}
