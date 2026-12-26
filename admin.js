/* Admin panel. Typing changes one value in memory and one element in the preview.
   Nothing is redrawn or reloaded while you type, and nothing goes live until you press Save. */
{
  const $ = (id) => document.getElementById(id);
  const PAGES = [
    ['index', 'Home'],
    ['coach', 'Coach'],
    ['puzzles', 'Puzzles'],
    ['opponents', 'Opponents'],
    ['guides', 'Chess guides'],
    ['privacy', 'Privacy'],
    ['download', 'Download'],
  ];
  const LEGAL = [
    ['privacy-policy', 'privacy', 'Privacy policy'],
    ['terms', 'terms', 'Terms of use'],
    ['cookies', 'cookies', 'Cookies'],
    ['licences', 'licences', 'Licences'],
    ['accessibility', 'accessibility', 'Accessibility'],
  ];
  const IMAGES = [
    ['logo', 'Logo', 1],
    ['home', 'Start screen, dark'],
    ['home-light', 'Start screen, light'],
    ['coach', 'Coach'],
    ['train', 'Train'],
    ['games', 'Games list'],
    ['review', 'Game review'],
    ['settings', 'Settings'],
    ['invite', 'Invite a friend'],
    ['friend', 'Friend game'],
  ];
  const SIZES = [
    ['Phone', 390, 844],
    ['iPhone Duo, closed', 466, 678],
    ['iPhone Duo, open', 890, 626],
    ['Tablet', 820, 1180],
    ['Computer', 1366, 860],
  ];
  const KEY = 'cc-admin-draft';
  const file = (p) => (p === 'index' ? '/' : '/' + p);
  let store,
    live,
    draft,
    view = null,
    size = 0,
    ready = false,
    dirty = false,
    saving = false;

  /* Where content is kept: Claude's own storage, or server.mjs on your hosting. */
  const wait = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms, null))]);
  async function claudeStore() {
    if (!window.claude?.use) return null;
    const db = await wait(claude.use('db'), 12000),
      assets = await wait(claude.use('assets'), 12000);
    if (!db || !assets)
      return { none: 'Only people who can edit this site in Claude can open the admin panel.' };
    const ref = db.doc('site/content');
    const read = async () => {
      let s = await ref.get();
      if (s.metadata?.fromCache) {
        await new Promise((r) => setTimeout(r, 1500));
        s = await ref.get();
      }
      if (s.metadata?.fromCache)
        throw Error(
          "Couldn't reach the saved content. Check your connection and open the page again."
        );
      return CMS.clean(s.exists ? s.data() : {});
    };
    return {
      load: read,
      save: async (c) => {
        if ((await read()).rev !== c.rev) throw Object.assign(Error(), { stale: true });
        c = { ...c, rev: c.rev + 1 };
        await ref.set(c);
        return c;
      },
      upload: async (blob) => '/_blob/' + (await assets.upload(blob)).id,
    };
  }
  async function api(path, o = {}) {
    const r = await fetch('api/' + path, {
      credentials: 'same-origin',
      ...o,
      headers: { 'X-Admin': '1', ...o.headers },
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409) throw Object.assign(Error(), { stale: true });
    if (r.status === 401 && path !== 'login')
      throw Object.assign(Error('Your sign-in has ended. Sign in again to save.'), { out: true });
    if (!r.ok) throw Error(j.error || 'The server could not do that. Try again.');
    return j;
  }
  const server = {
    load: async () => CMS.clean(await api('content')),
    save: async (c) =>
      CMS.clean(
        await api('content', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(c),
        })
      ),
    upload: async (blob) =>
      (await api('images', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob }))
        .src,
  };
  async function start() {
    const c = await claudeStore();
    if (c?.none) return ($('gateMsg').textContent = c.none);
    if (c) {
      store = c;
      return open();
    }
    let s;
    try {
      s = await api('session');
      if (!('signedIn' in s)) throw 0;
    } catch {
      return ($('gateMsg').textContent =
        "This copy of the website can't save changes. Start it with server.mjs, as the README explains.");
    }
    if (!s.ready) return ($('gateMsg').textContent = s.why);
    store = server;
    $('out').hidden = false;
    if (s.signedIn) return open();
    signIn('Sign in to edit the website.');
  }
  function signIn(msg) {
    $('gateMsg').textContent = msg;
    $('login').hidden = false;
    $('gate').hidden = false;
    $('app').hidden = true;
    $('pw').focus();
  }
  $('login').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('pw').value }),
      });
      $('pw').value = '';
      await open();
    } catch (err) {
      $('gateMsg').textContent = err.message;
      $('pw').select();
    }
  };
  $('out').onclick = async () => {
    if (dirty) return state('Save or discard your changes first.');
    await api('logout', { method: 'POST' }).catch(() => {});
    draft = view = null;
    signIn('Signed out.');
  };
  async function open() {
    if (draft && dirty) {
      $('gate').hidden = true;
      $('app').hidden = false;
      return;
    }
    try {
      live = await store.load();
    } catch (e) {
      $('gateMsg').textContent = e.message;
      return;
    }
    draft = structuredClone(live);
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d) {
        draft = { ...CMS.clean(d), rev: d.rev };
        dirty = JSON.stringify(draft) !== JSON.stringify(live);
      }
    } catch {}
    $('gate').hidden = true;
    $('app').hidden = false;
    nav();
    sizes();
    await go('index');
    state(dirty ? 'Unsaved changes from last time' : null);
  }

  /* Saving */
  function state(msg) {
    $('state').textContent = msg ?? (dirty ? 'Unsaved changes' : 'All changes saved');
    $('save').disabled = !dirty || saving;
    $('discard').hidden = !dirty;
  }
  let timer;
  function touch() {
    if (!dirty) {
      dirty = true;
      state();
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(draft));
      } catch {}
    }, 800);
  }
  const forget = () => {
    clearTimeout(timer);
    try {
      localStorage.removeItem(KEY);
    } catch {}
  };
  let again = false;
  $('save').onclick = async () => {
    if (again) {
      try {
        draft.rev = (await store.load()).rev;
      } catch (e) {
        return state(e.message);
      }
    }
    again = false;
    saving = true;
    state('Saving…');
    const sent = JSON.stringify(draft);
    try {
      const done = await store.save(CMS.clean(draft));
      const typed = JSON.stringify(draft) !== sent;
      live = done;
      draft.rev = done.rev;
      saving = false;
      dirty = typed;
      if (typed) touch();
      else forget();
      state(typed ? null : 'Saved. The website is updated.');
    } catch (e) {
      saving = false;
      again = !!e.stale;
      state(
        e.stale
          ? 'Someone else saved since you started. Save again to replace their version.'
          : e.message || 'Not saved. Try again.'
      );
      if (e.out) signIn(e.message);
    }
  };
  let sure;
  $('discard').onclick = () => {
    if (!sure) {
      $('discard').textContent = 'Discard all?';
      sure = setTimeout(() => {
        sure = 0;
        $('discard').textContent = 'Discard';
      }, 4000);
      return;
    }
    clearTimeout(sure);
    sure = 0;
    $('discard').textContent = 'Discard';
    draft = structuredClone(live);
    dirty = false;
    again = false;
    forget();
    state();
    send({ content: draft });
    go(view, true);
  };
  addEventListener('beforeunload', (e) => {
    if (dirty) {
      try {
        localStorage.setItem(KEY, JSON.stringify(draft));
      } catch {}
      e.preventDefault();
    }
  });
  addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      if (!$('save').disabled) $('save').click();
    }
  });

  /* Preview */
  const frame = $('frame');
  const send = (m) => ready && frame.contentWindow.postMessage({ cms: 1, ...m }, location.origin);
  let queue = {},
    raf = 0;
  const patch = (k, v) => {
    queue[k] = v;
    raf ||= requestAnimationFrame(() => {
      raf = 0;
      for (const t of Object.entries(queue)) send({ text: t });
      queue = {};
    });
  };
  let slow;
  const whole = () => {
    clearTimeout(slow);
    slow = setTimeout(() => send({ content: draft }), 350);
  };
  addEventListener('message', async (e) => {
    if (e.source !== frame.contentWindow || e.origin !== location.origin || !e.data?.cms) return;
    if (e.data.ready) {
      ready = true;
      send({ content: draft });
    }
    if (e.data.pick) {
      if (e.data.image) await go('images');
      else if (['images', 'settings'].includes(view)) await go(shown);
      const f = $('f-' + e.data.pick);
      if (!f) return;
      tab(false);
      f.scrollIntoView({ block: 'center' });
      f.focus({ preventScroll: true });
    }
  });
  let shown = '';
  function show(p) {
    if (shown === p) return;
    shown = p;
    ready = false;
    frame.src = file(p);
  }
  function fit() {
    const [, w, h] = SIZES[size],
      b = $('stage').getBoundingClientRect();
    if (!b.width) return;
    const s = Math.min(1, (b.width - 32) / w),
      H = size === 4 || size === 0 || size === 3 ? Math.max(h, (b.height - 32) / s) : h;
    Object.assign(frame.style, {
      width: w + 'px',
      height: Math.min(H, (b.height - 32) / s) + 'px',
      transform: `scale(${s})`,
      marginLeft: (-w * s) / 2 + 'px',
    });
  }
  const seen = new ResizeObserver(fit);
  seen.observe($('stage'));
  function sizes() {
    $('sizes').innerHTML = SIZES.map(
      ([n], i) => `<button type="button" aria-pressed="${i === size}">${n}</button>`
    ).join('');
    [...$('sizes').children].forEach(
      (b, i) =>
        (b.onclick = () => {
          size = i;
          [...$('sizes').children].forEach((x, j) => x.setAttribute('aria-pressed', i === j));
          fit();
        })
    );
  }
  const tab = (v) => {
    $('app').classList.toggle('v', v);
    $('tView').setAttribute('aria-pressed', v);
    $('tEdit').setAttribute('aria-pressed', !v);
  };
  $('tEdit').onclick = () => tab(false);
  $('tView').onclick = () => tab(true);

  /* Navigation */
  function nav() {
    const b = (k, n) => `<button type="button" data-go="${k}">${n}</button>`;
    $('nav').innerHTML =
      '<h2>Pages</h2>' +
      PAGES.map(([k, n]) => b(k, n)).join('') +
      b('site', 'Menu and footer') +
      '<h2>Site</h2>' +
      b('images', 'Images') +
      b('settings', 'Links and contact') +
      '<h2>Legal</h2>' +
      LEGAL.map(([k, , n]) => b(k, n)).join('');
    $('nav').onclick = (e) => {
      const g = e.target.dataset.go;
      if (g) {
        go(g);
        tab(false);
      }
    };
  }
  const cache = {};
  async function source(p) {
    if (!cache[p]) {
      const r = await fetch(file(p), { headers: { 'X-Original': '1' } });
      if (!r.ok) throw Error();
      cache[p] = new DOMParser().parseFromString(await r.text(), 'text/html');
    }
    return cache[p];
  }
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  };

  /* One text field. The input keeps its own value; we only listen. */
  function field({ id, label, was, get, set, rows, single, focus, hint }) {
    const input = el(single ? 'input' : 'textarea', { id: 'f-' + id, value: get() ?? was });
    if (!single) input.rows = rows ?? Math.min(6, Math.ceil((was.length || 1) / 44));
    if (hint) input.placeholder = hint;
    const reset = el('button', { type: 'button', className: 'lnk', textContent: 'Undo change' });
    const mark = () => {
      const ch = get() !== undefined;
      reset.hidden = !ch;
      input.classList.toggle('changed', ch);
    };
    input.addEventListener('input', () => {
      set(input.value === was ? undefined : input.value);
      mark();
      touch();
    });
    if (focus) input.addEventListener('focus', focus);
    reset.onclick = () => {
      input.value = was;
      set(undefined);
      mark();
      touch();
      input.focus();
    };
    mark();
    return el(
      'div',
      { className: 'f' },
      el(
        'div',
        { className: 'top2' },
        el('label', { htmlFor: input.id, textContent: label }),
        reset
      ),
      input
    );
  }
  const putIn = (o, k, v) => {
    if (v === undefined) delete o[k];
    else o[k] = v;
  };
  const sub = (group, k, prop, v) => {
    const o = { ...draft[group][k] };
    putIn(o, prop, v);
    if (Object.keys(o).length) draft[group][k] = o;
    else delete draft[group][k];
  };
  const kind = (n) =>
    /^H\d$/.test(n.tagName)
      ? 'Heading'
      : n.closest('.btn')
        ? 'Button'
        : n.closest('a,summary')
          ? n.closest('summary')
            ? 'Question'
            : 'Link'
          : n.tagName === 'B'
            ? 'Label'
            : 'Text';

  let turn = 0;
  async function go(to, keep) {
    if (view === to && !keep) return;
    const mine = ++turn,
      box = $('form'),
      y = box.scrollTop;
    view = to;
    for (const b of $('nav').querySelectorAll('button'))
      b.toggleAttribute('aria-current', b.dataset.go === to);
    const legal = LEGAL.find(([k]) => k === to),
      out = [];
    try {
      if (to === 'images') {
        show(PAGES.some(([p]) => p === shown) ? shown : 'index');
        out.push(
          el('h1', { textContent: 'Images' }),
          el('p', {
            className: 'note',
            textContent:
              'Each image is used everywhere its screen appears. Drop a new file on a row, or choose one.',
          }),
          ...IMAGES.map(image)
        );
      } else if (to === 'settings') {
        show('download');
        out.push(...settings());
      } else {
        const p = to === 'site' ? 'index' : to,
          doc = await source(p);
        if (mine !== turn) return;
        show(p);
        if (to === 'site')
          out.push(
            el('h1', { textContent: 'Menu and footer' }),
            el('p', { className: 'note', textContent: 'These texts appear on every page.' })
          );
        else {
          out.push(el('h1', { textContent: legal?.[2] ?? PAGES.find(([k]) => k === to)[1] }));
          if (legal) {
            const was = doc
                .querySelector('[data-src]')
                .textContent.split('\n')
                .map((l) => l.trim())
                .join('\n')
                .trim(),
              k = legal[1];
            out.push(
              el('p', {
                className: 'note',
                textContent:
                  'Start a line with ## for a heading or - for a list. Use **bold** and [text](https://link).',
              }),
              field({
                id: 'doc',
                label: 'Page text',
                was,
                rows: 22,
                get: () => draft.doc[k],
                set: (v) => {
                  putIn(draft.doc, k, v);
                  whole();
                },
              })
            );
          }
        }
        let group;
        const used = new Set();
        for (const n of doc.querySelectorAll('[data-t]')) {
          const k = n.dataset.t,
            site = k.startsWith('site-');
          if (site !== (to === 'site') || used.has(k)) continue;
          used.add(k);
          const sec = n.closest(site ? 'header,.end,footer' : 'section,article'),
            was = n.textContent.replace(/\s+/g, ' ').trim();
          if (sec !== group && !legal) {
            group = sec;
            const name = site
              ? { HEADER: 'Menu', SECTION: 'Bottom banner', FOOTER: 'Footer' }[sec.tagName]
              : (sec?.querySelector('h1,h2')?.textContent.replace(/\s+/g, ' ').trim() ?? 'More');
            out.push(el('h2', { textContent: name }));
          }
          out.push(
            field({
              id: k,
              label: kind(n),
              was,
              get: () => draft.text[k],
              set: (v) => {
                putIn(draft.text, k, v);
                patch(k, v);
              },
              focus: () => send({ focus: k }),
            })
          );
        }
        if (to !== 'site') {
          const t = doc.title,
            d = doc.querySelector('meta[name=description]').content;
          out.push(
            el('h2', { textContent: 'Search engines and browser tab' }),
            field({
              id: 'title',
              label: 'Title',
              was: t,
              single: true,
              get: () => draft.seo[to]?.title,
              set: (v) => sub('seo', to, 'title', v),
            }),
            field({
              id: 'desc',
              label: 'Description',
              was: d,
              get: () => draft.seo[to]?.desc,
              set: (v) => sub('seo', to, 'desc', v),
            })
          );
        }
      }
    } catch {
      out.length = 0;
      out.push(
        el('p', {
          className: 'err',
          textContent: "This page couldn't be loaded. Choose it again to retry.",
        })
      );
      view = null;
    }
    if (mine !== turn) return;
    box.replaceChildren(...out);
    box.scrollTop = keep ? y : 0;
  }
  function settings() {
    const s = (k, label, was, hint) => {
      const err = el('p', {
        className: 'err',
        hidden: true,
        textContent:
          k === 'email' ? 'Enter a full email address.' : 'Links need to start with https://',
      });
      const f = field({
        id: k,
        label,
        was,
        hint,
        single: true,
        get: () => draft.set[k],
        set: (v) => {
          putIn(draft.set, k, v || undefined);
          err.hidden = !v || CMS.clean({ set: { [k]: v } }).set[k] === v;
          whole();
        },
      });
      f.append(err);
      return f;
    };
    return [
      el('h1', { textContent: 'Links and contact' }),
      el('p', {
        className: 'note',
        textContent: 'Once a store link is in, every badge on the website opens it.',
      }),
      s('ios', 'App Store link', '', 'https://apps.apple.com/…'),
      s(
        'android',
        'Google Play link',
        'https://play.google.com/store/apps/details?id=au.clickbit.chesscoach'
      ),
      s('web', 'Browser version link', 'https://chesscoach.clickbit.com.au'),
      s('email', 'Contact email', 'info@clickbit.com.au'),
    ];
  }

  /* Images */
  const orig = (k) => (k === 'logo' ? 'logo.svg' : `img/${k}.webp`);
  function image([k, name, square]) {
    const pic = el('img', { alt: '', src: draft.img[k]?.src ?? orig(k) }),
      err = el('p', { className: 'err', hidden: true });
    const pickB = el('button', {
        type: 'button',
        className: 'btn alt',
        textContent: 'Replace',
        id: 'f-' + k,
      }),
      edit = el('button', { type: 'button', className: 'btn alt', textContent: 'Edit' }),
      back = el('button', { type: 'button', className: 'lnk', textContent: 'Use the original' });
    const sync = () => {
      pic.src = draft.img[k]?.src ?? orig(k);
      back.hidden = !draft.img[k]?.src;
    };
    const run = async (src) => {
      err.hidden = true;
      try {
        const r = await crop(src, square ? 1 : 640 / 1387, square);
        if (r) {
          sub('img', k, 'src', r);
          sync();
          touch();
          send({ content: draft });
        }
      } catch {
        err.hidden = false;
        err.textContent = "That file couldn't be opened. Use a PNG, JPG or WebP image.";
      }
    };
    pickB.onclick = () => {
      $('file').value = '';
      $('file').onchange = () => $('file').files[0] && run($('file').files[0]);
      $('file').click();
    };
    edit.onclick = () => run(pic.src);
    back.onclick = () => {
      sub('img', k, 'src', undefined);
      sync();
      touch();
      send({ content: draft });
    };
    sync();
    const kids = [
      el('h3', { textContent: name }),
      el('div', { className: 'acts' }, pickB, edit, back),
      err,
    ];
    if (!square)
      kids.push(
        field({
          id: 'alt-' + k,
          label: 'Description for screen readers',
          was: '',
          hint: 'Leave empty to keep the current one',
          get: () => draft.img[k]?.alt,
          set: (v) => {
            sub('img', k, 'alt', v || undefined);
            whole();
          },
        })
      );
    const row = el('div', { className: 'im' }, pic, el('div', {}, ...kids));
    row.ondragover = (e) => {
      e.preventDefault();
      row.classList.add('over');
    };
    row.ondragleave = () => row.classList.remove('over');
    row.ondrop = (e) => {
      e.preventDefault();
      row.classList.remove('over');
      if (e.dataTransfer.files[0]) run(e.dataTransfer.files[0]);
    };
    return row;
  }
  async function crop(from, ratio, square) {
    const url = from instanceof Blob ? URL.createObjectURL(from) : from,
      img = new Image();
    img.src = url;
    await img.decode();
    const cv = $('cv'),
      c = cv.getContext('2d'),
      W = square ? 512 : 860,
      H = Math.round(W / ratio);
    cv.width = W;
    cv.height = H;
    let rot = 0,
      x = 0,
      y = 0,
      whole = false;
    $('zoom').value = 1;
    $('bri').value = 100;
    $('dlgE').textContent = '';
    $('fit').setAttribute('aria-pressed', false);
    const draw = () => {
      const side = rot % 2,
        iw = side ? img.naturalHeight : img.naturalWidth,
        ih = side ? img.naturalWidth : img.naturalHeight;
      const s = (whole ? Math.min : Math.max)(W / iw, H / ih) * $('zoom').value,
        mx = Math.abs(iw * s - W) / 2,
        my = Math.abs(ih * s - H) / 2;
      x = Math.max(-mx, Math.min(mx, x));
      y = Math.max(-my, Math.min(my, y));
      c.clearRect(0, 0, W, H);
      c.save();
      c.filter = `brightness(${$('bri').value}%)`;
      c.translate(W / 2 + x, H / 2 + y);
      c.rotate((rot * Math.PI) / 2);
      c.scale(s, s);
      c.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      c.restore();
      /* Safari has no canvas filter: lighten or darken by hand. */
      if (!('filter' in c) && +$('bri').value !== 100) {
        const b = $('bri').value / 100 - 1;
        c.globalCompositeOperation = 'source-atop';
        c.fillStyle = b > 0 ? `rgba(255,255,255,${b})` : `rgba(0,0,0,${-b})`;
        c.fillRect(0, 0, W, H);
        c.globalCompositeOperation = 'source-over';
      }
    };
    $('zoom').oninput = $('bri').oninput = draw;
    $('rot').onclick = () => {
      rot = (rot + 1) % 4;
      x = y = 0;
      draw();
    };
    $('fit').onclick = () => {
      whole = !whole;
      $('fit').setAttribute('aria-pressed', whole);
      $('fit').textContent = whole ? 'Fill the frame' : 'Show whole picture';
      x = y = 0;
      draw();
    };
    $('fit').textContent = 'Show whole picture';
    cv.onpointerdown = (e) => {
      cv.setPointerCapture(e.pointerId);
      let px = e.clientX,
        py = e.clientY;
      const k = W / cv.getBoundingClientRect().width;
      cv.onpointermove = (m) => {
        x += (m.clientX - px) * k;
        y += (m.clientY - py) * k;
        px = m.clientX;
        py = m.clientY;
        draw();
      };
      cv.onpointerup = cv.onpointercancel = () => (cv.onpointermove = null);
    };
    cv.onkeydown = (e) => {
      const d = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[
        e.key
      ];
      if (d) {
        e.preventDefault();
        x += d[0];
        y += d[1];
        draw();
      }
    };
    draw();
    $('dlg').returnValue = '';
    $('dlg').showModal();
    return new Promise((done) => {
      let result = null;
      $('dlg').onclose = () => {
        if (from instanceof Blob) URL.revokeObjectURL(url);
        done(result);
      };
      $('use').disabled = false;
      $('use').onclick = async () => {
        $('use').disabled = true;
        $('use').textContent = 'Uploading…';
        $('dlgE').textContent = '';
        try {
          const to = (t) => new Promise((r) => cv.toBlob(r, t, 0.88));
          let blob = await to('image/webp');
          if (blob?.type !== 'image/webp') blob = await to(square ? 'image/png' : 'image/jpeg');
          const src = await store.upload(blob);
          if ($('dlg').open) {
            result = src;
            $('dlg').close();
          }
        } catch (e) {
          $('dlgE').textContent = e.message || "The image wasn't uploaded. Try again.";
        }
        $('use').disabled = false;
        $('use').textContent = 'Use this image';
      };
    });
  }
  start();
}
