/* PaperVault editor: annotate, draw, sign, flatten — all local */
(function () {
  'use strict';
  const PV = window.PV, E = PV.engine;
  const { PDFDocument, rgb } = PDFLib;
  const SW = ['#111827', '#EF4444', '#F59E0B', '#22C55E', '#3B82F6', '#EC4899'];
  const FONT_CSS = {
    helv: 'Helvetica, Arial, sans-serif',
    times: '"Times New Roman", Times, serif',
    courier: '"Courier New", Courier, monospace'
  };
  const imgCache = new Map();
  const getImg = (src) => {
    if (imgCache.has(src)) return Promise.resolve(imgCache.get(src));
    return E.loadImage(src).then(im => {
      if (imgCache.size > 60) imgCache.clear();
      imgCache.set(src, im);
      return im;
    });
  };

  const S = {
    name: null, bytes: null, pdfjs: null, pages: 0,
    ann: [], page: 1, zoom: 1, fit: true, tool: 'select',
    sel: null, history: [], future: [],
    styles: {
      text: { color: '#111827', fontSize: 22, opacity: 1, font: 'helv', bold: false, italic: false },
      pen: { color: '#3B82F6', size: 3, opacity: 1 },
      high: { color: '#F59E0B', size: 14, opacity: 0.35 },
      rect: { color: '#EF4444', size: 2.5, opacity: 1, fill: false },
      ellipse: { color: '#8B5CF6', size: 2.5, opacity: 1, fill: false },
      white: { color: '#FFFFFF', size: 0, opacity: 1 }
    },
    task: null, editing: null, view: null, baseInfo: null,
    _token: 0, _ro: null, _onClick: null, _nudgeT: null
  };

  const ann = () => S.ann[S.page - 1] || (S.ann[S.page - 1] = []);
  const styleKeyFor = (t) => (['text', 'pen', 'high', 'rect', 'ellipse', 'white', 'image'].includes(t) ? t : 'rect');

  const tool = {
    state: S,
    hasWork: () => S.ann.some(a => a && a.length),
    async seed(name, bytes, force) {
      if (!force && S.bytes && tool.hasWork() && S.name !== name) {
        const ok = await new Promise(res => {
          let settled = false;
          const done = (v) => { if (!settled) { settled = true; res(v); } };
          PV.modal({
            title: 'Replace current document?',
            body: `<p style="font-size:.9rem;color:var(--muted)">You have unsaved annotations on <b style="color:var(--ink)">${S.name}</b>. Loading a new document discards them.</p>`,
            footer: `<button class="btn" data-r="0">Keep working</button><button class="btn btn-danger" data-r="1">Replace</button>`,
            onOpen(el, close) {
              el.addEventListener('click', e => {
                const b = e.target.closest('[data-r]');
                if (b) { close(); done(b.dataset.r === '1'); }
              });
            },
            onClose: () => done(false)
          });
        });
        if (!ok) return;
      }
      if (S.pdfjs) { try { S.pdfjs.destroy(); } catch (_) {} }
      S.name = name;
      S.bytes = bytes.slice();
      S.pdfjs = await E.openPdf(S.bytes);
      S.pages = S.pdfjs.numPages;
      S.ann = Array.from({ length: S.pages }, () => []);
      S.page = 1; S.sel = null; S.history = []; S.future = [];
      S.fit = true; S.editing = null; S.baseInfo = null;
      PV.sessionAdd(bytes.length);
    },
    mount(view) {
      S.view = view;
      PV.cleanup.push(() => {
        if (S._ro) { S._ro.disconnect(); S._ro = null; }
        if (S.task) { try { S.task.cancel(); } catch (_) {} S.task = null; }
        if (S._onClick) { view.removeEventListener('click', S._onClick); S._onClick = null; }
        clearTimeout(S._nudgeT);
      });
      render();
    }
  };
  PV.reg.edit = tool;

  /* ---------- history ---------- */
  const snap = () => JSON.stringify(S.ann);
  function pushHistory() {
    const s = snap();
    if (S.history[S.history.length - 1] === s) return;
    S.history.push(s);
    if (S.history.length > 40) S.history.shift();
    S.future = [];
    syncHistoryBtns();
  }
  function undo() {
    if (!S.history.length) return;
    S.future.push(snap());
    S.ann = JSON.parse(S.history.pop());
    S.sel = null; redraw(); renderPanel(); syncHistoryBtns(); refreshThumbDots();
  }
  function redo() {
    if (!S.future.length) return;
    S.history.push(snap());
    S.ann = JSON.parse(S.future.pop());
    S.sel = null; redraw(); renderPanel(); syncHistoryBtns(); refreshThumbDots();
  }
  function syncHistoryBtns() {
    const u = PV.$('#edUndo'), r = PV.$('#edRedo');
    if (u) u.disabled = !S.history.length;
    if (r) r.disabled = !S.future.length;
  }

  /* ---------- render ---------- */
  function render() {
    const v = S.view;
    if (!v) return;
    if (S._ro) { S._ro.disconnect(); S._ro = null; }
    if (S._onClick) { v.removeEventListener('click', S._onClick); S._onClick = null; }

    if (!S.bytes) {
      v.innerHTML = PV.toolHead('edit') + `<div class="ed-empty" style="--acc:#F59E0B">` +
        PV.dropzone('edDrop', {
          title: 'Drop a PDF to edit & sign',
          sub: 'add text, draw, highlight, stamp images and your signature',
          acc: '#F59E0B', icon: 'edit',
          alt: `<button class="btn btn-sm" data-act="blank">${PV.icon('plus', 14)}Blank document</button><button class="btn btn-sm btn-ghost" data-act="sample">${PV.icon('sparkle', 14)}Open sample</button>`
        }) + `</div>`;
      PV.bindDropzone(v, 'edDrop', async (files) => {
        try { await tool.seed(files[0].name, await PV.readFile(files[0])); render(); }
        catch (e) { PV.err(e, 'Could not open that PDF.'); }
      });
      S._onClick = (e) => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        if (b.dataset.act === 'blank') PV.newBlank();
        if (b.dataset.act === 'sample') PV.seedSample('edit');
      };
      v.addEventListener('click', S._onClick);
      return;
    }

    const TB = [
      ['select', 'cursor', 'Select / move (V)'], ['text', 'type', 'Text (T)'],
      ['pen', 'pen', 'Pen (P)'], ['high', 'marker', 'Highlighter (H)'],
      ['rect', 'rect', 'Rectangle (R)'], ['ellipse', 'ellipse', 'Ellipse (O)'],
      ['white', 'eraser', 'Whiteout (W)']
    ];
    v.innerHTML = PV.toolHead('edit') + `
    <div class="ed-grid" style="--acc:#F59E0B">
      <div class="ed-thumbs" id="edThumbs"></div>
      <div class="ed-main">
        <div class="ed-toolbar">
          ${TB.map(t => `<button class="tb-btn ${S.tool === t[0] ? 'on' : ''}" data-tool="${t[0]}" title="${t[2]}">${PV.icon(t[1], 17)}</button>`).join('')}
          <span class="tb-sep"></span>
          <button class="tb-btn" data-act="image" title="Insert image">${PV.icon('image', 17)}</button>
          <button class="tb-btn" data-act="sig" title="Signature">${PV.icon('sig', 17)}</button>
          <span class="tb-sep"></span>
          <button class="tb-btn" id="edUndo" data-act="undo" title="Undo (Ctrl+Z)">${PV.icon('undo', 17)}</button>
          <button class="tb-btn" id="edRedo" data-act="redo" title="Redo (Ctrl+Y)">${PV.icon('redo', 17)}</button>
          <button class="tb-btn" data-act="del" title="Delete selection (Del)">${PV.icon('trash', 17)}</button>
          <span class="tb-spacer"></span>
          <div class="page-nav">
            <button class="tb-btn" data-act="prev" title="Previous page">${PV.icon('chevL', 16)}</button>
            <span class="pv" id="edPageLbl">${S.page} / ${S.pages}</span>
            <button class="tb-btn" data-act="next" title="Next page">${PV.icon('chevR', 16)}</button>
          </div>
          <span class="tb-sep"></span>
          <div class="zoomctl">
            <button class="tb-btn" data-act="zout" title="Zoom out">${PV.icon('zoomOut', 16)}</button>
            <span class="zv" id="edZoomLbl">${Math.round(S.zoom * 100)}%</span>
            <button class="tb-btn" data-act="zin" title="Zoom in">${PV.icon('zoomIn', 16)}</button>
            <button class="tb-btn" data-act="zfit" title="Fit width">${PV.icon('fit', 16)}</button>
          </div>
        </div>
        <div class="ed-stage" id="edStage"><div class="canvas-wrap" id="edWrap"><canvas id="edBase"></canvas><canvas class="overlay" id="edOv"></canvas></div></div>
        <div class="ed-hint"><kbd>V</kbd> select · <kbd>T</kbd> text · <kbd>P</kbd> pen · <kbd>H</kbd> highlight · <kbd>Ctrl+Z</kbd> undo · <kbd>Ctrl+wheel</kbd> zoom · double-click text to edit</div>
      </div>
      <div class="ed-panel">
        <div class="panel" id="edStylePanel"></div>
        <div class="panel"><div class="panel-title">${PV.icon('file', 14)}Document</div>
          <div class="fname" style="margin-bottom:2px">${S.name}</div>
          <div class="fmeta" style="margin-bottom:12px"><span>${PV.fmtBytes(S.bytes.length)}</span><span class="badge">${S.pages} pages</span></div>
          <div class="actionbar">
            <button class="btn btn-sm" data-act="addpage">${PV.icon('plus', 14)}Add blank page</button>
            <button class="btn btn-sm" data-act="clearpage">${PV.icon('eraser', 14)}Clear this page</button>
            <button class="btn btn-sm btn-ghost" data-act="close">${PV.icon('x', 14)}Close document</button>
          </div>
        </div>
        <div class="panel"><button class="btn btn-primary btn-block btn-lg" data-act="export">${PV.icon('download', 18)}Flatten &amp; download</button>
          <div class="field-hint" style="text-align:center;margin-top:8px">Annotations are baked into the PDF. Original untouched.</div>
        </div>
      </div>
    </div>`;
    buildThumbs();
    renderPanel();
    bindAll();
    renderPage();
    syncHistoryBtns();
  }

  function buildThumbs() {
    const rail = PV.$('#edThumbs');
    rail.innerHTML = Array.from({ length: S.pages }, (_, i) =>
      `<button class="ed-thumb ${i + 1 === S.page ? 'on' : ''}" data-page="${i + 1}"><canvas></canvas><span class="n">${i + 1}</span>${(S.ann[i] && S.ann[i].length) ? '<span class="dot"></span>' : ''}</button>`).join('');
    E.thumbGrid(S.pdfjs, PV.$$('.ed-thumb canvas', rail).map((c, i) => ({ canvas: c, page: i + 1 })), { width: 120 });
    rail.addEventListener('click', e => {
      const t = e.target.closest('[data-page]');
      if (t) gotoPage(+t.dataset.page);
    });
  }
  function refreshThumbDots() {
    PV.$$('.ed-thumb').forEach((t, i) => {
      const has = S.ann[i] && S.ann[i].length;
      let dot = PV.$('.dot', t);
      if (has && !dot) { dot = document.createElement('span'); dot.className = 'dot'; t.appendChild(dot); }
      if (!has && dot) dot.remove();
    });
  }

  async function renderPage() {
    const base = PV.$('#edBase'), ov = PV.$('#edOv'), wrap = PV.$('#edWrap'), stage = PV.$('#edStage');
    if (!base || !S.pdfjs) return;
    const token = ++S._token;
    try {
      if (S.task) { try { S.task.cancel(); } catch (_) {} S.task = null; }
      const page = await S.pdfjs.getPage(S.page);
      if (token !== S._token) return;
      const vp1 = page.getViewport({ scale: 1 });
      if (S.fit) S.zoom = PV.clamp(Math.max(260, stage.clientWidth - 46) / vp1.width, 0.3, 3);
      const vp = page.getViewport({ scale: S.zoom });
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      base.width = Math.ceil(vp.width * dpr); base.height = Math.ceil(vp.height * dpr);
      base.style.width = vp.width + 'px'; base.style.height = vp.height + 'px';
      wrap.style.width = vp.width + 'px'; wrap.style.height = vp.height + 'px';
      S.task = page.render({ canvasContext: base.getContext('2d'), viewport: vp, transform: [dpr, 0, 0, dpr, 0, 0] });
      await S.task.promise.catch(e => { if (e && e.name !== 'RenderingCancelledException') throw e; });
      if (token !== S._token) return;
      S.task = null;
      S.baseInfo = { pw: vp1.width, ph: vp1.height };
      ov.width = base.width; ov.height = base.height;
      ov.style.width = vp.width + 'px'; ov.style.height = vp.height + 'px';
      const zl = PV.$('#edZoomLbl'); if (zl) zl.textContent = Math.round(S.zoom * 100) + '%';
      const pl = PV.$('#edPageLbl'); if (pl) pl.textContent = S.page + ' / ' + S.pages;
      redraw();
    } catch (e) { if (token === S._token) PV.err(e, 'Could not render this page.'); }
  }

  let liveShape = null, drag = null;
  function redraw() {
    const ov = PV.$('#edOv'); if (!ov || !S.baseInfo) return;
    const ctx = ov.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ctx.setTransform(dpr * S.zoom, 0, 0, dpr * S.zoom, 0, 0);
    ctx.clearRect(0, 0, S.baseInfo.pw, S.baseInfo.ph);
    for (const o of ann()) {
      if (S.editing && S.editing.obj === o) continue;
      drawObj(ctx, o);
    }
    if (liveShape) drawObj(ctx, liveShape);
    if (S.sel && ann().includes(S.sel)) drawSelection(ctx, S.sel);
  }
  function drawObj(ctx, o) {
    ctx.save();
    ctx.globalAlpha = o.opacity != null ? o.opacity : 1;
    if (o.type === 'pen' || o.type === 'high') {
      ctx.strokeStyle = o.color; ctx.lineWidth = o.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      (o.pts || []).forEach((p, i) => {
        const x = o.x + p[0] * o.w, y = o.y + p[1] * o.h;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      if (o.pts && o.pts.length === 1) {
        const x = o.x + o.pts[0][0] * o.w, y = o.y + o.pts[0][1] * o.h;
        ctx.lineTo(x + 0.1, y + 0.1);
      }
      ctx.stroke();
    } else if (o.type === 'rect' || o.type === 'white') {
      if (o.type === 'white') {
        ctx.globalAlpha = 1; ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(o.x, o.y, o.w, o.h);
      } else {
        if (o.fill) {
          ctx.fillStyle = o.color;
          ctx.globalAlpha = (o.opacity != null ? o.opacity : 1) * 0.3;
          ctx.fillRect(o.x, o.y, o.w, o.h);
          ctx.globalAlpha = o.opacity != null ? o.opacity : 1;
        }
        ctx.strokeStyle = o.color; ctx.lineWidth = o.size;
        ctx.strokeRect(o.x, o.y, o.w, o.h);
      }
    } else if (o.type === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, Math.abs(o.w / 2), Math.abs(o.h / 2), 0, 0, Math.PI * 2);
      if (o.fill) {
        ctx.fillStyle = o.color;
        ctx.globalAlpha = (o.opacity != null ? o.opacity : 1) * 0.3;
        ctx.fill();
        ctx.globalAlpha = o.opacity != null ? o.opacity : 1;
      }
      ctx.strokeStyle = o.color; ctx.lineWidth = o.size; ctx.stroke();
    } else if (o.type === 'text') {
      ctx.fillStyle = o.color;
      ctx.font = `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : '400 '}${o.fontSize}px ${FONT_CSS[o.font]}`;
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
      o.text.split('\n').forEach((ln, i) => ctx.fillText(ln, o.x, o.y + o.fontSize * 0.8 + i * o.fontSize * 1.25));
    } else if (o.type === 'image') {
      const im = imgCache.get(o.src);
      if (im) ctx.drawImage(im, o.x, o.y, o.w, o.h);
      else getImg(o.src).then(() => redraw()).catch(() => {});
    }
    ctx.restore();
  }
  function handles(o) {
    if (o.type === 'text') return [{ k: 'br', x: o.x + o.w + 3, y: o.y + o.h + 3 }];
    return [
      { k: 'tl', x: o.x - 3, y: o.y - 3 }, { k: 'tr', x: o.x + o.w + 3, y: o.y - 3 },
      { k: 'bl', x: o.x - 3, y: o.y + o.h + 3 }, { k: 'br', x: o.x + o.w + 3, y: o.y + o.h + 3 }
    ];
  }
  function drawSelection(ctx, o) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#6366F1'; ctx.lineWidth = 1.4 / S.zoom;
    ctx.setLineDash([5 / S.zoom, 4 / S.zoom]);
    ctx.strokeRect(o.x - 3, o.y - 3, o.w + 6, o.h + 6);
    ctx.setLineDash([]);
    const hs = 7 / S.zoom;
    handles(o).forEach(h => {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#6366F1'; ctx.lineWidth = 1.4 / S.zoom;
      ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
      ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
    });
    ctx.restore();
  }
  function measureText(o) {
    const c = document.createElement('canvas').getContext('2d');
    c.font = `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : '400 '}${o.fontSize}px ${FONT_CSS[o.font]}`;
    const lines = (o.text || ' ').split('\n');
    o.w = Math.max(10, ...lines.map(l => c.measureText(l || ' ').width));
    o.h = o.fontSize * (1 + 1.25 * (lines.length - 1));
  }

  /* ---------- pointer ---------- */
  function ptFromEvent(e) {
    const r = PV.$('#edOv').getBoundingClientRect();
    return { x: (e.clientX - r.left) / S.zoom, y: (e.clientY - r.top) / S.zoom };
  }
  function hitTest(pt) {
    const list = ann();
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i], pad = Math.max(4, (o.size || 0) / 2);
      if (pt.x >= o.x - pad && pt.x <= o.x + o.w + pad && pt.y >= o.y - pad && pt.y <= o.y + o.h + pad) return o;
    }
    return null;
  }
  function hitHandle(pt) {
    if (!S.sel) return null;
    const r = 8 / S.zoom;
    return handles(S.sel).find(h => Math.abs(pt.x - h.x) < r && Math.abs(pt.y - h.y) < r) || null;
  }
  function bindOverlay() {
    const ov = PV.$('#edOv');
    ov.addEventListener('pointerdown', (e) => {
      if (S.editing || !S.baseInfo) return;
      ov.setPointerCapture(e.pointerId);
      const pt = ptFromEvent(e), st = S.styles;
      if (S.tool === 'select') {
        const h = hitHandle(pt);
        if (h) {
          drag = { mode: 'resize', k: h.k, start: pt, orig: Object.assign({}, S.sel), aspect: S.sel.w / Math.max(1, S.sel.h) };
          return;
        }
        const hit = hitTest(pt);
        S.sel = hit;
        if (hit) drag = { mode: 'move', start: pt, ox: hit.x, oy: hit.y };
        renderPanel(); redraw();
        return;
      }
      if (S.tool === 'text') {
        const hit = hitTest(pt);
        if (hit && hit.type === 'text') { S.sel = hit; startTextEdit(hit, false); return; }
        const o = Object.assign({ type: 'text', x: pt.x, y: Math.max(0, pt.y - st.text.fontSize * 0.6), text: '' }, st.text);
        measureText(o);
        startTextEdit(o, true);
        return;
      }
      if (S.tool === 'pen' || S.tool === 'high') {
        const s = S.tool === 'pen' ? st.pen : st.high;
        liveShape = { type: S.tool, color: s.color, size: s.size, opacity: s.opacity, raw: [[pt.x, pt.y]], x: pt.x, y: pt.y, w: 1, h: 1, pts: [[0, 0]] };
        drag = { mode: 'draw' };
        return;
      }
      if (S.tool === 'rect' || S.tool === 'ellipse' || S.tool === 'white') {
        const s = S.tool === 'white' ? st.white : st[S.tool];
        liveShape = { type: S.tool, x: pt.x, y: pt.y, w: 0, h: 0, color: s.color, size: s.size, opacity: S.tool === 'white' ? 1 : s.opacity, fill: s.fill || false };
        drag = { mode: 'shape', start: pt };
      }
    });
    ov.addEventListener('pointermove', (e) => {
      const pt = ptFromEvent(e);
      if (!drag) {
        if (S.tool === 'select') {
          const h = hitHandle(pt);
          ov.style.cursor = h ? (h.k === 'tl' || h.k === 'br' ? 'nwse-resize' : 'nesw-resize') : (hitTest(pt) ? 'move' : 'default');
        } else ov.style.cursor = S.tool === 'text' ? 'text' : 'crosshair';
        return;
      }
      if (drag.mode === 'move' && S.sel) {
        S.sel.x = drag.ox + (pt.x - drag.start.x);
        S.sel.y = drag.oy + (pt.y - drag.start.y);
        redraw();
      } else if (drag.mode === 'resize' && S.sel) {
        const o = S.sel, g = drag.orig;
        let nx = g.x, ny = g.y, nw = g.w, nh = g.h;
        const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
        if (drag.k.includes('r')) nw = g.w + dx;
        if (drag.k.includes('l')) { nw = g.w - dx; nx = g.x + dx; }
        if (drag.k.includes('b')) nh = g.h + dy;
        if (drag.k.includes('t')) { nh = g.h - dy; ny = g.y + dy; }
        if (o.type === 'text') {
          const k = PV.clamp(nh / Math.max(1, g.h), 0.1, 12);
          o.fontSize = PV.clamp(Math.round(drag.orig.fontSize * k), 6, 200);
          measureText(o);
        } else {
          if (o.type === 'image') { nh = nw / drag.aspect; if (drag.k.includes('t')) ny = g.y + g.h - nh; }
          if (nw < 6) nw = 6;
          if (nh < 6) nh = 6;
          o.x = nx; o.y = ny; o.w = nw; o.h = nh;
        }
        redraw();
      } else if (drag.mode === 'draw' && liveShape) {
        liveShape.raw.push([pt.x, pt.y]);
        const xs = liveShape.raw.map(p => p[0]), ys = liveShape.raw.map(p => p[1]);
        const pad = liveShape.size / 2 + 1;
        const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad;
        liveShape.x = minX; liveShape.y = minY;
        liveShape.w = Math.max(1, Math.max(...xs) - minX + pad);
        liveShape.h = Math.max(1, Math.max(...ys) - minY + pad);
        liveShape.pts = liveShape.raw.map(p => [(p[0] - minX) / liveShape.w, (p[1] - minY) / liveShape.h]);
        redraw();
      } else if (drag.mode === 'shape' && liveShape) {
        liveShape.x = Math.min(drag.start.x, pt.x);
        liveShape.y = Math.min(drag.start.y, pt.y);
        liveShape.w = Math.abs(pt.x - drag.start.x);
        liveShape.h = Math.abs(pt.y - drag.start.y);
        redraw();
      }
    });
    const finish = () => {
      if (!drag) return;
      if (drag.mode === 'draw' && liveShape && liveShape.raw.length) {
        delete liveShape.raw;
        ann().push(liveShape); pushHistory(); refreshThumbDots();
      } else if (drag.mode === 'shape' && liveShape) {
        if (liveShape.w > 3 && liveShape.h > 3) { ann().push(liveShape); pushHistory(); refreshThumbDots(); }
      } else if ((drag.mode === 'move' || drag.mode === 'resize') && S.sel) {
        pushHistory(); renderPanel();
      }
      liveShape = null; drag = null; redraw();
    };
    ov.addEventListener('pointerup', finish);
    ov.addEventListener('pointercancel', finish);
    ov.addEventListener('dblclick', (e) => {
      const hit = hitTest(ptFromEvent(e));
      if (hit && hit.type === 'text') { S.sel = hit; startTextEdit(hit, false); }
    });
    ov.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      S.fit = false;
      S.zoom = PV.clamp(S.zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.3, 3.5);
      renderPage();
    }, { passive: false });
  }

  /* ---------- inline text ---------- */
  function startTextEdit(o, isNew) {
    S.editing = { obj: o, isNew };
    const wrap = PV.$('#edWrap');
    const ta = document.createElement('textarea');
    ta.className = 'text-edit';
    ta.value = o.text;
    ta.style.left = (o.x * S.zoom - 3) + 'px';
    ta.style.top = (o.y * S.zoom - 3) + 'px';
    ta.style.font = `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : '400 '}${o.fontSize * S.zoom}px ${FONT_CSS[o.font]}`;
    ta.style.color = o.color;
    ta.style.width = Math.max(140, (o.w || 100) * S.zoom + 30) + 'px';
    ta.style.height = Math.max(o.fontSize * S.zoom * 1.6, 34) + 'px';
    wrap.appendChild(ta);
    const grow = () => {
      ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 4) + 'px';
      ta.style.width = 'auto'; ta.style.width = Math.max(140, ta.scrollWidth + 24) + 'px';
    };
    ta.addEventListener('input', grow);
    setTimeout(() => { ta.focus(); grow(); }, 30);
    const commit = (cancel) => {
      if (!S.editing) return;
      const val = ta.value.replace(/\s+$/, '');
      S.editing = null;
      ta.remove();
      if (!cancel && val.trim()) {
        o.text = val; measureText(o);
        if (isNew) ann().push(o);
        S.sel = o; S.tool = 'select';
        pushHistory(); refreshThumbDots(); syncToolbar(); renderPanel();
      }
      redraw();
    };
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(false); }
      if (e.key === 'Escape') commit(true);
    });
    ta.addEventListener('blur', () => commit(false));
    redraw();
  }

  /* ---------- style panel ---------- */
  function renderPanel() {
    const p = PV.$('#edStylePanel'); if (!p) return;
    const sel = S.sel;
    const key = sel ? styleKeyFor(sel.type) : (S.tool === 'select' ? 'rect' : styleKeyFor(S.tool));
    const target = sel || S.styles[key] || S.styles.rect;
    const isText = key === 'text', isShape = key === 'rect' || key === 'ellipse';
    const isStroke = key === 'pen' || key === 'high', isImage = key === 'image';
    const label = sel
      ? 'Selection · ' + ({ text: 'text', pen: 'ink', high: 'highlight', rect: 'rectangle', ellipse: 'ellipse', white: 'whiteout', image: 'image' }[sel.type] || sel.type)
      : ({ select: 'Shape defaults', text: 'Text', pen: 'Pen', high: 'Highlighter', rect: 'Rectangle', ellipse: 'Ellipse', white: 'Whiteout' }[S.tool] || 'Style');

    p.innerHTML = `<div class="panel-title">${PV.icon('pen', 14)}${label}</div>
      ${(key === 'white') ? '<div class="field-hint" style="margin-bottom:10px">Whiteout paints opaque white to cover content.</div>' : PV.colorField('epColor', 'Colour', target.color || '#111827', SW)}
      ${isText ? `
        ${PV.stepper('epFont', 'Font size', target.fontSize, 6, 200)}
        ${PV.select('epFam', 'Typeface', [['helv', 'Helvetica'], ['times', 'Times'], ['courier', 'Courier']], target.font)}
        <div class="field"><div class="toggle-row"><span>Bold</span><label class="switch"><input type="checkbox" id="epBold" ${target.bold ? 'checked' : ''}><i></i></label></div></div>
        <div class="field"><div class="toggle-row"><span>Italic</span><label class="switch"><input type="checkbox" id="epItalic" ${target.italic ? 'checked' : ''}><i></i></label></div></div>` : ''}
      ${(isStroke || isShape) ? PV.range('epSize', 'Stroke width', 1, 24, 0.5, target.size, v => v + ' pt') : ''}
      ${isShape ? `<div class="field"><div class="toggle-row"><span>Fill shape</span><label class="switch"><input type="checkbox" id="epFill" ${target.fill ? 'checked' : ''}><i></i></label></div></div>` : ''}
      ${key !== 'white' ? PV.range('epOp', 'Opacity', 10, 100, 1, Math.round((target.opacity != null ? target.opacity : 1) * 100), v => v + '%') : ''}
      ${isImage ? '<div class="field-hint">Drag to move · corners resize with locked proportions.</div>' : ''}
      ${sel ? `<div class="actionbar" style="margin-top:12px">
        <button class="btn btn-sm" data-act="dup">${PV.icon('copy', 14)}Duplicate</button>
        <button class="btn btn-sm btn-danger" data-act="del">${PV.icon('trash', 14)}Delete</button></div>` : ''}`;

    PV.bindSwatches(p);
    const after = () => { if (sel && sel.type === 'text') measureText(sel); redraw(); };
    const commit = () => { if (sel) pushHistory(); };
    const live = (id, fn) => {
      const el = PV.$('#' + id, p); if (!el) return;
      el.addEventListener('input', () => { fn(el); after(); });
      el.addEventListener('change', commit);
    };
    const instant = (id, fn) => {
      const el = PV.$('#' + id, p); if (!el) return;
      el.addEventListener('change', () => { fn(el); after(); commit(); });
    };
    live('epColor', el => target.color = el.value);
    if (isStroke || isShape) PV.bindRange(p, 'epSize', v => { target.size = v; redraw(); });
    if (key !== 'white') PV.bindRange(p, 'epOp', v => { target.opacity = v / 100; redraw(); });
    ['epSize', 'epOp'].forEach(id => { const el = PV.$('#' + id, p); if (el) el.addEventListener('change', commit); });
    if (isText) {
      PV.bindStepper(p, 'epFont', v => { target.fontSize = v; after(); commit(); });
      instant('epFam', el => target.font = el.value);
      instant('epBold', el => target.bold = el.checked);
      instant('epItalic', el => target.italic = el.checked);
    }
    if (isShape) instant('epFill', el => target.fill = el.checked);
  }

  /* ---------- actions ---------- */
  function syncToolbar() {
    PV.$$('.tb-btn[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === S.tool));
  }
  function setTool(t) { S.tool = t; S.sel = null; syncToolbar(); renderPanel(); redraw(); }
  function gotoPage(n) {
    n = PV.clamp(n, 1, S.pages);
    if (n === S.page) return;
    S.page = n; S.sel = null;
    PV.$$('.ed-thumb').forEach(t => t.classList.toggle('on', +t.dataset.page === n));
    renderPanel(); renderPage();
    const th = PV.$(`.ed-thumb[data-page="${n}"]`);
    if (th) th.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function deleteSel() {
    if (!S.sel) return;
    const list = ann(), i = list.indexOf(S.sel);
    if (i < 0) return;
    list.splice(i, 1); S.sel = null;
    pushHistory(); redraw(); renderPanel(); refreshThumbDots();
    PV.toast('Deleted.', { type: 'info', timeout: 3500, action: { label: 'Undo', fn: undo } });
  }
  function duplicateSel() {
    if (!S.sel) return;
    const c = JSON.parse(JSON.stringify(S.sel));
    c.x += 12; c.y += 12;
    ann().push(c); S.sel = c;
    pushHistory(); redraw(); renderPanel(); refreshThumbDots();
  }
  async function insertImageFile(file) {
    if (!S.baseInfo) { PV.toast('The page is still rendering — try again in a moment.', { type: 'warn' }); return; }
    try {
      let d = await PV.readAsDataURL(file);
      if (!/^data:image\/(png|jpeg)/i.test(d)) d = (await E.imageToPng(d, 1600)).dataURL;
      else {
        const im0 = await E.loadImage(d);
        if (Math.max(im0.naturalWidth, im0.naturalHeight) > 1600) d = (await E.imageToPng(d, 1600)).dataURL;
      }
      const im = await getImg(d);
      const W = S.baseInfo.pw;
      const w = Math.min(320, W * 0.5), h = w * im.naturalHeight / im.naturalWidth;
      const o = { type: 'image', src: d, x: (W - w) / 2, y: (S.baseInfo.ph - h) / 2, w, h, opacity: 1 };
      ann().push(o); S.sel = o; S.tool = 'select';
      pushHistory(); syncToolbar(); renderPanel(); redraw(); refreshThumbDots();
      PV.toast('Image placed — drag to move, corners to resize.', { type: 'success', timeout: 3500 });
    } catch (e) { PV.err(e, 'Could not insert that image.'); }
  }
  function pickImage() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
    inp.onchange = () => inp.files[0] && insertImageFile(inp.files[0]);
    inp.click();
  }

  /* ---------- signature ---------- */
  function trimCanvas(c) {
    const ctx = c.getContext('2d'), w = c.width, h = c.height;
    const d = ctx.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 12) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    const pad = 10;
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(w, maxX + pad); maxY = Math.min(h, maxY + pad);
    const out = document.createElement('canvas');
    out.width = maxX - minX; out.height = maxY - minY;
    out.getContext('2d').drawImage(c, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
    return out;
  }
  function signatureModal() {
    let mode = 'draw', ink = false, color = '#1E1B4B';
    PV.modal({
      title: 'Add your signature',
      body: `
        <div class="sig-tabs"><button data-m="draw" class="on">Draw</button><button data-m="type">Type</button></div>
        <div id="sigDrawPane">
          <div class="sig-pad-wrap"><canvas class="sig-pad" id="sigPad"></canvas><div class="sig-baseline"></div><div class="sig-hint">sign above the line</div></div>
        </div>
        <div id="sigTypePane" hidden>
          <input class="inp" id="sigName" placeholder="Your name" maxlength="40">
          <div class="sig-type-preview" id="sigPreview">Your name</div>
        </div>
        <div class="sig-colors"><span class="field-label" style="margin:0">Ink</span>
          ${['#1E1B4B', '#1D4ED8', '#111827'].map((c, i) => `<button class="swatch ${i === 0 ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}
          <span style="flex:1"></span><button class="btn btn-sm btn-ghost" id="sigClear">${PV.icon('eraser', 14)}Clear</button>
        </div>`,
      footer: `<button class="btn" id="sigCancel">Cancel</button><button class="btn btn-primary" id="sigAdopt" disabled>${PV.icon('sig', 16)}Adopt &amp; place</button>`,
      onOpen(el, close) {
        const pad = PV.$('#sigPad', el), adopt = PV.$('#sigAdopt', el);
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const ctx = pad.getContext('2d');
        const sizePad = () => {
          const w = pad.clientWidth || 500;
          pad.width = w * dpr; pad.height = 200 * dpr;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        sizePad();
        let drawing = false, last = null, lastMid = null;
        const pos = (e) => { const r = pad.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
        pad.addEventListener('pointerdown', e => {
          pad.setPointerCapture(e.pointerId);
          drawing = true; ink = true; adopt.disabled = false;
          last = pos(e); lastMid = last;
          ctx.fillStyle = color; ctx.beginPath(); ctx.arc(last.x, last.y, 1.4, 0, 7); ctx.fill();
        });
        pad.addEventListener('pointermove', e => {
          if (!drawing) return;
          const p = pos(e), mid = { x: (last.x + p.x) / 2, y: (last.y + p.y) / 2 };
          ctx.strokeStyle = color; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.beginPath(); ctx.moveTo(lastMid.x, lastMid.y); ctx.quadraticCurveTo(last.x, last.y, mid.x, mid.y); ctx.stroke();
          last = p; lastMid = mid;
        });
        ['pointerup', 'pointercancel'].forEach(ev => pad.addEventListener(ev, () => { drawing = false; }));
        PV.$('#sigClear', el).onclick = () => {
          ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, pad.width, pad.height); ctx.restore();
          ink = false; adopt.disabled = mode === 'draw';
        };
        PV.$$('.sig-tabs button', el).forEach(b => b.onclick = () => {
          mode = b.dataset.m;
          PV.$$('.sig-tabs button', el).forEach(x => x.classList.toggle('on', x === b));
          PV.$('#sigDrawPane', el).hidden = mode !== 'draw';
          PV.$('#sigTypePane', el).hidden = mode !== 'type';
          adopt.disabled = mode === 'draw' ? !ink : !PV.$('#sigName', el).value.trim();
          if (mode === 'draw') sizePad();
        });
        const nameInp = PV.$('#sigName', el), prev = PV.$('#sigPreview', el);
        nameInp.addEventListener('input', () => {
          prev.textContent = nameInp.value.trim() || 'Your name';
          prev.style.color = color;
          adopt.disabled = !nameInp.value.trim();
        });
        PV.$$('.sig-colors .swatch', el).forEach(s => s.onclick = () => {
          color = s.dataset.c;
          PV.$$('.sig-colors .swatch', el).forEach(x => x.classList.toggle('on', x === s));
          prev.style.color = color;
        });
        PV.$('#sigCancel', el).onclick = close;
        adopt.onclick = async () => {
          if (!S.baseInfo) { PV.toast('The page is still rendering — try again.', { type: 'warn' }); return; }
          try {
            let src;
            if (mode === 'draw') {
              const trimmed = trimCanvas(pad);
              if (!trimmed) { PV.toast('Draw your signature first.', { type: 'warn' }); return; }
              src = trimmed.toDataURL('image/png');
            } else {
              const c = document.createElement('canvas'); c.width = 900; c.height = 260;
              const cc = c.getContext('2d');
              cc.fillStyle = color; cc.font = 'italic 600 110px Fraunces, Georgia, serif';
              cc.textAlign = 'center'; cc.textBaseline = 'middle';
              cc.fillText(nameInp.value.trim(), 450, 130);
              const t = trimCanvas(c);
              if (!t) { PV.toast('Type your name first.', { type: 'warn' }); return; }
              src = t.toDataURL('image/png');
            }
            const im = await getImg(src);
            const W = S.baseInfo.pw;
            const w = Math.min(240, W * 0.42), h = w * im.naturalHeight / im.naturalWidth;
            const o = { type: 'image', src, x: (W - w) / 2, y: S.baseInfo.ph * 0.62, w, h, opacity: 1 };
            ann().push(o); S.sel = o; S.tool = 'select';
            pushHistory(); syncToolbar(); renderPanel(); redraw(); refreshThumbDots();
            close();
            PV.toast('Signature placed — drag it onto the line.', { type: 'success' });
          } catch (e) { PV.err(e, 'Could not place signature.'); }
        };
      }
    });
  }

  /* ---------- export ---------- */
  const EXTRA_WINANSI = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ\u008D‘’“”•–—˜™š›œž\u009DŸ';
  function safeText(t) {
    let dropped = 0;
    const out = Array.from(String(t).replace(/[\r\t]/g, ' ')).map(ch => {
      const c = ch.codePointAt(0);
      if ((c >= 0x20 && c <= 0x7E) || (c >= 0xA0 && c <= 0xFF) || EXTRA_WINANSI.includes(ch)) return ch;
      dropped++;
      return '?';
    }).join('');
    return { text: out, dropped };
  }
  async function exportPdf(btn) {
    PV.setBusy(btn, true, 'Flattening…');
    let dropped = 0, failed = 0;
    try {
      const doc = await E.libLoad(S.bytes);
      doc.setProducer('PaperVault');
      const fontCache = {};
      const getFont = (fam, b, i) => {
        const k = E.fontKey(fam, b, i);
        return fontCache[k] || (fontCache[k] = E.embedFont(doc, fam, b, i));
      };
      let touched = 0;
      for (let pi = 0; pi < S.pages; pi++) {
        const list = S.ann[pi];
        if (!list || !list.length) continue;
        touched++;
        const page = doc.getPage(pi);
        const { width: W, height: H } = page.getSize();
        for (const o of list) {
          try {
            const c = PV.hexRgb(o.color || '#000000');
            const col = rgb(c.r, c.g, c.b);
            const op = o.opacity != null ? o.opacity : 1;
            if (o.type === 'text') {
              const font = await getFont(o.font, o.bold, o.italic);
              o.text.split('\n').forEach((ln, i) => {
                if (!ln.trim()) return;
                const s = safeText(ln);
                dropped += s.dropped;
                page.drawText(s.text, {
                  x: o.x, y: H - (o.y + o.fontSize * 0.8) - i * o.fontSize * 1.25,
                  size: o.fontSize, font, color: col, opacity: op
                });
              });
            } else if (o.type === 'rect' || o.type === 'white') {
              page.drawRectangle({
                x: o.x, y: H - o.y - o.h, width: o.w, height: o.h,
                color: o.type === 'white' ? rgb(1, 1, 1) : (o.fill ? col : undefined),
                opacity: o.type === 'white' ? 1 : (o.fill ? op * 0.3 : 0),
                borderColor: o.type === 'white' ? undefined : col,
                borderWidth: o.type === 'white' ? 0 : o.size,
                borderOpacity: op
              });
            } else if (o.type === 'ellipse') {
              page.drawEllipse({
                x: o.x + o.w / 2, y: H - o.y - o.h / 2,
                xScale: Math.max(0.5, o.w / 2), yScale: Math.max(0.5, o.h / 2),
                color: o.fill ? col : undefined, opacity: o.fill ? op * 0.3 : 0,
                borderColor: col, borderWidth: o.size, borderOpacity: op
              });
            } else if (o.type === 'pen' || o.type === 'high') {
              const pts = (o.pts || []).map(p => [o.x + p[0] * o.w, o.y + p[1] * o.h]);
              if (!pts.length) continue;
              if (op < 0.999) {
                const sc = 2;
                const cv = document.createElement('canvas');
                cv.width = Math.max(2, Math.ceil(o.w * sc));
                cv.height = Math.max(2, Math.ceil(o.h * sc));
                const cc = cv.getContext('2d');
                cc.scale(sc, sc); cc.translate(-o.x, -o.y);
                cc.strokeStyle = o.color; cc.lineWidth = o.size;
                cc.lineCap = 'round'; cc.lineJoin = 'round';
                cc.beginPath();
                pts.forEach((p, i) => i ? cc.lineTo(p[0], p[1]) : cc.moveTo(p[0], p[1]));
                if (pts.length === 1) cc.lineTo(pts[0][0] + 0.1, pts[0][1] + 0.1);
                cc.stroke();
                const img = await doc.embedPng(PV.dataURLBytes(cv.toDataURL('image/png')));
                page.drawImage(img, { x: o.x, y: H - o.y - o.h, width: o.w, height: o.h, opacity: op });
                cv.width = cv.height = 0;
              } else {
                for (let i = 1; i < pts.length; i++) {
                  page.drawLine({
                    start: { x: pts[i - 1][0], y: H - pts[i - 1][1] },
                    end: { x: pts[i][0], y: H - pts[i][1] },
                    thickness: o.size, color: col, opacity: 1
                  });
                }
                const step = Math.max(1, Math.floor(pts.length / 200));
                for (let i = 0; i < pts.length; i += step) {
                  page.drawCircle({ x: pts[i][0], y: H - pts[i][1], size: o.size / 2, color: col, opacity: 1 });
                }
                const lp = pts[pts.length - 1];
                page.drawCircle({ x: lp[0], y: H - lp[1], size: o.size / 2, color: col, opacity: 1 });
              }
            } else if (o.type === 'image') {
              const img = await E.embedImage(doc, o.src);
              page.drawImage(img, { x: o.x, y: H - o.y - o.h, width: o.w, height: o.h, opacity: op });
            }
          } catch (objErr) { console.error(objErr); failed++; }
        }
      }
      const bytes = await doc.save();
      PV.sessionAdd(bytes.length, true);
      PV.downloadPdf(PV.baseName(S.name) + '-edited.pdf', bytes);
      PV.toast(
        touched
          ? `Flattened ${touched} annotated page${touched > 1 ? 's' : ''} — downloaded ${PV.fmtBytes(bytes.length)}.`
          : 'No annotations yet — downloaded a clean copy.',
        { type: 'success' }
      );
      if (dropped) PV.toast(`${dropped} character${dropped > 1 ? 's' : ''} outside the standard PDF font set were replaced with “?”.`, { type: 'warn', timeout: 7000 });
      if (failed) PV.toast(`${failed} object${failed > 1 ? 's' : ''} could not be flattened and were skipped.`, { type: 'error', timeout: 7000 });
    } catch (e) { PV.err(e, 'Export failed.'); }
    PV.setBusy(btn, false);
  }

  async function addBlankPage() {
    try {
      const doc = await E.libLoad(S.bytes);
      const { width, height } = doc.getPage(S.page - 1).getSize();
      doc.addPage([width, height]);
      const bytes = await doc.save();
      const annCopy = S.ann.slice();
      if (S.pdfjs) { try { S.pdfjs.destroy(); } catch (_) {} }
      S.bytes = bytes;
      S.pdfjs = await E.openPdf(bytes);
      S.pages = S.pdfjs.numPages;
      S.ann = annCopy;
      while (S.ann.length < S.pages) S.ann.push([]);
      S.page = S.pages; S.sel = null; S.baseInfo = null;
      render();
      PV.toast('Blank page appended at the end.', { type: 'success', timeout: 3500 });
    } catch (e) { PV.err(e, 'Could not add a page.'); }
  }

  /* ---------- bindings ---------- */
  function bindAll() {
    const v = S.view;
    bindOverlay();
    S._onClick = (e) => {
      const tb = e.target.closest('.tb-btn[data-tool]');
      if (tb) { setTool(tb.dataset.tool); return; }
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act;
      if (act === 'undo') undo();
      else if (act === 'redo') redo();
      else if (act === 'del') deleteSel();
      else if (act === 'dup') duplicateSel();
      else if (act === 'prev') gotoPage(S.page - 1);
      else if (act === 'next') gotoPage(S.page + 1);
      else if (act === 'zin') { S.fit = false; S.zoom = PV.clamp(S.zoom + 0.25, 0.3, 3.5); renderPage(); }
      else if (act === 'zout') { S.fit = false; S.zoom = PV.clamp(S.zoom - 0.25, 0.3, 3.5); renderPage(); }
      else if (act === 'zfit') { S.fit = true; renderPage(); }
      else if (act === 'image') pickImage();
      else if (act === 'sig') signatureModal();
      else if (act === 'addpage') addBlankPage();
      else if (act === 'clearpage') {
        if (!ann().length) { PV.toast('This page has no annotations.', { type: 'info', timeout: 2500 }); return; }
        S.ann[S.page - 1] = []; S.sel = null;
        pushHistory(); redraw(); renderPanel(); refreshThumbDots();
        PV.toast('Page annotations cleared.', { type: 'info', action: { label: 'Undo', fn: undo } });
      }
      else if (act === 'close') {
        const doClose = () => {
          if (S.pdfjs) { try { S.pdfjs.destroy(); } catch (_) {} }
          Object.assign(S, {
            name: null, bytes: null, pdfjs: null, pages: 0, ann: [],
            page: 1, sel: null, history: [], future: [], editing: null, baseInfo: null
          });
          render();
        };
        if (tool.hasWork()) {
          PV.modal({
            title: 'Close without downloading?',
            body: `<p style="font-size:.9rem;color:var(--muted)">Your annotations on <b style="color:var(--ink)">${S.name}</b> will be discarded. Download first if you want to keep them.</p>`,
            footer: `<button class="btn" data-r="0">Keep editing</button><button class="btn btn-danger" data-r="1">Discard &amp; close</button>`,
            onOpen(el, close) {
              el.addEventListener('click', ev => {
                const bb = ev.target.closest('[data-r]');
                if (bb) { close(); if (bb.dataset.r === '1') doClose(); }
              });
            }
          });
        } else doClose();
      }
      else if (act === 'export') exportPdf(b);
    };
    v.addEventListener('click', S._onClick);

    const stage = PV.$('#edStage');
    let lastW = stage.clientWidth;
    S._ro = new ResizeObserver(() => {
      const w = stage.clientWidth;
      if (Math.abs(w - lastW) < 2) return;
      lastW = w;
      if (S.fit && S.bytes && PV.current === 'edit') renderPage();
    });
    S._ro.observe(stage);
  }

  /* ---------- keyboard ---------- */
  document.addEventListener('keydown', (e) => {
    if (PV.current !== 'edit' || !S.bytes) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (PV.$('#modalRoot').children.length) return;
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return; }
    if (mod && k === 'd') { e.preventDefault(); duplicateSel(); return; }
    if (mod && k === 's') { e.preventDefault(); const b = PV.$('[data-act="export"]'); if (b && !b.disabled) exportPdf(b); return; }
    if (mod) return;
    if (k === 'v') setTool('select');
    else if (k === 't') setTool('text');
    else if (k === 'p') setTool('pen');
    else if (k === 'h') setTool('high');
    else if (k === 'r') setTool('rect');
    else if (k === 'o') setTool('ellipse');
    else if (k === 'w') setTool('white');
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteSel(); }
    else if (k === 'escape') { S.sel = null; redraw(); renderPanel(); }
    else if (k === '+' || k === '=') { S.fit = false; S.zoom = PV.clamp(S.zoom + 0.25, 0.3, 3.5); renderPage(); }
    else if (k === '-') { S.fit = false; S.zoom = PV.clamp(S.zoom - 0.25, 0.3, 3.5); renderPage(); }
    else if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) {
      e.preventDefault();
      if (S.sel) {
        const d = e.shiftKey ? 10 : 1;
        if (k === 'arrowleft') S.sel.x -= d;
        if (k === 'arrowright') S.sel.x += d;
        if (k === 'arrowup') S.sel.y -= d;
        if (k === 'arrowdown') S.sel.y += d;
        redraw();
        clearTimeout(S._nudgeT);
        S._nudgeT = setTimeout(pushHistory, 400);
      } else {
        gotoPage(S.page + (k === 'arrowright' || k === 'arrowdown' ? 1 : -1));
      }
    }
  });
})();
