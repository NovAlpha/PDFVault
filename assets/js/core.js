/* PaperVault core: namespace, UI kit, router, session, boot */
window.PV = (function () {
  'use strict';
  const PV = {};
  PV.$ = (s, r) => (r || document).querySelector(s);
  PV.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  PV.reg = {};            // tool registry
  PV.cleanup = [];        // per-mount cleanup fns
  PV.current = 'home';
  PV.session = { files: 0, bytes: 0, outputs: 0, outBytes: 0 };
  let uidN = 0;
  PV.uid = () => 'u' + (++uidN) + '_' + Date.now().toString(36);
  PV.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  PV.fmtBytes = (n) => {
    if (!n && n !== 0) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  };
  PV.sanitize = (s) => (s || 'document').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'document';
  PV.baseName = (n) => PV.sanitize((n || 'document').replace(/\.pdf$/i, '').replace(/\.(png|jpe?g|webp)$/i, ''));
  PV.delay = (ms) => new Promise(r => setTimeout(r, ms || 0));
  PV.hexRgb = (h) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
    const v = m ? parseInt(m[1], 16) : 0;
    return { r: ((v >> 16) & 255) / 255, g: ((v >> 8) & 255) / 255, b: (v & 255) / 255 };
  };
  PV.readFile = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(new Uint8Array(r.result));
    r.onerror = () => rej(new Error('Could not read file.'));
    r.readAsArrayBuffer(file);
  });
  PV.readAsDataURL = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error('Could not read image.'));
    r.readAsDataURL(file);
  });
  PV.dataURLBytes = (d) => {
    const b = atob(d.split(',')[1]); const u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  };
  PV.downloadBlob = (name, blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = PV.sanitize(name);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  PV.downloadPdf = (name, bytes) => PV.downloadBlob(name, new Blob([bytes], { type: 'application/pdf' }));
  PV.canvasBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Canvas export failed')), type, q));
  PV.sessionAdd = (bytes, isOutput) => {
    if (isOutput) { PV.session.outputs++; PV.session.outBytes += bytes; }
    else { PV.session.files++; PV.session.bytes += bytes; }
    PV.updateMeters();
  };
  PV.updateMeters = () => {
    const f = PV.$('#mFiles'), b = PV.$('#mBytes'), o = PV.$('#mOut');
    if (f) f.textContent = PV.session.files;
    if (b) b.textContent = PV.fmtBytes(PV.session.bytes);
    if (o) o.textContent = PV.session.outputs;
  };

  /* ---------- icons ---------- */
  const P = {
    home: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    merge: '<path d="M8 7H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h4"/><path d="M16 7h4a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-4"/><path d="M12 3v18"/><path d="m9 15 3 3 3-3"/>',
    split: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M8.2 7.6 20 18M8.2 16.4 20 6"/>',
    organize: '<rect x="3" y="3" width="8" height="10" rx="1.5"/><rect x="13" y="11" width="8" height="10" rx="1.5"/><path d="M17 3v4m0 0 2-2m-2 2-2-2"/>',
    compress: '<path d="M12 3v6m0 0 3-3m-3 3L9 6"/><path d="M12 21v-6m0 0 3 3m-3-3-3 3"/><rect x="4" y="10.5" width="16" height="3" rx="1"/>',
    img2pdf: '<rect x="2.5" y="4" width="9" height="9" rx="1.5"/><circle cx="5.8" cy="7" r="1"/><path d="m3.5 12 3-3 2.5 2.5"/><path d="M14 8.5h5m0 0-2-2m2 2-2 2"/><rect x="14" y="12" width="7.5" height="9" rx="1.5"/>',
    pdf2img: '<rect x="2.5" y="3" width="7.5" height="9" rx="1.5"/><path d="M5 5.5h2.5M5 8h2.5"/><path d="M12 7.5h5m0 0-2-2m2 2-2 2"/><rect x="12.5" y="11" width="9" height="9" rx="1.5"/><circle cx="15.6" cy="14" r="1"/><path d="m13.5 19 3-3 2.5 2.5"/>',
    watermark: '<path d="M12 3s6 6.3 6 10.5a6 6 0 0 1-12 0C6 9.3 12 3 12 3Z"/><path d="M9.5 13.5a2.5 2.5 0 0 0 2.5 2.5"/>',
    numbers: '<path d="M9 3 7 21M17 3l-2 18M4 8h17M3 16h17"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    upload: '<path d="M12 16V4m0 0 4 4m-4-4L8 8"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    download: '<path d="M12 4v12m0 0 4-4m-4 4-4-4"/><path d="M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
    rotl: '<path d="M3 8a9 9 0 1 1-1 6"/><path d="M3 3v5h5"/>',
    rotr: '<path d="M21 8a9 9 0 1 0 1 6"/><path d="M21 3v5h-5"/>',
    chevL: '<path d="m15 6-6 6 6 6"/>', chevR: '<path d="m9 6 6 6-6 6"/>',
    up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m4.5 12.5 5 5 10-11"/>',
    undo: '<path d="M8 5 3 10l5 5"/><path d="M3 10h11a6 6 0 0 1 6 6v1"/>',
    redo: '<path d="m16 5 5 5-5 5"/><path d="M21 10H10a6 6 0 0 0-6 6v1"/>',
    zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.5-4.5M8 11h6M11 8v6"/>',
    zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.5-4.5M8 11h6"/>',
    fit: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>',
    type: '<path d="M5 6V4h14v2M12 4v16m-3 0h6"/>',
    pen: '<path d="m3 21 1.2-4.2L15.5 5.5a2.3 2.3 0 0 1 3 3L7.2 19.8 3 21Z"/><path d="m13.5 7.5 3 3"/>',
    marker: '<path d="m9 11 6-6 4 4-6 6H9v-4Z"/><path d="M5 15h4v4H4l1-4Z"/><path d="M3 21h9"/>',
    rect: '<rect x="4" y="5.5" width="16" height="13" rx="1.5"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
    eraser: '<path d="m5 15 8.5-8.5a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3L13 19H8l-3-3a1.5 1.5 0 0 1 0-1Z"/><path d="M10 20h10"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m4 18 5.5-5.5 3.5 3.5 3-3 4 4"/>',
    sig: '<path d="M3 17c3-6 5-9 6.5-9 1.6 0 .5 6 2 6s3-4 4.5-4 .8 3.5 2.5 3.5H21"/><path d="M3 21h18"/>',
    cursor: '<path d="m5 3 14 7-6.5 1.5L9 18 5 3Z"/>',
    moon: '<path d="M20 13.5A8 8 0 0 1 10.5 4 8 8 0 1 0 20 13.5Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.4 2.3c-.8.4-.9 1-.9 1.7"/><path d="M12 17h.01"/>',
    shield: '<path d="M12 3 5 6v5c0 5 3.2 8.4 7 10 3.8-1.6 7-5 7-10V6l-7-3Z"/><path d="m9 11.5 2 2 4-4.5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.5-4.5"/>',
    grip: '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',
    file: '<path d="M6 3h8l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v5h5"/>',
    sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
    alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v4m0 3h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
    arrowR: '<path d="M4 12h16m0 0-6-6m6 6-6 6"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'
  };
  PV.icon = (name, size, cls) => {
    size = size || 18;
    return `<svg class="ic ${cls || ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.file}</svg>`;
  };
  PV.fillIcons = (root) => PV.$$('[data-icon]', root || document).forEach(el => {
    el.outerHTML = PV.icon(el.dataset.icon, +el.dataset.size || 18);
  });

  /* ---------- tool metadata ---------- */
  PV.TOOLS = [
    { id: 'edit', name: 'Edit & Sign', desc: 'Add text, draw, highlight, shapes, images and your signature. Flatten & download.', icon: 'edit', acc: '#F59E0B', group: 'Edit & sign', tag: 'Popular' },
    { id: 'watermark', name: 'Watermark', desc: 'Stamp text over your pages with live preview — size, angle, opacity, tiling.', icon: 'watermark', acc: '#3B82F6', group: 'Edit & sign' },
    { id: 'numbers', name: 'Page numbers', desc: 'Insert page numbers in six positions with custom formats and margins.', icon: 'numbers', acc: '#22D3EE', group: 'Edit & sign' },
    { id: 'merge', name: 'Merge PDF', desc: 'Combine documents in any order. Drag to reorder, pick page ranges per file.', icon: 'merge', acc: '#6366F1', group: 'Organize', tag: 'Popular' },
    { id: 'split', name: 'Split PDF', desc: 'Extract ranges, burst every page, or cut into fixed-size chunks (ZIP).', icon: 'split', acc: '#EC4899', group: 'Organize' },
    { id: 'organize', name: 'Organize pages', desc: 'Reorder, rotate and delete pages on a visual board. Bulk actions + undo.', icon: 'organize', acc: '#8B5CF6', group: 'Organize' },
    { id: 'compress', name: 'Compress', desc: 'Lossless rebuild or smart rasterize for scans. See exact savings before download.', icon: 'compress', acc: '#34D399', group: 'Optimize', tag: 'Popular' },
    { id: 'img2pdf', name: 'Images → PDF', desc: 'Turn JPG / PNG / WebP into a polished PDF. Page size, margins, orientation.', icon: 'img2pdf', acc: '#FB7185', group: 'Convert' },
    { id: 'pdf2img', name: 'PDF → Images', desc: 'Export pages as crisp PNG or JPEG at up to 300 DPI. Single files or ZIP.', icon: 'pdf2img', acc: '#2DD4BF', group: 'Convert' }
  ];
  PV.toolMeta = (id) => PV.TOOLS.find(t => t.id === id);

  /* ---------- toast ---------- */
  PV.toast = (msg, opts) => {
    opts = opts || {};
    const type = opts.type || 'info';
    const ic = { success: 'check', error: 'alert', warn: 'alert', info: 'info' }[type];
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = `${PV.icon(ic, 17)}<div class="toast-msg">${msg}</div>${opts.action ? `<button class="toast-act">${opts.action.label}</button>` : ''}<button class="toast-x" aria-label="Dismiss">${PV.icon('x', 13)}</button>`;
    const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
    PV.$('.toast-x', el).onclick = kill;
    if (opts.action) PV.$('.toast-act', el).onclick = () => { opts.action.fn(); kill(); };
    PV.$('#toasts').appendChild(el);
    let t = setTimeout(kill, opts.timeout || 5200);
    el.onmouseenter = () => clearTimeout(t);
    el.onmouseleave = () => { t = setTimeout(kill, 2200); };
    return kill;
  };
  PV.err = (e, fallback) => {
    console.error(e);
    PV.toast((e && e.message) ? e.message : (fallback || 'Something went wrong.'), { type: 'error' });
  };

  /* ---------- modal ---------- */
  PV.modal = (opts) => {
    const root = PV.$('#modalRoot');
    root.innerHTML = '';
    const scrim = document.createElement('div');
    scrim.className = 'modal-scrim';
    scrim.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>${opts.title || ''}</h3><button class="icon-btn m-x" aria-label="Close">${PV.icon('x', 16)}</button></div>
      <div class="modal-body">${opts.body || ''}</div>
      ${opts.footer ? `<div class="modal-foot">${opts.footer}</div>` : ''}</div>`;
    root.appendChild(scrim);
    const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', onKey); opts.onClose && opts.onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey);
    scrim.addEventListener('pointerdown', e => { if (e.target === scrim) close(); });
    PV.$('.m-x', scrim).onclick = close;
    opts.onOpen && opts.onOpen(scrim, close);
    const f = PV.$('input,textarea,button.btn-primary', PV.$('.modal-body', scrim));
    if (f) setTimeout(() => f.focus(), 60);
    return { el: scrim, close };
  };

  /* ---------- UI kit ---------- */
  PV.field = (label, inner, hint, outId) =>
    `<div class="field"><div class="field-label"><span>${label}</span>${outId ? `<output id="${outId}"></output>` : ''}</div>${inner}${hint ? `<div class="field-hint" ${hint.id ? `id="${hint.id}"` : ''}>${hint.text || hint}</div>` : ''}</div>`;
  PV.range = (id, label, min, max, step, val, fmt) =>
    PV.field(label, `<input type="range" class="inp" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}">`, null, id + 'Out');
  PV.bindRange = (root, id, cb, fmt) => {
    const inp = PV.$('#' + id, root), out = PV.$('#' + id + 'Out', root);
    const upd = () => { if (out) out.textContent = fmt ? fmt(+inp.value) : inp.value; };
    inp.addEventListener('input', () => { upd(); cb && cb(+inp.value); });
    upd();
    return inp;
  };
  PV.select = (id, label, options, val) =>
    PV.field(label, `<select class="inp" id="${id}">${options.map(o => `<option value="${o[0]}" ${o[0] === val ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>`);
  PV.toggle = (id, label, checked) =>
    `<div class="field"><div class="toggle-row"><span>${label}</span><label class="switch"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}><i></i></label></div></div>`;
  PV.colorField = (id, label, val, swatches) =>
    PV.field(label, `<div class="color-row"><input type="color" class="swatch-input" id="${id}" value="${val}">${swatches ? `<div class="swatches" data-for="${id}">${swatches.map(c => `<button class="swatch ${c.toLowerCase() === val.toLowerCase() ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div>` : ''}</div>`);
  PV.bindSwatches = (root) => PV.$$('.swatches', root).forEach(sw => {
    const inp = PV.$('#' + sw.dataset.for, root);
    sw.addEventListener('click', e => {
      const b = e.target.closest('.swatch'); if (!b) return;
      inp.value = b.dataset.c;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      PV.$$('.swatch', sw).forEach(x => x.classList.toggle('on', x === b));
    });
    inp.addEventListener('input', () => PV.$$('.swatch', sw).forEach(x => x.classList.toggle('on', x.dataset.c.toLowerCase() === inp.value.toLowerCase())));
  });
  PV.stepper = (id, label, val, min, max) =>
    PV.field(label, `<div class="stepper"><button data-step="-1" aria-label="Decrease">${PV.icon('down', 14)}</button><input id="${id}" type="number" value="${val}" min="${min}" max="${max}"><button data-step="1" aria-label="Increase">${PV.icon('up', 14)}</button></div>`);
  PV.bindStepper = (root, id, cb) => {
    const inp = PV.$('#' + id, root), wrap = inp.closest('.stepper');
    const fire = () => { inp.value = PV.clamp(+inp.value || +inp.min, +inp.min, +inp.max); cb && cb(+inp.value); };
    wrap.addEventListener('click', e => {
      const b = e.target.closest('[data-step]'); if (!b) return;
      inp.value = +inp.value + (+b.dataset.step); fire();
    });
    inp.addEventListener('change', fire);
  };
  PV.dropzone = (id, opts) => {
    const o = Object.assign({ title: 'Drop your PDF here', sub: 'or <u>browse files</u> — nothing is uploaded, ever', mini: false, accept: '.pdf', multiple: false, icon: 'upload', alt: '' }, opts);
    return `<div class="dropzone ${o.mini ? 'dz-mini' : ''}" id="${id}" role="button" tabindex="0" style="--acc:${o.acc || 'var(--indigo)'}">
      <div class="dz-ic">${PV.icon(o.icon, o.mini ? 20 : 28)}</div>
      <h3>${o.title.replace('browse', '<u>browse</u>')}</h3><p>${o.sub}</p>
      ${o.alt ? `<div class="dz-alt">${o.alt}</div>` : ''}
      <input type="file" hidden ${o.multiple ? 'multiple' : ''} accept="${o.accept}">
    </div>`;
  };
  PV.bindDropzone = (root, id, onFiles) => {
    const dz = PV.$('#' + id, root); if (!dz) return;
    const inp = PV.$('input[type=file]', dz);
    const handle = (files) => {
      const ok = Array.from(files).filter(f => /\.pdf$/i.test(f.name) || /^application\/pdf$/.test(f.type) || /^image\/(png|jpeg|webp|bmp|gif)$/.test(f.type));
      if (!ok.length) { PV.toast('That file type isn’t supported here.', { type: 'warn' }); return; }
      onFiles(ok);
    };
    dz.addEventListener('click', e => { if (!e.target.closest('.dz-alt')) inp.click(); });
    dz.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    inp.addEventListener('change', () => { handle(inp.files); inp.value = ''; });
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
    dz.addEventListener('drop', e => handle(e.dataTransfer.files));
  };
  PV.setBusy = (btn, on, label) => {
    if (!btn) return;
    if (on) { btn.dataset.orig = btn.innerHTML; btn.innerHTML = `<span class="spin"></span>${label || 'Working…'}`; btn.disabled = true; }
    else { btn.innerHTML = btn.dataset.orig || btn.innerHTML; btn.disabled = false; }
  };
  PV.progressHTML = (id) => `<div class="progress-wrap" id="${id}"><div class="progress-top"><span class="p-label">Working…</span><b class="p-pct">0%</b></div><div class="progress-bar"><i></i></div></div>`;
  PV.setProgress = (root, id, p, label) => {
    const w = PV.$('#' + id, root); if (!w) return;
    PV.$('.p-pct', w).textContent = Math.round(p * 100) + '%';
    PV.$('.progress-bar i', w).style.width = (p * 100) + '%';
    if (label) PV.$('.p-label', w).textContent = label;
  };
  PV.reorderable = (container, itemSel, onMove) => {
    let from = null;
    container.addEventListener('dragstart', e => {
      const it = e.target.closest(itemSel); if (!it) return;
      from = +it.dataset.idx; it.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', String(from)); } catch (_) {}
    });
    container.addEventListener('dragend', () => PV.$$(itemSel, container).forEach(x => x.classList.remove('dragging', 'drag-over')));
    container.addEventListener('dragover', e => {
      const it = e.target.closest(itemSel); if (!it || from === null) return;
      e.preventDefault();
      PV.$$(itemSel, container).forEach(x => x.classList.toggle('drag-over', x === it && +x.dataset.idx !== from));
    });
    container.addEventListener('drop', e => {
      const it = e.target.closest(itemSel); if (!it || from === null) return;
      e.preventDefault();
      const to = +it.dataset.idx;
      if (to !== from) onMove(from, to);
      from = null;
    });
  };
  PV.toolHead = (id) => {
    const m = PV.toolMeta(id);
    return `<div class="tool-head" style="--acc:${m.acc}"><div class="tool-head-ic">${PV.icon(m.icon, 23)}</div><div><h1>${m.name}</h1><p>${m.desc}</p></div></div>`;
  };
  PV.parseRanges = (str, max) => {
    if (!str || !str.trim()) return { error: 'Enter at least one page or range.' };
    const out = [];
    for (const raw of str.split(',')) {
      const t = raw.trim();
      if (!t) return { error: 'Remove empty commas in the range.' };
      let m = t.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) { const a = +m[1], b = +m[2]; if (a < 1 || b > max || a > b) return { error: `Range “${t}” is outside 1–${max}.` }; for (let i = a; i <= b; i++) out.push(i); continue; }
      m = t.match(/^(\d+)\s*-\s*$/);
      if (m) { const a = +m[1]; if (a < 1 || a > max) return { error: `Range “${t}” is outside 1–${max}.` }; for (let i = a; i <= max; i++) out.push(i); continue; }
      if (/^\d+$/.test(t)) { const a = +t; if (a < 1 || a > max) return { error: `Page ${a} is outside 1–${max}.` }; out.push(a); continue; }
      return { error: `Couldn’t understand “${t}”. Try 1-3,5,8-10.` };
    }
    return { pages: out };
  };

  /* ---------- router ---------- */
  PV.go = (tool) => { location.hash = '#/' + tool; };
  function mount(tool) {
    if (!PV.reg[tool]) tool = 'home';
    PV.cleanup.forEach(fn => { try { fn(); } catch (_) {} });
    PV.cleanup = [];
    PV.current = tool;
    const view = PV.$('#view');
    view.innerHTML = '';
    view.classList.remove('view-anim'); void view.offsetWidth; view.classList.add('view-anim');
    PV.$$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.tool === tool));
    try { PV.reg[tool].mount(view); } catch (e) { PV.err(e, 'This tool failed to open.'); }
    view.scrollTop = 0; window.scrollTo({ top: 0 });
    const m = PV.toolMeta(tool);
    document.title = (m ? m.name + ' · ' : '') + 'PaperVault — Private PDF Studio';
  }
  function route() {
    const m = location.hash.match(/^#\/([a-z0-9]+)/i);
    mount(m ? m[1] : 'home');
  }

  /* ---------- sidebar ---------- */
  function buildNav() {
    const groups = {};
    PV.TOOLS.forEach(t => { (groups[t.group] = groups[t.group] || []).push(t); });
    let html = `<div class="nav-group"><div class="nav-label">Start</div>
      <button class="nav-item" data-tool="home" style="--acc:#8B5CF6">${PV.icon('home', 17)}<span>All tools</span></button></div>`;
    for (const g in groups) {
      html += `<div class="nav-group"><div class="nav-label">${g}</div>` + groups[g].map(t =>
        `<button class="nav-item" data-tool="${t.id}" style="--acc:${t.acc}">${PV.icon(t.icon, 17)}<span>${t.name}</span>${t.tag ? `<span class="nav-tag">${t.tag}</span>` : ''}</button>`).join('') + '</div>';
    }
    PV.$('#navGroups').innerHTML = html;
    PV.$('#navGroups').addEventListener('click', e => {
      const n = e.target.closest('.nav-item'); if (n) PV.go(n.dataset.tool);
    });
  }

  /* ---------- home ---------- */
  PV.reg.home = {
    mount(view) {
      view.innerHTML = `
      <section class="hero">
        <div>
          <span class="eyebrow">${PV.icon('shield', 13)} Private by design</span>
          <h1>Forge PDFs.<br><em>Never upload them.</em></h1>
          <p class="hero-copy">A complete PDF studio that runs inside this tab — merge, split, edit, sign, watermark and compress. Your documents are read into memory, processed by your own CPU, and saved straight back to your disk. <b>No server ever sees a byte.</b></p>
          <div class="hero-ctas">
            <button class="btn btn-primary btn-lg" id="heroEdit">${PV.icon('edit', 18)}Open the editor</button>
            <button class="btn btn-lg" id="heroSample">${PV.icon('sparkle', 18)}Try the sample document</button>
          </div>
          <div class="hero-stats">
            <span class="stat-chip"><b>9</b> tools</span><span class="stat-chip"><b>0</b> servers</span>
            <span class="stat-chip"><b>100%</b> client-side</span><span class="stat-chip"><b>MIT</b> open source</span>
          </div>
        </div>
        <div class="sample-card">
          <div class="sample-head"><span class="sample-title">${PV.icon('sparkle', 15)}Sample document</span><span class="sample-badge">generated locally</span></div>
          <div class="sample-stage" id="sampleStage"><div class="skel"></div></div>
          <div class="sample-meta" id="sampleMeta"><span>Meridian-Proposal.pdf</span><span>·</span><span>preparing…</span></div>
          <div class="sample-actions">
            <button class="btn btn-sm" data-seed="edit">${PV.icon('edit', 14)}Edit</button>
            <button class="btn btn-sm" data-seed="watermark">${PV.icon('watermark', 14)}Watermark</button>
            <button class="btn btn-sm" data-seed="compress">${PV.icon('compress', 14)}Compress</button>
          </div>
        </div>
      </section>
      <div class="section-head">
        <div><h2>Every tool, one vault</h2><p>Pick a tool — files stay in memory when you switch between them.</p></div>
        <label class="tool-search">${PV.icon('search', 16)}<input id="toolSearch" type="search" placeholder="Search tools…" aria-label="Search tools"><kbd>/</kbd></label>
      </div>
      <div class="cards" id="cards">
        ${PV.TOOLS.map((t, i) => `<button class="tcard" data-tool="${t.id}" style="--acc:${t.acc};animation-delay:${i * 45}ms" data-search="${(t.name + ' ' + t.desc + ' ' + t.group).toLowerCase()}">
          <div class="tcard-ic">${PV.icon(t.icon, 22)}</div>
          <h3>${t.name}${t.tag ? `<span class="tcard-tag">${t.tag}</span>` : ''}</h3><p>${t.desc}</p>
          <span class="tcard-go">${PV.icon('arrowR', 17)}</span></button>`).join('')}
        <div class="cards-empty" id="cardsEmpty" hidden>No tool matches that search. Try “merge”, “sign” or “image”.</div>
      </div>
      <section class="privacy-panel">
        <div>
          <h2>How it stays private</h2>
          <p class="lead">PaperVault is a static site. There is no backend to upload to — the architecture itself is the guarantee.</p>
          <div class="steps">
            <div class="step"><span class="step-n">1</span><div><b>Drop a file</b><span>The browser reads it into RAM with the File API. It never enters a network request.</span></div></div>
            <div class="step"><span class="step-n">2</span><div><b>Work locally</b><span>pdf-lib rewrites the document and PDF.js renders it — pure JavaScript &amp; Canvas, on your CPU.</span></div></div>
            <div class="step"><span class="step-n">3</span><div><b>Save to disk</b><span>The result becomes a Blob and downloads directly. Close the tab and every trace is gone.</span></div></div>
          </div>
        </div>
        <div class="meter-card">
          <h4>This session</h4>
          <div class="meter-row"><span>Files opened</span><b id="mFiles">0</b></div>
          <div class="meter-row"><span>Bytes processed</span><b id="mBytes">0 B</b></div>
          <div class="meter-row"><span>Files exported</span><b id="mOut">0</b></div>
          <div class="meter-row"><span>Bytes uploaded</span><b style="color:var(--green)">0 B</b></div>
          <div class="meter-bar"><i style="width:0%"></i></div>
          <div class="meter-note">${PV.icon('shield', 14)}Upload meter is hard-wired to zero.</div>
        </div>
      </section>
      <p class="home-foot"><b>PaperVault</b> · all processing stays in this tab · no accounts · no tracking · works from GitHub Pages</p>`;

      PV.updateMeters();
      PV.$('#heroEdit').onclick = () => PV.go('edit');
      PV.$('#heroSample').onclick = () => PV.seedSample('edit');
      PV.$('#cards').addEventListener('click', e => {
        const c = e.target.closest('.tcard'); if (c) PV.go(c.dataset.tool);
      });
      PV.$('.sample-actions', view).addEventListener('click', e => {
        const b = e.target.closest('[data-seed]'); if (b) PV.seedSample(b.dataset.seed);
      });
      const search = PV.$('#toolSearch');
      search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase(); let n = 0;
        PV.$$('.tcard', view).forEach(c => {
          const show = !q || c.dataset.search.includes(q);
          c.style.display = show ? '' : 'none'; if (show) n++;
        });
        PV.$('#cardsEmpty').hidden = n > 0;
      });
      PV.engine.sample().then(async (s) => {
        const stage = PV.$('#sampleStage'); if (!stage) return;
        try {
          const doc = await PV.engine.openPdf(s.bytes);
          const c = document.createElement('canvas');
          await PV.engine.renderPage(doc, 1, c, 0.62);
          doc.destroy();
          const cur = PV.$('#sampleStage'); if (!cur) return;
          cur.innerHTML = ''; cur.appendChild(c);
          PV.$('#sampleMeta').innerHTML = `<span>${s.name}</span><span>·</span><span>${s.pages} pages</span><span>·</span><span>${PV.fmtBytes(s.bytes.length)}</span>`;
        } catch (_) { const st = PV.$('#sampleStage'); if (st) st.innerHTML = '<span class="faint">Preview unavailable</span>'; }
      });
    }
  };

  PV.seedSample = async (toolId) => {
    try {
      const s = await PV.engine.sample();
      const tool = PV.reg[toolId];
      if (tool && tool.seed) await tool.seed(s.name, s.bytes.slice());
      PV.go(toolId);
    } catch (e) { PV.err(e, 'Could not prepare the sample.'); }
  };
  PV.newBlank = async () => {
    try {
      const { PDFDocument } = PDFLib;
      const doc = await PDFDocument.create();
      doc.addPage([595.28, 841.89]);
      doc.setProducer('PaperVault'); doc.setTitle('Untitled');
      const bytes = await doc.save();
      if (PV.reg.edit.seed) await PV.reg.edit.seed('Untitled.pdf', bytes, true);
      PV.go('edit');
      PV.toast('Blank A4 document created — add text, shapes or a signature.', { type: 'success' });
    } catch (e) { PV.err(e); }
  };

  /* ---------- theme / help / privacy ---------- */
  function initTheme() {
    const saved = localStorage.getItem('pv-theme');
    if (saved) document.documentElement.dataset.theme = saved;
    syncThemeIcon();
    PV.$('#themeBtn').onclick = () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      localStorage.setItem('pv-theme', next);
      syncThemeIcon();
    };
  }
  function syncThemeIcon() {
    PV.$('#themeBtn').innerHTML = PV.icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', 17);
  }
  function showPrivacy() {
    PV.modal({
      title: 'Your privacy, architecturally',
      body: `<ul class="priv-list">
        <li>${PV.icon('check', 17)}<span><b>No backend exists.</b> PaperVault is static HTML/JS on GitHub Pages. There is no endpoint that could receive your file.</span></li>
        <li>${PV.icon('check', 17)}<span><b>Files live in RAM.</b> The File API reads bytes into this tab; pdf-lib and PDF.js process them locally.</span></li>
        <li>${PV.icon('check', 17)}<span><b>Downloads are Blobs.</b> Results are assembled in memory and handed to the browser’s download manager.</span></li>
        <li>${PV.icon('check', 17)}<span><b>Verify it yourself:</b> open DevTools → Network, then edit a document. After the initial library load, the network stays silent.</span></li>
      </ul>
      <div class="priv-stats meter-card" style="margin-top:16px">
        <h4>Live session</h4>
        <div class="meter-row"><span>Files opened</span><b>${PV.session.files}</b></div>
        <div class="meter-row"><span>Bytes processed locally</span><b>${PV.fmtBytes(PV.session.bytes)}</b></div>
        <div class="meter-row"><span>Bytes uploaded</span><b style="color:var(--green)">0 B</b></div>
      </div>`,
      footer: `<button class="btn btn-primary m-close">Got it</button>`,
      onOpen(el, close) { PV.$('.m-close', el).onclick = close; }
    });
  }
  function showHelp() {
    PV.modal({
      title: 'Shortcuts & tips',
      body: `<div class="kbd-grid">
        <div><span>Search tools (home)</span><kbd>/</kbd></div>
        <div><span>Editor: select / text</span><kbd>V</kbd> <kbd>T</kbd></div>
        <div><span>Pen / highlighter</span><kbd>P</kbd> <kbd>H</kbd></div>
        <div><span>Rectangle / ellipse</span><kbd>R</kbd> <kbd>O</kbd></div>
        <div><span>Whiteout</span><kbd>W</kbd></div>
        <div><span>Undo / redo</span><kbd>Ctrl+Z</kbd> <kbd>Ctrl+Y</kbd></div>
        <div><span>Delete selection</span><kbd>Del</kbd></div>
        <div><span>Duplicate selection</span><kbd>Ctrl+D</kbd></div>
        <div><span>Nudge selection</span><kbd>Arrows</kbd> (+<kbd>Shift</kbd> ×10)</div>
        <div><span>Zoom</span><kbd>Ctrl+Wheel</kbd> / <kbd>+</kbd><kbd>−</kbd></div>
        <div><span>Prev / next page</span><kbd>←</kbd> <kbd>→</kbd></div>
        <div><span>Commit text</span><kbd>Enter</kbd> · newline <kbd>Shift+Enter</kbd></div>
      </div>
      <p class="field-hint" style="margin-top:14px">Tip: files stay loaded when you switch tools — organize pages, then jump to Watermark without re-uploading. Everything resets when you close the tab.</p>`,
      footer: `<button class="btn btn-primary m-close">Close</button>`,
      onOpen(el, close) { PV.$('.m-close', el).onclick = close; }
    });
  }

  /* ---------- boot ---------- */
  PV.boot = async () => {
    const status = PV.$('#bootStatus'), bar = PV.$('#bootBar');
    const step = (p, t) => { bar.style.width = p + '%'; status.textContent = t; };
    try {
      step(20, 'Checking engines…');
      const missing = [];
      if (!window.PDFLib) missing.push('pdf-lib');
      if (!window.pdfjsLib) missing.push('PDF.js');
      if (missing.length) throw new Error('Could not load: ' + missing.join(', ') + '. Check your connection (libraries load once from jsDelivr CDN) and retry.');
      step(55, 'Configuring PDF renderer…');
      PV.engine.init();
      step(75, 'Building the studio…');
      PV.fillIcons();
      buildNav();
      initTheme();
      PV.$('#privacyBtn').onclick = showPrivacy;
      PV.$('#helpBtn').onclick = showHelp;
      PV.$('#blankBtn').onclick = PV.newBlank;
      PV.$('#sampleBtn').onclick = () => PV.seedSample('edit');
      window.addEventListener('hashchange', route);
      document.addEventListener('keydown', (e) => {
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
        if (typing) return;
        if (e.key === '/' && PV.current === 'home') { e.preventDefault(); const s = PV.$('#toolSearch'); if (s) s.focus(); }
        if (e.key === '?') showHelp();
      });
      window.addEventListener('beforeunload', (e) => {
        const ed = PV.reg.edit;
        if (ed && ed.hasWork && ed.hasWork()) { e.preventDefault(); e.returnValue = ''; }
      });
      route();
      step(100, 'Ready — everything stays on this device.');
      PV.engine.sample(); // warm the sample in background
      await PV.delay(250);
      PV.$('#boot').classList.add('off');
    } catch (e) {
      console.error(e);
      status.textContent = 'Startup failed';
      PV.$('#bootErrorMsg').textContent = e.message || 'Unknown error while loading.';
      PV.$('#bootError').hidden = false;
      PV.$('.boot-bar').style.display = 'none';
    }
  };
  return PV;
})();
