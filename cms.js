/* Shows the texts, images and links saved in the admin panel. */
{
  const DEFAULTS = {
    web: 'https://chesscoach.clickbit.com.au',
    ios: '',
    android: 'https://play.google.com/store/apps/details?id=au.clickbit.chesscoach',
    email: 'info@clickbit.com.au',
  };
  const page = document.body.dataset.page,
    all = (q) => [...document.querySelectorAll(q)];
  const texts = all('[data-t]').map((el) => ({ el, k: el.dataset.t, was: el.textContent }));
  const imgs = all('img[data-i]').map((el) => ({
    el,
    k: el.dataset.i,
    src: el.getAttribute('src'),
    alt: el.alt,
  }));
  const docs = all('[data-doc]').map((el) => ({ el, k: el.dataset.doc, was: el.innerHTML }));
  const meta = document.querySelector('meta[name=description]'),
    title0 = document.title,
    desc0 = meta?.content;
  const put = (o, k, v) => {
    if (o[k] !== v) o[k] = v;
  };

  function apply(raw) {
    const c = CMS.clean(raw);
    for (const t of texts) put(t.el, 'textContent', c.text[t.k] ?? t.was);
    for (const i of imgs) {
      const src = c.img[i.k]?.src ?? i.src;
      if (i.el.getAttribute('src') !== src) i.el.setAttribute('src', src);
      put(i.el, 'alt', c.img[i.k]?.alt ?? i.alt);
    }
    for (const d of docs) {
      const html = c.doc[d.k] === undefined ? d.was : CMS.md(c.doc[d.k]);
      if (d.now !== html) {
        d.now = html;
        d.el.innerHTML = html;
      }
    }
    document.title = c.seo[page]?.title ?? title0;
    if (meta) meta.content = c.seo[page]?.desc ?? desc0;
    const set = { ...DEFAULTS, ...c.set };
    for (const a of all('a[data-link]')) {
      const url = set[a.dataset.link],
        wait = a.closest('article')?.querySelector('.wait');
      if (url) a.href = url;
      else if (a.dataset.none) a.setAttribute('href', a.dataset.none);
      else a.removeAttribute('href');
      if (wait) wait.hidden = !!url;
    }
    for (const a of all('a[data-email]')) {
      a.href = 'mailto:' + set.email;
      put(a, 'textContent', set.email);
    }
  }

  const saved = document.getElementById('cms-data');
  if (window.name === 'cms-preview' && parent !== window) {
    /* Inside the admin panel: changes arrive one by one and are patched in place, never by reloading. */
    apply({});
    const tell = (m) => parent.postMessage({ cms: 1, ...m }, location.origin);
    let mark;
    addEventListener('message', (e) => {
      if (e.source !== parent || e.origin !== location.origin || !e.data?.cms) return;
      const m = e.data;
      if (m.content) apply(m.content);
      if (m.text)
        texts.forEach((t) => t.k === m.text[0] && put(t.el, 'textContent', m.text[1] ?? t.was));
      if (m.focus) {
        mark?.classList.remove('cms-on');
        mark = document.querySelector(
          `[data-t="${CSS.escape(m.focus)}"],[data-i="${CSS.escape(m.focus)}"]`
        );
        mark?.classList.add('cms-on');
        mark?.scrollIntoView({ block: 'center' });
      }
    });
    addEventListener(
      'click',
      (e) => {
        if (e.target.closest('a')) e.preventDefault();
        const el = e.target.closest('[data-t],[data-i]');
        if (el) tell({ pick: el.dataset.t ?? el.dataset.i, image: !el.dataset.t });
      },
      true
    );
    const s = document.createElement('style');
    s.textContent =
      '.cms-on{outline:3px solid #0b63ce!important;outline-offset:3px}[data-t]:hover,[data-i]:hover{outline:2px dashed #0b63ce;outline-offset:2px;cursor:pointer}html{scroll-behavior:auto!important}';
    document.head.append(s);
    tell({ ready: page });
  } else if (saved) {
    apply(JSON.parse(saved.textContent));
  } else {
    const KEY = 'cc-site';
    let last = null;
    try {
      last = localStorage.getItem(KEY);
    } catch {}
    try {
      apply(JSON.parse(last ?? '{}'));
    } catch {
      apply({});
    }
    (async () => {
      const db = await window.claude?.use?.('db');
      if (!db) return;
      const snap = await db.doc('site/content').get();
      if (!snap.exists && snap.metadata?.fromCache) return;
      const now = JSON.stringify(snap.exists ? snap.data() : {});
      if (now === last) return;
      apply(JSON.parse(now));
      try {
        localStorage.setItem(KEY, now);
      } catch {}
    })().catch(() => {});
    /* In Claude, people who can edit the site get a way into the admin panel. */
    (async () => {
      if (!(await window.claude?.use?.('assets'))) return;
      const a = document.createElement('a');
      a.href = '/admin';
      a.textContent = 'Edit this site';
      a.className = 'edit';
      document.querySelector('.copy')?.append(a);
    })().catch(() => {});
  }
}
