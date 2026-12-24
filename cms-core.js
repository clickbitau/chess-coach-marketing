/* Shared by the website, the admin panel and server.mjs. No dependencies. */
globalThis.CMS = (() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const SAFE_LINK =
    /^(https:\/\/|mailto:|\/([a-z0-9-]+)?(#[\w-]+)?$|\/?[a-z0-9-]+\.html(#[\w-]+)?$)/i;
  const SAFE_IMG =
    /^(img\/[\w-]+\.(webp|png|jpe?g|svg)|logo\.svg|uploads\/[a-f0-9]{16,64}\.(webp|png|jpg|gif)|\/_blob\/[\w-]{8,64})$/;
  const cleanLink = (url) => {
    const m = /^\/?([a-z0-9-]+)\.html(#[\w-]+)?$/i.exec(url);
    return m ? (m[1].toLowerCase() === 'index' ? '/' : '/' + m[1]) + (m[2] || '') : url;
  };

  /* Legal pages are written in plain text: "## Heading", "- list item", **bold**, [text](link). */
  const inline = (s) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, text, url) =>
        SAFE_LINK.test(url) ? `<a href="${cleanLink(url)}">${text}</a>` : text
      );
  const md = (src) =>
    String(src)
      .replace(/\r/g, '')
      .trim()
      .split(/\n{2,}/)
      .map((block) => {
        const lines = block.split('\n').map((l) => l.trim());
        if (lines[0].startsWith('## '))
          return (
            `<h2>${inline(lines[0].slice(3))}</h2>` +
            (lines.length > 1 ? md(lines.slice(1).join('\n')) : '')
          );
        if (lines.every((l) => l.startsWith('- ')))
          return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
        return `<p>${inline(lines.join(' '))}</p>`;
      })
      .join('\n');

  /* Keep only what the site understands, so a bad save can't break or inject anything. */
  function clean(raw) {
    const out = {
      v: 1,
      rev: Number.isInteger(raw?.rev) ? raw.rev : 0,
      text: {},
      img: {},
      doc: {},
      seo: {},
      set: {},
    };
    const each = (o, f) =>
      o &&
      typeof o === 'object' &&
      Object.entries(o).forEach(
        ([k, v]) => /^[\w-]{1,60}$/.test(k) && k !== '__proto__' && f(k, v)
      );
    const str = (v, max) => typeof v === 'string' && v.length <= max;
    each(raw?.text, (k, v) => {
      if (str(v, 4000)) out.text[k] = v;
    });
    each(raw?.doc, (k, v) => {
      if (str(v, 60000)) out.doc[k] = v;
    });
    each(raw?.img, (k, v) => {
      const i = {};
      if (str(v?.src, 200) && SAFE_IMG.test(v.src)) i.src = v.src;
      if (str(v?.alt, 300)) i.alt = v.alt;
      if (Object.keys(i).length) out.img[k] = i;
    });
    each(raw?.seo, (k, v) => {
      const i = {};
      if (str(v?.title, 200)) i.title = v.title;
      if (str(v?.desc, 500)) i.desc = v.desc;
      if (Object.keys(i).length) out.seo[k] = i;
    });
    for (const k of ['ios', 'android', 'web'])
      if (str(raw?.set?.[k], 500) && /^https:\/\/[^\s"'<>]+$/.test(raw.set[k]))
        out.set[k] = raw.set[k];
    if (str(raw?.set?.email, 200) && /^[^\s@"'<>]+@[^\s@"'<>]+$/.test(raw.set.email))
      out.set.email = raw.set.email;
    return out;
  }
  return { esc, md, clean };
})();
