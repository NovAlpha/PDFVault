/* PaperVault tools: merge, split, organize, compress, img2pdf, pdf2img, watermark, numbers */
(function () {
  'use strict';
  const PV = window.PV, E = PV.engine;
  const { PDFDocument, rgb, degrees } = PDFLib;
  const SW = ['#111827', '#EF4444', '#F59E0B', '#22C55E', '#3B82F6', '#EC4899'];

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* One delegated click handler per view: replaces any previous one so
     handlers never stack across re-renders or tool switches. */
  const viewHandlers = new WeakMap();
  function bindView(view, handler) {
    const prev = viewHandlers.get(view);
    if (prev) view.removeEventListener('click', prev);
    viewHandlers.set(view, handler);
    view.addEventListener('click', handler);
    PV.cleanup.push(() => {
      if (viewHandlers.get(view) === handler) {
        view.removeEventListener('click', handler);
        viewHandlers.delete(view);
      }
    });
  }

  function shellHTML(id, body, rail) {
    const m = PV.toolMeta(id);
    return PV.toolHead(id) + `<div class="tool-grid" style="--acc:${m.acc}"><div class="workspace">${body}</div><div class="rail">${rail}</div></div>`;
  }
  function fileCard(item, extra) {
    return `<div class="fitem" style="cursor:default"><div class="fthumb"><canvas></canvas></div>
      <div class="finfo"><div class="fname">${esc(item.name)}</div><div class="fmeta"><span>${PV.fmtBytes(item.bytes.length)}</span><span class="badge">${item.pages} page${item.pages > 1 ? 's' : ''}</span>${extra || ''}</div></div>
      <button class="mini-btn danger" data-act="new" title="Remove file">${PV.icon('x', 15)}</button></div>`;
  }
  function bindFileCardThumb(root, item) {
    const c = PV.$('.fthumb canvas', root);
    if (c && item.pdfjs) E.thumbGrid(item.pdfjs, [{ canvas: c, page: 1 }], { width: 80 });
  }
  function resultPanel(o) {
    return `<div class="result-card"><div class="result-head"><div class="result-ic">${PV.icon('check', 21)}</div>
      <div><h3>${o.title}</h3><p>${o.sub}</p></div></div>
      <div class="result-stats">${o.stats}</div>
      <div class="result-btns">
        <button class="btn btn-primary" data-act="download">${PV.icon('download', 17)}${o.dl || 'Download'}</button>
        ${o.adjust ? `<button class="btn" data-act="adjust">${PV.icon('rotl', 15)}Adjust settings</button>` : ''}
        <button class="btn btn-ghost" data-act="new">${PV.icon('plus', 15)}New file</button>
      </div>${o.note ? `<div class="saved-note">${PV.icon('shield', 14)}${o.note}</div>` : ''}</div>`;
  }
  const stat = (label, val, cls) => `<div class="rstat"><span>${label}</span><b class="${cls || ''}">${val}</b></div>`;
  async function loadPdfItem(file) {
    const bytes = await PV.readFile(file);
    const pages = await E.pageCount(bytes);
    const pdfjs = await E.openPdf(bytes);
    PV.sessionAdd(bytes.length);
    return { id: PV.uid(), name: file.name, bytes, pages, pdfjs };
  }
  function selPages(o, S) {
    if (o.range && o.range.trim()) {
      const r = PV.parseRanges(o.range, S.item.pages);
      if (!r.error) return r.pages;
    }
    return Array.from({ length: S.item.pages }, (_, i) => i + 1);
  }

  /* ================= MERGE ================= */
  PV.reg.merge = {
    state: { items: [], phase: 'ready', result: null, outName: '' },
    async seed(name, bytes) {
      const pages = await E.pageCount(bytes); const pdfjs = await E.openPdf(bytes);
      this.state.items.push({ id: PV.uid(), name, bytes, pages, pdfjs, range: '' });
      PV.sessionAdd(bytes.length);
    },
    mount(view) {
      const S = this.state;
      const render = () => {
        const list = S.items.map((it, i) => `<div class="fitem" draggable="true" data-idx="${i}">
          <span class="fgrip" title="Drag to reorder">${PV.icon('grip', 16)}</span>
          <div class="fthumb"><canvas data-page="${i}"></canvas></div>
          <div class="finfo"><div class="fname">${esc(it.name)}</div><div class="fmeta"><span>${PV.fmtBytes(it.bytes.length)}</span><span class="badge">${it.pages} pages</span></div></div>
          <input class="inp frange" data-range="${i}" placeholder="all" value="${esc(it.range || '')}" title="Page range, e.g. 1-3,5">
          <div class="fbtns">
            <button class="mini-btn" data-move="${i}:-1" ${i === 0 ? 'disabled' : ''} title="Move up">${PV.icon('up', 14)}</button>
            <button class="mini-btn" data-move="${i}:1" ${i === S.items.length - 1 ? 'disabled' : ''} title="Move down">${PV.icon('down', 14)}</button>
            <button class="mini-btn danger" data-del="${i}" title="Remove">${PV.icon('trash', 14)}</button>
          </div></div>`).join('');
        const body = (S.phase === 'done' && S.result) ? resultPanel(S.result.panel) :
          (S.items.length === 0
            ? PV.dropzone('mzDrop', { title: 'Drop PDFs to merge', sub: 'two or more files — browse or drop, nothing is uploaded', multiple: true, acc: '#6366F1', icon: 'merge' })
            : `<div class="flist" id="mList">${list}</div>` + PV.dropzone('mzDrop', { title: 'Add more PDFs', sub: 'drop here or browse', multiple: true, mini: true, acc: '#6366F1', icon: 'plus' }));
        const total = S.items.reduce((a, b) => a + b.pages, 0);
        const rail = `<div class="panel"><div class="panel-title">${PV.icon('merge', 14)}Merge options</div>
            ${PV.field('Output filename', `<input class="inp" id="mName" value="${esc(S.outName || 'merged.pdf')}">`)}
            <div class="field-hint">Per-file range: leave “all”, or type e.g. <b>1-3,5</b>. Order below = order in the merged file.</div>
          </div>
          <div class="panel"><div class="panel-title">${PV.icon('layers', 14)}Order</div>
            <div class="actionbar">
              <button class="btn btn-sm" data-act="sort" ${S.items.length < 2 ? 'disabled' : ''}>${PV.icon('type', 14)}Sort by name</button>
              <button class="btn btn-sm" data-act="reverse" ${S.items.length < 2 ? 'disabled' : ''}>${PV.icon('rotl', 14)}Reverse order</button>
              <button class="btn btn-sm btn-danger" data-act="clear" ${!S.items.length ? 'disabled' : ''}>${PV.icon('trash', 14)}Remove all</button>
            </div></div>
          <div class="panel"><div class="actionbar">
            <button class="btn btn-primary btn-block btn-lg" data-act="run" ${S.items.length < 2 || S.phase === 'working' ? 'disabled' : ''}>${PV.icon('merge', 18)}Merge ${S.items.length > 1 ? S.items.length + ' PDFs' : 'PDFs'}</button>
            <div class="field-hint" style="text-align:center">${S.items.length} file${S.items.length === 1 ? '' : 's'} · up to ${total} pages${S.items.length < 2 ? ' · add at least 2' : ''}</div>
          </div></div>`;
        view.innerHTML = shellHTML('merge', body, rail);
        bind();
      };
      const addFiles = async (files) => {
        for (const f of files.filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')) {
          try { S.items.push(Object.assign(await loadPdfItem(f), { range: '' })); }
          catch (e) { PV.toast(`Couldn’t read <b>${esc(f.name)}</b> — it may be corrupted or password-protected.`, { type: 'error' }); }
        }
        S.phase = 'ready'; render();
      };
      const bind = () => {
        PV.bindDropzone(view, 'mzDrop', addFiles);
        const nameInp = PV.$('#mName', view);
        if (nameInp) nameInp.addEventListener('input', () => S.outName = nameInp.value);
        const list = PV.$('#mList', view);
        if (list) {
          PV.reorderable(list, '.fitem', (a, b) => { const [it] = S.items.splice(a, 1); S.items.splice(b, 0, it); render(); });
          S.items.forEach((it, i) => { const c = PV.$(`canvas[data-page="${i}"]`, list); if (c) E.thumbGrid(it.pdfjs, [{ canvas: c, page: 1 }], { width: 80 }); });
          list.addEventListener('input', e => { const r = e.target.closest('[data-range]'); if (r) S.items[+r.dataset.range].range = r.value; });
          list.addEventListener('click', e => {
            if (S.phase === 'working') return;
            const mv = e.target.closest('[data-move]'); const del = e.target.closest('[data-del]');
            if (mv) { const [i, d] = mv.dataset.move.split(':').map(Number); const j = i + d; const [it] = S.items.splice(i, 1); S.items.splice(j, 0, it); render(); }
            if (del) { const i = +del.dataset.del; const [it] = S.items.splice(i, 1); render(); PV.toast(`Removed <b>${esc(it.name)}</b>.`, { type: 'info', action: { label: 'Undo', fn: () => { S.items.splice(i, 0, it); render(); } } }); }
          });
        }
        bindView(view, async (e) => {
          const b = e.target.closest('[data-act]'); if (!b) return;
          const act = b.dataset.act;
          if (S.phase === 'working') return;
          if (act === 'sort') { S.items.sort((a, c) => a.name.localeCompare(c.name)); render(); }
          if (act === 'reverse') { S.items.reverse(); render(); }
          if (act === 'clear') { const old = S.items.slice(); S.items = []; render(); PV.toast('Cleared the merge list.', { type: 'info', action: { label: 'Undo', fn: () => { S.items = old; render(); } } }); }
          if (act === 'new') { S.items = []; S.result = null; S.phase = 'ready'; render(); }
          if (act === 'download' && S.result) { PV.downloadBlob(S.result.name, S.result.blob); }
          if (act === 'run') {
            if (S.items.length < 2) return;
            S.outName = PV.$('#mName', view).value.trim() || 'merged.pdf';
            if (!/\.pdf$/i.test(S.outName)) S.outName += '.pdf';
            for (let i = 0; i < S.items.length; i++) {
              const it = S.items[i];
              if (it.range && it.range.trim() && it.range.trim().toLowerCase() !== 'all') {
                const r = PV.parseRanges(it.range, it.pages);
                if (r.error) { PV.toast(`<b>${esc(it.name)}</b>: ${r.error}`, { type: 'error' }); const inp = PV.$(`[data-range="${i}"]`, view); if (inp) inp.classList.add('err'); return; }
                it._idx = r.pages.map(p => p - 1);
              } else it._idx = null;
            }
            S.phase = 'working';
            PV.$('.workspace', view).insertAdjacentHTML('afterbegin', PV.progressHTML('mProg'));
            PV.setBusy(b, true, 'Merging…');
            try {
              const out = await PDFDocument.create(); out.setProducer('PaperVault');
              let done = 0;
              for (const it of S.items) {
                const src = await E.libLoad(it.bytes);
                const idx = it._idx || src.getPageIndices();
                const copied = await out.copyPages(src, idx);
                copied.forEach(p => out.addPage(p));
                done++; PV.setProgress(view, 'mProg', done / S.items.length, `Adding ${esc(it.name)}…`);
                await PV.delay();
              }
              const bytes = await out.save();
              const blob = new Blob([bytes], { type: 'application/pdf' });
              PV.sessionAdd(bytes.length, true);
              S.result = { name: S.outName, blob, panel: { title: 'Merged & ready', sub: `${S.items.length} documents joined in your browser.`, stats: stat('Files', S.items.length) + stat('Pages', out.getPageCount()) + stat('Size', PV.fmtBytes(bytes.length)), note: 'Assembled locally — 0 bytes uploaded.' } };
              S.phase = 'done'; render();
              PV.toast('Merge complete.', { type: 'success' });
            } catch (err) { S.phase = 'ready'; render(); PV.err(err, 'Merge failed.'); }
          }
        });
      };
      render();
    }
  };

  /* ================= shared single-PDF loader ================= */
  function singlePdfTool(id, cfg) {
    const tool = {
      state: { item: null, phase: 'ready', result: null, opts: Object.assign({}, cfg.defaults) },
      async seed(name, bytes) {
        if (this.state.item && this.state.item.pdfjs) { try { this.state.item.pdfjs.destroy(); } catch (_) {} }
        if (cfg.onSeed) cfg.onSeed(this.state);
        const pages = await E.pageCount(bytes); const pdfjs = await E.openPdf(bytes);
        this.state.item = { name, bytes, pages, pdfjs };
        this.state.phase = 'ready'; this.state.result = null;
        PV.sessionAdd(bytes.length);
      },
      mount(view) { cfg.mount(view, this.state, tool); }
    };
    PV.reg[id] = tool;
    return tool;
  }

  /* ================= SPLIT ================= */
  singlePdfTool('split', {
    defaults: { mode: 'extract', range: '', chunk: 2, outName: '' },
    mount(view, S, tool) {
      const render = () => {
        let body;
        if (S.phase === 'done' && S.result) body = resultPanel(S.result.panel);
        else if (!S.item) body = PV.dropzone('sDrop', { title: 'Drop a PDF to split', sub: 'or browse — the file never leaves this tab', acc: '#EC4899', icon: 'split', alt: `<button class="btn btn-sm btn-ghost" data-act="sample">${PV.icon('sparkle', 14)}Use sample</button>` });
        else body = fileCard(S.item) + `<div class="panel"><div class="panel-title">${PV.icon('file', 14)}Page preview</div><div class="thumb-strip" id="sStrip"></div></div>`;
        const o = S.opts, has = !!S.item;
        const rail = `<div class="panel"><div class="panel-title">${PV.icon('split', 14)}Split mode</div>
          <div class="radio-cards" id="sModes">
            <label class="radio-card ${o.mode === 'extract' ? 'on' : ''}"><input type="radio" name="smode" value="extract" ${o.mode === 'extract' ? 'checked' : ''}><span><b>Extract a range</b><span>One new PDF with the pages you list, in the order you list them.</span></span></label>
            <label class="radio-card ${o.mode === 'every' ? 'on' : ''}"><input type="radio" name="smode" value="every" ${o.mode === 'every' ? 'checked' : ''}><span><b>Every page → ZIP</b><span>Burst the document into single-page PDFs, zipped locally.</span></span></label>
            <label class="radio-card ${o.mode === 'chunk' ? 'on' : ''}"><input type="radio" name="smode" value="chunk" ${o.mode === 'chunk' ? 'checked' : ''}><span><b>Fixed chunks → ZIP</b><span>Cut into parts of N pages each.</span></span></label>
          </div>
          <div id="sModeFields" style="margin-top:13px">
            ${o.mode === 'extract' ? PV.field('Pages to extract', `<input class="inp" id="sRange" placeholder="e.g. 1-3,5,8-10" value="${esc(o.range)}">`, { text: `1–${has ? S.item.pages : '…'} · open ends like “4-” work too`, id: 'sRangeHint' }) : ''}
            ${o.mode === 'chunk' ? PV.stepper('sChunk', 'Pages per chunk', o.chunk, 1, Math.max(1, has ? S.item.pages : 99)) : ''}
          </div>
          ${PV.field('Output name', `<input class="inp" id="sName" value="${esc(o.outName || (has ? PV.baseName(S.item.name) + '-split' : 'split'))}">`)}
          </div>
          <div class="panel"><div class="actionbar">
            <button class="btn btn-primary btn-block btn-lg" data-act="run" ${!has || S.phase === 'working' ? 'disabled' : ''}>${PV.icon('split', 18)}Split PDF</button>
            ${has ? `<button class="btn btn-ghost btn-sm btn-block" data-act="new">${PV.icon('x', 14)}Choose a different file</button>` : ''}
          </div></div>`;
        view.innerHTML = shellHTML('split', body, rail);
        bind();
      };
      const bind = () => {
        PV.bindDropzone(view, 'sDrop', async (files) => {
          try { await tool.seed(files[0].name, await PV.readFile(files[0])); render(); }
          catch (e) { PV.err(e, 'Could not open that PDF.'); }
        });
        if (S.item && S.phase !== 'done') {
          bindFileCardThumb(view, S.item);
          const strip = PV.$('#sStrip', view);
          const n = Math.min(6, S.item.pages);
          let html = '';
          for (let i = 1; i <= n; i++) html += `<div class="tcell"><div class="tcell-canvas"><canvas data-p="${i}"></canvas></div><span class="tcell-num">${i}</span></div>`;
          if (S.item.pages > n) html += `<span class="more-chip">+${S.item.pages - n} more</span>`;
          strip.innerHTML = html;
          E.thumbGrid(S.item.pdfjs, PV.$$('canvas[data-p]', strip).map(c => ({ canvas: c, page: +c.dataset.p })), { width: 110 });
        }
        PV.$('#sModes', view).addEventListener('change', e => {
          if (S.phase === 'working') return;
          S.opts.mode = e.target.value; render();
        });
        const chunk = PV.$('#sChunk', view); if (chunk) PV.bindStepper(view, 'sChunk', v => S.opts.chunk = v);
        const rng = PV.$('#sRange', view); if (rng) rng.addEventListener('input', () => S.opts.range = rng.value);
        const nm = PV.$('#sName', view); if (nm) nm.addEventListener('input', () => S.opts.outName = nm.value);
        bindView(view, async (e) => {
          const b = e.target.closest('[data-act]'); if (!b) return;
          const act = b.dataset.act;
          if (S.phase === 'working') return;
          if (act === 'sample') PV.seedSample('split');
          if (act === 'new') { if (S.item && S.item.pdfjs) { try { S.item.pdfjs.destroy(); } catch (_) {} } S.item = null; S.result = null; S.phase = 'ready'; render(); }
          if (act === 'adjust') { S.phase = 'ready'; render(); }
          if (act === 'download' && S.result) PV.downloadBlob(S.result.name, S.result.blob);
          if (act === 'run') {
            const o = S.opts;
            o.outName = PV.$('#sName', view).value.trim() || PV.baseName(S.item.name) + '-split';
            let groups;
            if (o.mode === 'extract') {
              const r = PV.parseRanges(o.range, S.item.pages);
              if (r.error) { PV.$('#sRange', view).classList.add('err'); const h = PV.$('#sRangeHint', view); h.textContent = r.error; h.classList.add('err'); return; }
              groups = [r.pages];
            } else if (o.mode === 'every') groups = Array.from({ length: S.item.pages }, (_, i) => [i + 1]);
            else { groups = []; for (let i = 1; i <= S.item.pages; i += o.chunk) groups.push(Array.from({ length: Math.min(o.chunk, S.item.pages - i + 1) }, (_, k) => i + k)); }
            S.phase = 'working';
            PV.$('.workspace', view).insertAdjacentHTML('afterbegin', PV.progressHTML('sProg'));
            PV.setBusy(b, true, 'Splitting…');
            try {
              const src = await E.libLoad(S.item.bytes);
              const make = async (pages) => { const d = await PDFDocument.create(); d.setProducer('PaperVault'); (await d.copyPages(src, pages.map(p => p - 1))).forEach(p => d.addPage(p)); return d.save(); };
              if (groups.length === 1) {
                PV.setProgress(view, 'sProg', .4, 'Extracting pages…');
                const bytes = await make(groups[0]);
                PV.sessionAdd(bytes.length, true);
                const name = o.outName + '.pdf';
                S.result = { name, blob: new Blob([bytes], { type: 'application/pdf' }), panel: { title: 'Extraction ready', sub: `${groups[0].length} pages lifted into a new PDF.`, stats: stat('Pages out', groups[0].length) + stat('Size', PV.fmtBytes(bytes.length)), adjust: true, note: 'Built locally — 0 bytes uploaded.' } };
              } else {
                const files = [];
                for (let i = 0; i < groups.length; i++) {
                  const bytes = await make(groups[i]);
                  files.push({ name: `${o.outName}-${String(i + 1).padStart(2, '0')}.pdf`, bytes });
                  PV.setProgress(view, 'sProg', (i + 1) / groups.length * .7, `Part ${i + 1} of ${groups.length}…`);
                  await PV.delay();
                }
                const blob = await E.zip(files, p => PV.setProgress(view, 'sProg', .7 + p * .3, 'Zipping…'));
                PV.sessionAdd(blob.size, true);
                S.result = { name: o.outName + '.zip', blob, panel: { title: `${groups.length} parts ready`, sub: 'Zipped in your browser with zero compression overhead.', stats: stat('Parts', groups.length) + stat('ZIP size', PV.fmtBytes(blob.size)), adjust: true, note: 'Built locally — 0 bytes uploaded.' } };
              }
              S.phase = 'done'; render(); PV.toast('Split complete.', { type: 'success' });
            } catch (err) { S.phase = 'ready'; render(); PV.err(err, 'Split failed.'); }
          }
        });
      };
      render();
    }
  });

  /* ================= ORGANIZE ================= */
  singlePdfTool('organize', {
    defaults: {},
    onSeed(S) { S.board = null; S.sel = new Set(); S.outName = ''; },
    mount(view, S, tool) {
      if (S.item && !S.board) S.board = Array.from({ length: S.item.pages }, (_, i) => ({ id: PV.uid(), src: i, rot: 0 }));
      if (!S.sel) S.sel = new Set();
      const render = () => {
        let body;
        if (S.phase === 'done' && S.result) body = resultPanel(S.result.panel);
        else if (!S.item) body = PV.dropzone('oDrop', { title: 'Drop a PDF to organize', sub: 'reorder, rotate and delete pages on a visual board', acc: '#8B5CF6', icon: 'organize', alt: `<button class="btn btn-sm btn-ghost" data-act="sample">${PV.icon('sparkle', 14)}Use sample</button>` });
        else {
          const cells = S.board.map((p, i) => `<div class="tcell ${S.sel.has(p.id) ? 'selected' : ''}" draggable="true" data-idx="${i}" data-id="${p.id}">
            <div class="tcell-canvas"><canvas data-cell="${i}"></canvas></div>
            <span class="tcell-num">${i + 1} <span style="opacity:.6">· src ${p.src + 1}</span></span>
            <button class="tcell-check" data-check="${p.id}" title="Select">${PV.icon('check', 12)}</button>
            <div class="tcell-tools">
              <button class="mini-btn" data-rot="${i}:-90" title="Rotate left">${PV.icon('rotl', 14)}</button>
              <button class="mini-btn" data-rot="${i}:90" title="Rotate right">${PV.icon('rotr', 14)}</button>
              <button class="mini-btn danger" data-remove="${i}" title="Delete page">${PV.icon('trash', 14)}</button>
            </div></div>`).join('');
          body = (S.sel.size ? `<div class="bulkbar"><span class="count">${S.sel.size} selected</span>
            <button class="btn btn-sm" data-act="bulkL">${PV.icon('rotl', 14)}Rotate left</button>
            <button class="btn btn-sm" data-act="bulkR">${PV.icon('rotr', 14)}Rotate right</button>
            <button class="btn btn-sm btn-danger" data-act="bulkDel">${PV.icon('trash', 14)}Delete</button>
            <button class="btn btn-sm btn-ghost" data-act="desel">Deselect</button></div>` : '')
            + fileCard(S.item, `<span>${S.board.length} pages on board</span>`)
            + `<div class="tgrid" id="oGrid">${cells}</div>`;
        }
        const has = !!S.item && S.board && S.board.length > 0;
        const rail = `<div class="panel"><div class="panel-title">${PV.icon('organize', 14)}Board actions</div>
          <div class="actionbar">
            <button class="btn btn-sm" data-act="allL" ${!has ? 'disabled' : ''}>${PV.icon('rotl', 14)}Rotate all left</button>
            <button class="btn btn-sm" data-act="allR" ${!has ? 'disabled' : ''}>${PV.icon('rotr', 14)}Rotate all right</button>
            <button class="btn btn-sm" data-act="selAll" ${!has ? 'disabled' : ''}>${PV.icon('check', 14)}Select all</button>
            <button class="btn btn-sm" data-act="reverse" ${!has ? 'disabled' : ''}>${PV.icon('layers', 14)}Reverse order</button>
            <button class="btn btn-sm btn-ghost" data-act="resetBoard" ${!S.item ? 'disabled' : ''}>${PV.icon('undo', 14)}Reset board</button>
          </div>
          <div class="field-hint" style="margin-top:10px">Drag thumbnails to reorder. “src” is the original page number.</div></div>
          <div class="panel"><div class="panel-title">${PV.icon('download', 14)}Export</div>
          ${PV.field('Output filename', `<input class="inp" id="oName" value="${esc(S.outName || PV.baseName(S.item ? S.item.name : 'document') + '-organized.pdf')}">`)}
          <div class="actionbar"><button class="btn btn-primary btn-block btn-lg" data-act="run" ${!has || S.phase === 'working' ? 'disabled' : ''}>${PV.icon('download', 18)}Export ${S.item ? S.board.length + ' pages' : 'PDF'}</button></div></div>`;
        view.innerHTML = shellHTML('organize', body, rail);
        bind();
      };
      const bind = () => {
        PV.bindDropzone(view, 'oDrop', async (files) => {
          try {
            await tool.seed(files[0].name, await PV.readFile(files[0]));
            S.board = Array.from({ length: S.item.pages }, (_, i) => ({ id: PV.uid(), src: i, rot: 0 }));
            S.sel = new Set(); render();
          } catch (e) { PV.err(e, 'Could not open that PDF.'); }
        });
        const nm = PV.$('#oName', view); if (nm) nm.addEventListener('input', () => S.outName = nm.value);
        const grid = PV.$('#oGrid', view);
        if (grid) {
          E.thumbGrid(S.item.pdfjs, PV.$$('canvas[data-cell]', grid).map(c => {
            const p = S.board[+c.dataset.cell];
            return { canvas: c, page: p.src + 1, rotation: p.rot };
          }), { width: 150 });
          PV.reorderable(grid, '.tcell', (a, b) => { if (S.phase === 'working') return; const [p] = S.board.splice(a, 1); S.board.splice(b, 0, p); render(); });
          grid.addEventListener('click', e => {
            if (S.phase === 'working') return;
            const rot = e.target.closest('[data-rot]'), rm = e.target.closest('[data-remove]'), ck = e.target.closest('[data-check]');
            if (rot) { const [i, d] = rot.dataset.rot.split(':').map(Number); S.board[i].rot = (S.board[i].rot + d + 360) % 360; render(); }
            if (rm) {
              const i = +rm.dataset.remove; const [p] = S.board.splice(i, 1); S.sel.delete(p.id); render();
              PV.toast('Page removed from board.', { type: 'info', action: { label: 'Undo', fn: () => { S.board.splice(i, 0, p); render(); } } });
            }
            if (ck) { const id = ck.dataset.check; S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); render(); }
          });
        }
        bindView(view, async (e) => {
          const b = e.target.closest('[data-act]'); if (!b) return;
          const act = b.dataset.act;
          if (S.phase === 'working') return;
          const rotateSel = (d) => { S.board.forEach(p => { if (S.sel.has(p.id)) p.rot = (p.rot + d + 360) % 360; }); render(); };
          if (act === 'sample') PV.seedSample('organize');
          if (act === 'allL') { S.board.forEach(p => p.rot = (p.rot - 90 + 360) % 360); render(); }
          if (act === 'allR') { S.board.forEach(p => p.rot = (p.rot + 90) % 360); render(); }
          if (act === 'selAll') { S.board.forEach(p => S.sel.add(p.id)); render(); }
          if (act === 'desel') { S.sel.clear(); render(); }
          if (act === 'bulkL') rotateSel(-90);
          if (act === 'bulkR') rotateSel(90);
          if (act === 'bulkDel') {
            const removed = []; S.board = S.board.filter((p, i) => { if (S.sel.has(p.id)) { removed.push({ p, i }); return false; } return true; });
            S.sel.clear(); render();
            PV.toast(`${removed.length} page${removed.length > 1 ? 's' : ''} removed.`, { type: 'info', action: { label: 'Undo', fn: () => { removed.forEach(r => S.board.splice(r.i, 0, r.p)); render(); } } });
          }
          if (act === 'reverse') { S.board.reverse(); render(); }
          if (act === 'resetBoard') { S.board = Array.from({ length: S.item.pages }, (_, i) => ({ id: PV.uid(), src: i, rot: 0 })); S.sel.clear(); render(); PV.toast('Board reset to the original document.', { type: 'info' }); }
          if (act === 'new') { if (S.item && S.item.pdfjs) { try { S.item.pdfjs.destroy(); } catch (_) {} } S.item = null; S.board = null; S.sel = new Set(); S.result = null; S.outName = ''; S.phase = 'ready'; render(); }
          if (act === 'download' && S.result) PV.downloadBlob(S.result.name, S.result.blob);
          if (act === 'run') {
            if (!S.item || !S.board.length) return;
            let name = PV.$('#oName', view).value.trim() || 'organized.pdf';
            if (!/\.pdf$/i.test(name)) name += '.pdf';
            S.outName = name;
            S.phase = 'working'; PV.setBusy(b, true, 'Exporting…');
            PV.$('.workspace', view).insertAdjacentHTML('afterbegin', PV.progressHTML('oProg'));
            try {
              const src = await E.libLoad(S.item.bytes);
              const out = await PDFDocument.create(); out.setProducer('PaperVault');
              const baseRots = [];
              for (let i = 0; i < S.item.pages; i++) baseRots.push((await S.item.pdfjs.getPage(i + 1)).rotate || 0);
              for (let i = 0; i < S.board.length; i++) {
                const p = S.board[i];
                const [cp] = await out.copyPages(src, [p.src]);
                cp.setRotation(degrees((baseRots[p.src] + p.rot) % 360));
                out.addPage(cp);
                PV.setProgress(view, 'oProg', (i + 1) / S.board.length, `Page ${i + 1} of ${S.board.length}…`);
                if (i % 4 === 0) await PV.delay();
              }
              const bytes = await out.save();
              PV.sessionAdd(bytes.length, true);
              S.result = { name, blob: new Blob([bytes], { type: 'application/pdf' }), panel: { title: 'Organized & ready', sub: 'Your new page order, rotations and deletions are baked in.', stats: stat('Pages', out.getPageCount()) + stat('Removed', S.item.pages - S.board.length) + stat('Size', PV.fmtBytes(bytes.length)), note: 'Original file untouched — 0 bytes uploaded.' } };
              S.phase = 'done'; render(); PV.toast('Export complete.', { type: 'success' });
            } catch (err) { S.phase = 'ready'; render(); PV.err(err, 'Export failed.'); }
          }
        });
      };
      render();
    }
  });

  /* ================= COMPRESS ================= */
  singlePdfTool('compress', {
    defaults: { mode: 'raster', quality: 0.72, dpi: 110, gray: false, streams: true, strip: true },
    mount(view, S, tool) {
      const o = S.opts;
      const render = () => {
        let body;
        if (S.phase === 'done' && S.result) body = resultPanel(S.result.panel);
        else if (!S.item) body = PV.dropzone('cDrop', { title: 'Drop a PDF to compress', sub: 'scanned documents shrink dramatically with rasterize mode', acc: '#34D399', icon: 'compress', alt: `<button class="btn btn-sm btn-ghost" data-act="sample">${PV.icon('sparkle', 14)}Use sample</button>` });
        else body = fileCard(S.item) + `<div class="panel"><div class="panel-title">${PV.icon('info', 14)}Which mode?</div>
          <p style="font-size:.83rem;color:var(--muted)"><b style="color:var(--ink)">Smart rebuild</b> keeps text selectable and vector-sharp; savings are modest. <b style="color:var(--ink)">Rasterize</b> re-photographs each page as JPEG at your chosen DPI — huge savings on scans, but text becomes an image.</p></div>`
          + (S.phase === 'working' ? `<div class="actionbar"><button class="btn btn-danger btn-sm" data-act="cancel" style="align-self:flex-start">${PV.icon('x', 14)}Cancel</button></div>` : '');
        const has = !!S.item;
        const rail = `<div class="panel"><div class="panel-title">${PV.icon('compress', 14)}Compression</div>
          <div class="seg" id="cMode"><button data-m="lossless" class="${o.mode === 'lossless' ? 'on' : ''}">Smart rebuild</button><button data-m="raster" class="${o.mode === 'raster' ? 'on' : ''}">Rasterize</button></div>
          <div style="margin-top:14px" id="cFields">
          ${o.mode === 'raster' ? `
            ${PV.range('cQ', 'JPEG quality', 30, 95, 1, Math.round(o.quality * 100), v => v + '%')}
            ${PV.select('cDpi', 'Resolution', [['72', '72 DPI — screen'], ['110', '110 DPI — balanced'], ['150', '150 DPI — sharp'], ['220', '220 DPI — print-ish']], String(o.dpi))}
            ${PV.toggle('cGray', 'Grayscale (extra savings)', o.gray)}
            <div class="field-hint">Text becomes part of the image. Best for scans &amp; image-heavy files.</div>`
          : `
            ${PV.toggle('cStreams', 'Use object streams', o.streams)}
            ${PV.toggle('cStrip', 'Strip metadata', o.strip)}
            <div class="field-hint">Lossless: text stays selectable. If the file is already optimized, savings may be small — try rasterize.</div>`}
          </div></div>
          <div class="panel"><div class="actionbar">
            <button class="btn btn-primary btn-block btn-lg" data-act="run" ${!has || S.phase === 'working' ? 'disabled' : ''}>${PV.icon('compress', 18)}Compress PDF</button>
            ${has ? `<button class="btn btn-ghost btn-sm btn-block" data-act="new">${PV.icon('x', 14)}Choose a different file</button>` : ''}
          </div></div>`;
        view.innerHTML = shellHTML('compress', body, rail);
        bind();
      };
      const bind = () => {
        PV.bindDropzone(view, 'cDrop', async (files) => {
          try { await tool.seed(files[0].name, await PV.readFile(files[0])); render(); }
          catch (e) { PV.err(e, 'Could not open that PDF.'); }
        });
        if (S.item && S.phase !== 'done') bindFileCardThumb(view, S.item);
        PV.$('#cMode', view).addEventListener('click', e => {
          if (S.phase === 'working') return;
          const b = e.target.closest('[data-m]'); if (!b) return;
          S.opts.mode = b.dataset.m; render();
        });
        if (S.opts.mode === 'raster') {
          PV.bindRange(view, 'cQ', v => S.opts.quality = v / 100);
          PV.$('#cDpi', view).addEventListener('change', e => S.opts.dpi = +e.target.value);
          PV.$('#cGray', view).addEventListener('change', e => S.opts.gray = e.target.checked);
        } else {
          PV.$('#cStreams', view).addEventListener('change', e => S.opts.streams = e.target.checked);
          PV.$('#cStrip', view).addEventListener('change', e => S.opts.strip = e.target.checked);
        }
        bindView(view, async (e) => {
          const b = e.target.closest('[data-act]'); if (!b) return;
          const act = b.dataset.act;
          if (S.phase === 'working' && act !== 'cancel') return;
          if (act === 'sample') PV.seedSample('compress');
          if (act === 'cancel') S.cancel = true;
          if (act === 'new') { if (S.item && S.item.pdfjs) { try { S.item.pdfjs.destroy(); } catch (_) {} } S.item = null; S.result = null; S.phase = 'ready'; render(); }
          if (act === 'adjust') { S.phase = 'ready'; render(); }
          if (act === 'download' && S.result) PV.downloadBlob(S.result.name, S.result.blob);
          if (act === 'run') {
            if (!S.item) return;
            S.phase = 'working'; S.cancel = false; render();
            const runBtn = PV.$('[data-act="run"]', view); PV.setBusy(runBtn, true, 'Compressing…');
            PV.$('.workspace', view).insertAdjacentHTML('afterbegin', PV.progressHTML('cProg'));
            const orig = S.item.bytes.length;
            try {
              let bytes;
              if (S.opts.mode === 'lossless') {
                PV.setProgress(view, 'cProg', .3, 'Rebuilding structure…');
                const doc = await E.libLoad(S.item.bytes);
                if (S.opts.strip) { doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setKeywords([]); doc.setCreator(''); doc.setProducer('PaperVault'); }
                await PV.delay();
                PV.setProgress(view, 'cProg', .7, 'Saving…');
                bytes = await doc.save({ useObjectStreams: S.opts.streams });
              } else {
                const out = await PDFDocument.create(); out.setProducer('PaperVault');
                const n = S.item.pages;
                for (let i = 1; i <= n; i++) {
                  if (S.cancel) { S.phase = 'ready'; render(); PV.toast('Compression cancelled.', { type: 'info' }); return; }
                  PV.setProgress(view, 'cProg', (i - 1) / n, `Rasterizing page ${i} of ${n}…`);
                  const page = await S.item.pdfjs.getPage(i);
                  const base = page.getViewport({ scale: 1 });
                  const c = document.createElement('canvas');
                  await E.renderPage(S.item.pdfjs, i, c, S.opts.dpi / 72);
                  if (S.opts.gray) E.grayscale(c);
                  const jpg = PV.dataURLBytes(c.toDataURL('image/jpeg', S.opts.quality));
                  const img = await out.embedJpg(jpg);
                  const p = out.addPage([base.width, base.height]);
                  p.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
                  c.width = c.height = 0;
                  await PV.delay();
                }
                PV.setProgress(view, 'cProg', .96, 'Saving…');
                bytes = await out.save();
              }
              const size = bytes.length, pct = Math.round((1 - size / orig) * 100);
              const name = PV.baseName(S.item.name) + '-compressed.pdf';
              PV.sessionAdd(size, true);
              const bigger = pct < 0;
              S.result = {
                name, blob: new Blob([bytes], { type: 'application/pdf' }),
                panel: {
                  title: bigger ? 'Rebuilt — but larger' : 'Compressed & ready',
                  sub: bigger ? 'This file was already well optimized. Try rasterize mode or lower quality.' : `Saved ${pct}% without anything leaving your device.`,
                  stats: stat('Before', PV.fmtBytes(orig)) + stat('After', PV.fmtBytes(size)) + stat(bigger ? 'Change' : 'Saved', (bigger ? '+' : '−') + Math.abs(pct) + '%', bigger ? 'bad' : 'good'),
                  adjust: true, note: 'Compressed locally — 0 bytes uploaded.'
                }
              };
              S.phase = 'done'; render();
              PV.toast(bigger ? 'Result is larger — adjust settings and retry.' : `Done — ${pct}% smaller.`, { type: bigger ? 'warn' : 'success' });
            } catch (err) { S.phase = 'ready'; render(); PV.err(err, 'Compression failed.'); }
          }
        });
      };
      render();
    }
  });

  /* ================= IMAGES → PDF ================= */
  PV.reg.img2pdf = {
    state: { items: [], opts: { size: 'fit', orient: 'auto', margin: 24, bg: '#FFFFFF' }, phase: 'ready', result: null, outName: '' },
    mount(view) {
      const S = this.state;
      const render = () => {
        let body;
        if (S.phase === 'done' && S.result) body = resultPanel(S.result.panel);
        else if (!S.items.length) body = PV.dropzone('iDrop', { title: 'Drop images to build a PDF', sub: 'JPG · PNG · WebP — one page per image, in your order', multiple: true, accept: 'image/png,image/jpeg,image/webp,image/bmp,image/gif', acc: '#FB7185', icon: 'image' });
        else body = `<div class="tgrid" id="iGrid">` + S.items.map((it, i) => `<div class="tcell" draggable="true" data-idx="${i}">
            <div class="tcell-canvas" style="aspect-ratio:auto"><img src="${it.dataURL}" alt="${esc(it.name)}" loading="lazy"></div>
            <span class="tcell-num">${i + 1}</span>
            <div class="tcell-tools">
              <button class="mini-btn" data-irot="${i}" title="Rotate 90°">${PV.icon('rotr', 14)}</button>
              <button class="mini-btn" data-imove="${i}:-1" ${i === 0 ? 'disabled' : ''} title="Earlier">${PV.icon('chevL', 14)}</button>
              <button class="mini-btn" data-imove="${i}:1" ${i === S.items.length - 1 ? 'disabled' : ''} title="Later">${PV.icon('chevR', 14)}</button>
              <button class="mini-btn danger" data-idel="${i}" title="Remove">${PV.icon('trash', 14)}</button>
            </div></div>`).join('') + `</div>`
          + PV.dropzone('iDrop', { title: 'Add more images', sub: 'drop or browse', mini: true, multiple: true, accept: 'image/png,image/jpeg,image/webp,image/bmp,image/gif', acc: '#FB7185', icon: 'plus' });
        const o = S.opts, has = S.items.length > 0;
        const rail = `<div class="panel"><div class="panel-title">${PV.icon('img2pdf', 14)}Page setup</div>
          ${PV.select('iSize', 'Page size', [['fit', 'Fit to each image'], ['a4', 'A4'], ['letter', 'US Letter'], ['legal', 'US Legal']], o.size)}
          ${PV.select('iOrient', 'Orientation', [['auto', 'Auto (match image)'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], o.orient)}
          ${PV.range('iMargin', 'Margin', 0, 72, 2, o.margin, v => v + ' pt')}
          ${PV.colorField('iBg', 'Page background', o.bg)}
          ${PV.field('Output filename', `<input class="inp" id="iName" value="${esc(S.outName || 'images.pdf')}">`)}
          <div class="field-hint">“Fit” makes each page exactly image-sized (+ margin). Fixed sizes center the image.</div></div>
          <div class="panel"><div class="actionbar">
            <button class="btn btn-primary btn-block btn-lg" data-act="run" ${!has || S.phase === 'working' ? 'disabled' : ''}>${PV.icon('img2pdf', 18)}Create PDF${has ? ' · ' + S.items.length + ' page' + (S.items.length > 1 ? 's' : '') : ''}</button>
            ${has ? `<button class="btn btn-ghost btn-sm btn-block" data-act="new">${PV.icon('trash', 14)}Clear all images</button>` : ''}
          </div></div>`;
        view.innerHTML = shellHTML('img2pdf', body, rail);
        bind();
      };
      const addFiles = async (files) => {
        for (const f of files) {
          if (!/^image\//.test(f.type)) continue;
          try {
            let d = await PV.readAsDataURL(f);
            if (!/^data:image\/(png|jpeg)/i.test(d)) d = (await E.imageToPng(d, 2400)).dataURL;
            const img = await E.loadImage(d);
            S.items.push({ id: PV.uid(), name: f.name, dataURL: d, w: img.naturalWidth, h: img.naturalHeight });
            PV.sessionAdd(f.size);
          } catch (e) { PV.toast(`Couldn’t read <b>${esc(f.name)}</b>.`, { type: 'error' }); }
        }
        S.phase = 'ready'; render();
      };
      const bind = () => {
        PV.bindDropzone(view, 'iDrop', addFiles);
        PV.bindSwatches(view);
        const nm = PV.$('#iName', view); if (nm) nm.addEventListener('input', () => S.outName = nm.value);
        const grid = PV.$('#iGrid', view);
        if (grid) {
          PV.reorderable(grid, '.tcell', (a, b) => { if (S.phase === 'working') return; const [it] = S.items.splice(a, 1); S.items.splice(b, 0, it); render(); });
          grid.addEventListener('click', async (e) => {
            if (S.phase === 'working') return;
            const rot = e.target.closest('[data-irot]'), mv = e.target.closest('[data-imove]'), del = e.target.closest('[data-idel]');
            if (rot) { const i = +rot.dataset.irot; const r = await E.rotateDataURL(S.items[i].dataURL); Object.assign(S.items[i], r); render(); }
            if (mv) { const [i, d] = mv.dataset.imove.split(':').map(Number); const [it] = S.items.splice(i, 1); S.items.splice(i + d, 0, it); render(); }
            if (del) { const i = +del.dataset.idel; const [it] = S.items.splice(i, 1); render(); PV.toast('Image removed.', { type: 'info', action: { label: 'Undo', fn: () => { S.items.splice(i, 0, it); render(); } } }); }
          });
        }
        ['iSize', 'iOrient'].forEach(id => { const el = PV.$('#' + id, view); if (el) el.addEventListener('change', () => S.opts[id === 'iSize' ? 'size' : 'orient'] = el.value); });
        PV.bindRange(view, 'iMargin', v => S.opts.margin = v);
        PV.$('#iBg', view).addEventListener('input', e => S.opts.bg = e.target.value);
        bindView(view, async (e) => {
          const b = e.target.closest('[data-act]'); if (!b) return;
          const act = b.dataset.act;
          if (S.phase === 'working') return;
          if (act === 'new') { S.items = []; S.result = null; S.phase = 'ready'; render(); }
          if (act === 'download' && S.result) PV.downloadBlob(S.result.name, S.result.blob);
          if (act === 'run') {
            if (!S.items.length) return;
            S.outName = PV.$('#iName', view).value.trim() || 'images.pdf';
            if (!/\.pdf$/i.test(S.outName)) S.outName += '.pdf';
            S.phase = 'working'; PV.setBusy(b, true, 'Building…');
            PV.$('.workspace', view).insertAdjacentHTML('afterbegin', PV.progressHTML('iProg'));
            try {
              const out = await PDFDocument.create(); out.setProducer('PaperVault');
              const SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008] };
              const o = S.opts, m = o.margin, bgc = PV.hexRgb(o.bg);
              for (let i = 0; i < S.items.length; i++) {
                const it = S.items[i];
                const iw = it.w * 0.75, ih = it.h * 0.75;
                let W, H;
                if (o.size === 'fit') { W = iw + m * 2; H = ih + m * 2; }
                else {
                  [W, H] = SIZES[o.size];
                  const land = o.orient === 'landscape' || (o.orient === 'auto' && iw > ih);
                  if (land) [W, H] = [H, W];
                }
                const p = out.addPage([W, H]);
                p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(bgc.r, bgc.g, bgc.b) });
                const k = o.size === 'fit' ? 1 : Math.min((W - m * 2) / iw, (H - m * 2) / ih);
                const dw = iw * k, dh = ih * k;
                const img = await E.embedImage(out, it.dataURL);
                p.drawImage(img, { x: (W - dw) / 2, y: (H - dh) / 2, width: dw, height: dh });
                PV.setProgress(view, 'iProg', (i + 1) / S.items.length, `Placing image ${i + 1} of ${S.items.length}…`);
                await PV.delay();
              }
              const bytes = await out.save();
              PV.sessionAdd(bytes.length, true);
              S.result = { name: S.outName, blob: new Blob([bytes], { type: 'application/pdf' }), panel: { title: 'PDF created', sub: 'Your images are now a single document.', stats: stat('Pages', S.items.length) + stat('Size', PV.fmtBytes(bytes.length)), note: 'Built locally — 0 bytes uploaded.' } };
              S.phase = 'done'; render(); PV.toast('PDF created.', { type: 'success' });
            } catch (err) { S.phase = 'ready'; render(); PV.err(err, 'Could not build the PDF.'); }
          }
        });
      };
      render();
    }
  };

  /* ================= PDF → IMAGES ================= */
  singlePdfTool('pdf2img', {
    defaults: { format: 'png', quality: 0.9, dpi: 150, range: '' },
    onSeed(S) { if (S.result) S.result.images.forEach(im => URL.revokeObjectURL(im.url)); },
    mount(view, S, tool) {
      const o = S.opts;
      const render = () => {
        let body;
        if (S.phase === 'done' && S.result) {
          body = resultPanel(S.result.panel) + `<div class="tgrid tgrid-img" id="pOut">` + S.result.images.map((im, i) =>
            `<div class="tcell" style="cursor:default"><img src="${im.url}" loading="lazy" alt="Page ${im.page}"><span class="tcell-num">p.${im.page}</span>
             <div class="tcell-tools"><button class="mini-btn" data-imgdl="${i}" title="Download this image">${PV.icon('download', 15)}</button></div></div>`).join('') + `</div>`;
        }
        else if (!S.item) body = PV.dropzone('pDrop', { title: 'Drop a PDF to export as images', sub: 'crisp PNG or JPEG, up to 300 DPI', acc: '#2DD4BF', icon: 'pdf2img', alt: `<button class="btn btn-sm btn-ghost" data-act="sample">${PV.icon('sparkle', 14)}Use sample</button>` });
        else body = fileCard(S.item);
        const has = !!S.item;
        const rail = `<div class="panel"><div class="panel-title">${PV.icon('pdf2img', 14)}Export settings</div>
          <div class="seg" id="pFmt"><button data-f="png" class="${o.format === 'png' ? 'on' : ''}">PNG</button><button data-f="jpeg" class="${o.format === 'jpeg' ? 'on' : ''}">JPEG</button></div>
          <div style="margin-top:13px">
          ${PV.range('pQ', 'JPEG quality', 40, 100, 1, Math.round(o.quality * 100), v => v + '%')}
          ${PV.select('pDpi', 'Resolution', [['72', '72 DPI — fast'], ['150', '150 DPI — sharp'], ['300', '300 DPI — print']], String(o.dpi))}
          ${PV.field('Pages', `<input class="inp" id="pRange" placeholder="all pages" value="${esc(o.range)}">`, { text: `e.g. 1-3,5 · leave empty for all ${has ? S.item.pages : ''}`, id: 'pRangeHint' })}
          </div>
          <div class="field-hint">PNG is lossless; JPEG is smaller. Quality applies to JPEG only.</div></div>
          <div class="panel"><div class="actionbar">
            <button class="btn btn-primary btn-block btn-lg" data-act="run" ${!has || S.phase === 'working' ? 'disabled' : ''}>${PV.icon('pdf2img', 18)}Render images</button>
            ${S.phase === 'working' ? `<button class="btn btn-danger btn-sm btn-block" data-act="cancel">${PV.icon('x', 14)}Cancel</button>` : ''}
            ${has && S.phase !== 'working' ? `<button class="btn btn-ghost btn-sm btn-block" data-act="new">${PV.icon('x', 14)}Choose a different file</button>` : ''}
          </div></div>`;
        view.innerHTML = shellHTML('pdf2img', body, rail);
        const q = PV.$('#pQ', view); if (q && o.format !== 'jpeg') q.disabled = true;
        bind();
      };
      const bind = () => {
        PV.bindDropzone(view, 'pDrop', async (files) => {
          try { await tool.seed(files[0].name, await PV.readFile(files[0])); render(); }
          catch (e) { PV.err(e, 'Could not open that PDF.'); }
        });
        if (S.item && S.phase !== 'done') bindFileCardThumb(view, S.item);
        PV.$('#pFmt', view).addEventListener('click', e => {
          if (S.phase === 'working') return;
          const b = e.target.closest('[data-f]'); if (!b) return;
          S.opts.format = b.dataset.f; render();
        });
        PV.bindRange(view, 'pQ', v => S.opts.quality = v / 100);
        PV.$('#pDpi', view).addEventListener('change', e => S.opts.dpi = +e.target.value);
        const pr = PV.$('#pRange', view); if (pr) pr.addEventListener('input', () => S.opts.range = pr.value);
        bindView(view, async (e) => {
          const b = e.target.closest('[data-act],[data-imgdl]'); if (!b) return;
          if (b.dataset.imgdl !== undefined) { const im = S.result.images[+b.dataset.imgdl]; PV.downloadBlob(im.name, im.blob); return; }
          const act = b.dataset.act;
          if (S.phase === 'working' && act !== 'cancel') return;
          if (act === 'sample') PV.seedSample('pdf2img');
          if (act === 'cancel') S.cancel = true;
          if (act === 'new') {
            if (S.result) S.result.images.forEach(im => URL.revokeObjectURL(im.url));
            if (S.item && S.item.pdfjs) { try { S.item.pdfjs.destroy(); } catch (_) {} }
            S.item = null; S.result = null; S.phase = 'ready'; render();
          }
          if (act === 'download' && S.result) {
            if (S.result.images.length === 1) { PV.downloadBlob(S.result.images[0].name, S.result.images[0].blob); return; }
            PV.setBusy(b, true, 'Zipping…');
            try {
              const files = [];
              for (const im of S.result.images) files.push({ name: im.name, bytes: new Uint8Array(await im.blob.arrayBuffer()) });
              const blob = await E.zip(files);
              PV.downloadBlob(PV.baseName(S.item.name) + '-images.zip', blob);
            } catch (err) { PV.err(err, 'ZIP failed — use the per-image buttons.'); }
            PV.setBusy(b, false);
          }
          if (act === 'run') {
            if (!S.item) return;
            const o = S.opts;
            let pages;
            if (o.range.trim()) {
              const r = PV.parseRanges(o.range, S.item.pages);
              if (r.error) { PV.$('#pRange', view).classList.add('err'); const h = PV.$('#pRangeHint', view); h.textContent = r.error; h.classList.add('err'); return; }
              pages = r.pages;
            } else pages = Array.from({ length: S.item.pages }, (_, i) => i + 1);
            S.phase = 'working'; S.cancel = false; render();
            PV.$('.workspace', view).insertAdjacentHTML('afterbegin', PV.progressHTML('pProg'));
            const images = [];
            try {
              const ext = o.format === 'png' ? 'png' : 'jpg';
              for (let i = 0; i < pages.length; i++) {
                if (S.cancel) { images.forEach(im => URL.revokeObjectURL(im.url)); S.phase = 'ready'; render(); PV.toast('Render cancelled.', { type: 'info' }); return; }
                PV.setProgress(view, 'pProg', i / pages.length, `Rendering page ${pages[i]}…`);
                const c = document.createElement('canvas');
                await E.renderPage(S.item.pdfjs, pages[i], c, o.dpi / 72);
                const blob = await PV.canvasBlob(c, 'image/' + o.format, o.quality);
                const name = `${PV.baseName(S.item.name)}-p${String(pages[i]).padStart(2, '0')}.${ext}`;
                images.push({ page: pages[i], name, blob, url: URL.createObjectURL(blob) });
                c.width = c.height = 0;
                await PV.delay();
              }
              PV.setProgress(view, 'pProg', 1, 'Done');
              const total = images.reduce((a, b) => a + b.blob.size, 0);
              PV.sessionAdd(total, true);
              S.result = { images, panel: { title: `${images.length} image${images.length > 1 ? 's' : ''} ready`, sub: 'Download individually below, or grab everything as a ZIP.', stats: stat('Images', images.length) + stat('Resolution', o.dpi + ' DPI') + stat('Total', PV.fmtBytes(total)), dl: images.length > 1 ? 'Download all (ZIP)' : 'Download image', note: 'Rendered locally — 0 bytes uploaded.' } };
              S.phase = 'done'; render(); PV.toast('Images rendered.', { type: 'success' });
            } catch (err) { images.forEach(im => URL.revokeObjectURL(im.url)); S.phase = 'ready'; render(); PV.err(err, 'Render failed.'); }
          }
        });
      };
      render();
    }
  });

  /* ============ WATERMARK & NUMBERS (shared live-preview engine) ============ */
  function previewTool(id, cfg) {
    singlePdfTool(id, {
      defaults: cfg.defaults,
      mount(view, S, tool) {
        const o = S.opts;
        let baseInfo = null;
        const render = () => {
          const has = !!S.item;
          const body = !has
            ? PV.dropzone(id + 'Drop', { title: cfg.dropTitle, sub: 'live preview updates as you type — file stays local', acc: cfg.acc, icon: cfg.icon, alt: `<button class="btn btn-sm btn-ghost" data-act="sample">${PV.icon('sparkle', 14)}Use sample</button>` })
            : fileCard(S.item) + `<div class="preview-stage"><div class="preview-scroll"><div class="preview-wrap" id="${id}Wrap"><canvas id="${id}Base"></canvas><canvas class="ov" id="${id}Ov"></canvas></div></div><span class="preview-label">live preview · page 1</span></div>`
              + (S.result ? resultPanel(S.result.panel) : '');
          const rail = `<div class="panel"><div class="panel-title">${PV.icon(cfg.icon, 14)}${cfg.panelTitle}</div>${cfg.fields(o, S)}</div>
            <div class="panel"><div class="actionbar">
              <button class="btn btn-primary btn-block btn-lg" data-act="run" ${!has || S.phase === 'working' ? 'disabled' : ''}>${PV.icon(cfg.icon, 18)}${cfg.action}</button>
              ${has ? `<button class="btn btn-ghost btn-sm btn-block" data-act="new">${PV.icon('x', 14)}Choose a different file</button>` : ''}
            </div></div>`;
          view.innerHTML = shellHTML(id, body, rail);
          bind();
          if (has) setupPreview();
        };
        const drawOverlay = () => {
          const ov = PV.$('#' + id + 'Ov', view); if (!ov || !baseInfo) return;
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          ov.width = baseInfo.cw * dpr; ov.height = baseInfo.ch * dpr;
          ov.style.width = baseInfo.cw + 'px'; ov.style.height = baseInfo.ch + 'px';
          const ctx = ov.getContext('2d');
          const k = baseInfo.cw / baseInfo.pw;
          ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
          ctx.clearRect(0, 0, baseInfo.pw, baseInfo.ph);
          cfg.draw(ctx, o, S, baseInfo.pw, baseInfo.ph);
        };
        const setupPreview = async () => {
          const base = PV.$('#' + id + 'Base', view), wrap = PV.$('#' + id + 'Wrap', view);
          if (!base) return;
          try {
            const page = await S.item.pdfjs.getPage(1);
            const vp1 = page.getViewport({ scale: 1 });
            const scroller = wrap.parentElement;
            const stageW = Math.min(560, (scroller.clientWidth || 520) - 4);
            const r = await E.renderPage(S.item.pdfjs, 1, base, stageW / vp1.width);
            baseInfo = { cw: r.w, ch: r.h, pw: vp1.width, ph: vp1.height };
            drawOverlay();
          } catch (e) { /* preview is optional */ }
        };
        const bind = () => {
          PV.bindDropzone(view, id + 'Drop', async (files) => {
            try { await tool.seed(files[0].name, await PV.readFile(files[0])); S.result = null; render(); }
            catch (e) { PV.err(e, 'Could not open that PDF.'); }
          });
          if (S.item) bindFileCardThumb(view, S.item);
          PV.bindSwatches(view);
          cfg.bind(view, o, S, drawOverlay);
          bindView(view, async (e) => {
            const b = e.target.closest('[data-act]'); if (!b) return;
            const act = b.dataset.act;
            if (S.phase === 'working') return;
            if (act === 'sample') PV.seedSample(id);
            if (act === 'new') { if (S.item && S.item.pdfjs) { try { S.item.pdfjs.destroy(); } catch (_) {} } S.item = null; S.result = null; render(); }
            if (act === 'adjust') { S.result = null; render(); }
            if (act === 'download' && S.result) PV.downloadBlob(S.result.name, S.result.blob);
            if (act === 'run') {
              if (!S.item) return;
              const err = cfg.validate && cfg.validate(o, S);
              if (err) { PV.toast(err, { type: 'warn' }); return; }
              S.phase = 'working'; PV.setBusy(b, true, 'Applying…');
              try {
                const doc = await E.libLoad(S.item.bytes);
                await cfg.apply(doc, o, S);
                doc.setProducer('PaperVault');
                const bytes = await doc.save();
                PV.sessionAdd(bytes.length, true);
                const name = PV.baseName(S.item.name) + cfg.suffix;
                S.result = { name, blob: new Blob([bytes], { type: 'application/pdf' }), panel: { title: cfg.doneTitle, sub: cfg.doneSub, stats: stat('Pages touched', cfg.count(o, S)) + stat('Size', PV.fmtBytes(bytes.length)), adjust: true, note: 'Applied locally — 0 bytes uploaded.' } };
                S.phase = 'ready'; render(); PV.toast(cfg.doneTitle, { type: 'success' });
              } catch (err2) { S.phase = 'ready'; render(); PV.err(err2, 'Could not apply.'); }
            }
          });
        };
        render();
      }
    });
  }

  /* ---- watermark ---- */
  function previewLayoutWM(o, W, H, measure) {
    const tw = measure(o.text || ' ', o.size), asc = o.size * 0.72;
    const rad = o.rot * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const centers = [];
    if (o.tile) { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) centers.push([(c + .5) * W / 3, H - (r + .5) * H / 3]); }
    else centers.push([W / 2, o.pos === 'center' ? H / 2 : o.pos === 'top' ? H - 60 - o.size / 2 : 60 + o.size / 2]);
    return centers.map(([cx, cy]) => ({ x: cx - (tw / 2) * cos + (asc / 2) * sin, y: cy - (tw / 2) * sin - (asc / 2) * cos, cx, cy }));
  }
  previewTool('watermark', {
    acc: '#3B82F6', icon: 'watermark', dropTitle: 'Drop a PDF to watermark', panelTitle: 'Watermark', action: 'Apply watermark',
    suffix: '-watermarked.pdf', doneTitle: 'Watermark applied', doneSub: 'Stamped on every selected page, exactly as previewed.',
    defaults: { text: 'CONFIDENTIAL', size: 52, opacity: 0.22, rot: 45, color: '#EF4444', pos: 'center', tile: false, font: 'helv', bold: true, range: '' },
    fields: (o) => `
      ${PV.field('Text', `<input class="inp" id="wText" value="${esc(o.text)}" maxlength="60">`)}
      ${PV.range('wSize', 'Font size', 12, 160, 1, o.size, v => v + ' pt')}
      ${PV.range('wOp', 'Opacity', 5, 100, 1, Math.round(o.opacity * 100), v => v + '%')}
      ${PV.range('wRot', 'Rotation', -90, 90, 1, o.rot, v => v + '°')}
      ${PV.colorField('wColor', 'Colour', o.color, SW)}
      ${PV.select('wPos', 'Position', [['center', 'Center'], ['top', 'Top'], ['bottom', 'Bottom']], o.pos)}
      ${PV.select('wFont', 'Font', [['helv', 'Helvetica'], ['times', 'Times'], ['courier', 'Courier']], o.font)}
      ${PV.toggle('wBold', 'Bold', o.bold)}
      ${PV.toggle('wTile', 'Tile 3 × 3 across page', o.tile)}
      ${PV.field('Pages', `<input class="inp" id="wRange" placeholder="all pages" value="${esc(o.range)}">`, { text: 'e.g. 1-3,5 · empty = all', id: 'wRangeHint' })}`,
    bind: (view, o, S, draw) => {
      const on = (id, ev, fn) => { const el = PV.$('#' + id, view); if (el) el.addEventListener(ev, e => { fn(e.target); draw(); }); };
      on('wText', 'input', t => o.text = t.value);
      PV.bindRange(view, 'wSize', v => { o.size = v; draw(); });
      PV.bindRange(view, 'wOp', v => { o.opacity = v / 100; draw(); });
      PV.bindRange(view, 'wRot', v => { o.rot = v; draw(); });
      on('wColor', 'input', t => o.color = t.value);
      on('wPos', 'change', t => o.pos = t.value);
      on('wFont', 'change', t => o.font = t.value);
      on('wBold', 'change', t => o.bold = t.checked);
      on('wTile', 'change', t => o.tile = t.checked);
      on('wRange', 'input', t => o.range = t.value);
    },
    draw: (ctx, o, S, W, H) => {
      if (!o.text) return;
      const measure = (t, s) => { ctx.font = E.cssFont(o.font, s, o.bold, false); return ctx.measureText(t).width; };
      const layout = previewLayoutWM(o, W, H, measure);
      const c = PV.hexRgb(o.color);
      ctx.fillStyle = `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${o.opacity})`;
      ctx.font = E.cssFont(o.font, o.size, o.bold, false);
      layout.forEach(sp => {
        ctx.save();
        ctx.translate(sp.cx, H - sp.cy);
        ctx.rotate(-o.rot * Math.PI / 180);
        ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(o.text, 0, o.size * 0.36);
        ctx.restore();
      });
    },
    validate: (o, S) => {
      if (!o.text.trim()) return 'Type some watermark text first.';
      if (o.range.trim()) { const r = PV.parseRanges(o.range, S.item.pages); if (r.error) return r.error; }
      return null;
    },
    count: (o, S) => selPages(o, S).length,
    apply: async (doc, o, S) => {
      const font = await E.embedFont(doc, o.font, o.bold, false);
      const c = PV.hexRgb(o.color);
      const measure = (t, s) => font.widthOfTextAtSize(t, s);
      for (const n of selPages(o, S)) {
        const p = doc.getPage(n - 1);
        const { width: W, height: H } = p.getSize();
        previewLayoutWM(o, W, H, measure).forEach(sp => {
          p.drawText(o.text, { x: sp.x, y: sp.y, size: o.size, font, color: rgb(c.r, c.g, c.b), opacity: o.opacity, rotate: degrees(o.rot) });
        });
      }
    }
  });

  /* ---- page numbers ---- */
  function numLabel(o, i, total) {
    const n = o.start + i;
    return { n: String(n), page: 'Page ' + n, frac: n + ' / ' + total, pageof: 'Page ' + n + ' of ' + total }[o.format];
  }
  function numSpot(o, W, H, tw) {
    const m = o.margin;
    const x = o.pos[1] === 'l' ? m : o.pos[1] === 'c' ? (W - tw) / 2 : W - m - tw;
    const y = o.pos[0] === 't' ? H - m - o.size * 0.8 : m;
    return { x, y };
  }
  previewTool('numbers', {
    acc: '#22D3EE', icon: 'numbers', dropTitle: 'Drop a PDF to number', panelTitle: 'Page numbers', action: 'Insert numbers',
    suffix: '-numbered.pdf', doneTitle: 'Numbers inserted', doneSub: 'Every selected page labelled, exactly as previewed.',
    defaults: { format: 'n', pos: 'bc', start: 1, size: 11, margin: 32, color: '#111827', font: 'helv', range: '' },
    fields: (o) => `
      ${PV.select('nFmt', 'Format', [['n', '1'], ['page', 'Page 1'], ['frac', '1 / N'], ['pageof', 'Page 1 of N']], o.format)}
      ${PV.select('nPos', 'Position', [['tl', 'Top left'], ['tc', 'Top center'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['bc', 'Bottom center'], ['br', 'Bottom right']], o.pos)}
      ${PV.stepper('nStart', 'Start counting at', o.start, 0, 9999)}
      ${PV.range('nSize', 'Font size', 6, 36, 1, o.size, v => v + ' pt')}
      ${PV.range('nMargin', 'Margin', 8, 96, 1, o.margin, v => v + ' pt')}
      ${PV.colorField('nColor', 'Colour', o.color, SW)}
      ${PV.select('nFont', 'Font', [['helv', 'Helvetica'], ['times', 'Times'], ['courier', 'Courier']], o.font)}
      ${PV.field('Pages', `<input class="inp" id="nRange" placeholder="all pages" value="${esc(o.range)}">`, { text: 'empty = all pages', id: 'nRangeHint' })}`,
    bind: (view, o, S, draw) => {
      const on = (id, ev, fn) => { const el = PV.$('#' + id, view); if (el) el.addEventListener(ev, e => { fn(e.target); draw(); }); };
      on('nFmt', 'change', t => o.format = t.value);
      on('nPos', 'change', t => o.pos = t.value);
      PV.bindStepper(view, 'nStart', v => { o.start = v; draw(); });
      PV.bindRange(view, 'nSize', v => { o.size = v; draw(); });
      PV.bindRange(view, 'nMargin', v => { o.margin = v; draw(); });
      on('nColor', 'input', t => o.color = t.value);
      on('nFont', 'change', t => o.font = t.value);
      on('nRange', 'input', t => o.range = t.value);
    },
    draw: (ctx, o, S, W, H) => {
      const total = o.start + selPages(o, S).length - 1;
      const label = numLabel(o, 0, total);
      ctx.font = E.cssFont(o.font, o.size, false, false);
      const tw = ctx.measureText(label).width;
      const sp = numSpot(o, W, H, tw);
      const c = PV.hexRgb(o.color);
      ctx.fillStyle = `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(label, sp.x, H - sp.y);
    },
    validate: (o, S) => { if (o.range.trim()) { const r = PV.parseRanges(o.range, S.item.pages); if (r.error) return r.error; } return null; },
    count: (o, S) => selPages(o, S).length,
    apply: async (doc, o, S) => {
      const font = await E.embedFont(doc, o.font, false, false);
      const c = PV.hexRgb(o.color);
      const pages = selPages(o, S);
      const total = o.start + pages.length - 1;
      pages.forEach((n, i) => {
        const p = doc.getPage(n - 1);
        const { width: W, height: H } = p.getSize();
        const label = numLabel(o, i, total);
        const tw = font.widthOfTextAtSize(label, o.size);
        const sp = numSpot(o, W, H, tw);
        p.drawText(label, { x: sp.x, y: sp.y, size: o.size, font, color: rgb(c.r, c.g, c.b) });
      });
    }
  });
})();
