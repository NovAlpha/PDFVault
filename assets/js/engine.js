/* PaperVault engine: PDF.js + pdf-lib helpers, thumbnails, sample document */
(function () {
  'use strict';
  const PV = window.PV;
  const E = {};
  PV.engine = E;

  E.init = () => {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  };
  /* Always pass a copy: PDF.js transfers the buffer to its worker. */
  E.openPdf = (bytes) => pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  E.libLoad = (bytes) => PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
  E.pageCount = async (bytes) => (await E.libLoad(bytes)).getPageCount();

  E.renderPage = async (doc, pageNum, canvas, scale, opts) => {
    opts = opts || {};
    const page = await doc.getPage(pageNum);
    let vp = page.getViewport({ scale, rotation: opts.rotation });
    const MAX = 4096;
    if (vp.width > MAX || vp.height > MAX) {
      scale = scale * Math.min(MAX / vp.width, MAX / vp.height);
      vp = page.getViewport({ scale, rotation: opts.rotation });
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.ceil(vp.width * dpr);
    canvas.height = Math.ceil(vp.height * dpr);
    canvas.style.width = vp.width + 'px';
    canvas.style.height = vp.height + 'px';
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: vp, transform: [dpr, 0, 0, dpr, 0, 0] }).promise;
    return { w: vp.width, h: vp.height, page };
  };

  /* Lazy thumbnail renderer: only renders cells scrolled into view. */
  E.thumbGrid = (doc, entries, opts) => {
    opts = opts || {};
    const queue = entries.filter(e => e.canvas.isConnected);
    let active = 0, i = 0, dead = false;
    const pump = () => {
      while (!dead && active < 2 && i < queue.length) {
        const e = queue[i++];
        if (!e.canvas.isConnected) continue;
        active++;
        (async () => {
          try {
            const page = await doc.getPage(e.page);
            const base = page.getViewport({ scale: 1 });
            const targetW = opts.width || 150;
            const scale = targetW / base.width;
            const rot = ((e.rotation || 0) + (page.rotate || 0)) % 360;
            const vp = page.getViewport({ scale, rotation: rot });
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            e.canvas.width = Math.ceil(vp.width * dpr); e.canvas.height = Math.ceil(vp.height * dpr);
            e.canvas.style.width = vp.width + 'px'; e.canvas.style.height = vp.height + 'px';
            await page.render({ canvasContext: e.canvas.getContext('2d'), viewport: vp, transform: [dpr, 0, 0, dpr, 0, 0] }).promise;
            e.onDone && e.onDone();
          } catch (_) {}
          active--; pump();
        })();
      }
    };
    const io = new IntersectionObserver((es) => {
      es.forEach(en => {
        if (en.isIntersecting) {
          const idx = queue.findIndex(q => q.canvas === en.target || q.canvas.parentElement === en.target);
          if (idx > -1) { const [item] = queue.splice(idx, 1); queue.unshift(item); }
          io.unobserve(en.target); pump();
        }
      });
    }, { rootMargin: '300px' });
    entries.forEach(e => { if (e.canvas.isConnected) io.observe(e.canvas.parentElement || e.canvas); });
    pump();
    PV.cleanup.push(() => { dead = true; io.disconnect(); });
  };

  /* ---------- image helpers ---------- */
  E.loadImage = (src) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Could not decode image.'));
    img.src = src;
  });
  E.imageToPng = async (dataURL, maxDim) => {
    const img = await E.loadImage(dataURL);
    let w = img.naturalWidth, h = img.naturalHeight;
    if (maxDim && Math.max(w, h) > maxDim) { const k = maxDim / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return { dataURL: c.toDataURL('image/png'), w, h };
  };
  E.rotateDataURL = async (dataURL) => {
    const img = await E.loadImage(dataURL);
    const c = document.createElement('canvas');
    c.width = img.naturalHeight; c.height = img.naturalWidth;
    const ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2); ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    return { dataURL: c.toDataURL('image/png'), w: c.width, h: c.height };
  };
  E.embedImage = async (libDoc, dataURL) => {
    const bytes = PV.dataURLBytes(dataURL);
    return /^data:image\/jpe?g/i.test(dataURL) ? libDoc.embedJpg(bytes) : libDoc.embedPng(bytes);
  };
  E.grayscale = (canvas) => {
    const ctx = canvas.getContext('2d');
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const g = (a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114) | 0;
      a[i] = a[i + 1] = a[i + 2] = g;
    }
    ctx.putImageData(d, 0, 0);
  };

  /* ---------- fonts ---------- */
  E.FONT_MAP = {
    helv: { normal: 'Helvetica', bold: 'HelveticaBold', italic: 'HelveticaOblique', boldItalic: 'HelveticaBoldOblique', css: 'Helvetica, Arial, sans-serif' },
    times: { normal: 'TimesRoman', bold: 'TimesBold', italic: 'TimesItalic', boldItalic: 'TimesBoldItalic', css: '"Times New Roman", Times, serif' },
    courier: { normal: 'Courier', bold: 'CourierBold', italic: 'CourierOblique', boldItalic: 'CourierBoldOblique', css: '"Courier New", Courier, monospace' }
  };
  E.fontKey = (fam, bold, italic) => E.FONT_MAP[fam][bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'normal'];
  E.cssFont = (fam, size, bold, italic) => `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}${size}px ${E.FONT_MAP[fam].css}`;
  E.embedFont = (libDoc, fam, bold, italic) => libDoc.embedFont(PDFLib.StandardFonts[E.fontKey(fam, bold, italic)]);

  /* ---------- ZIP ---------- */
  E.zip = async (files, onProgress) => {
    if (!window.JSZip) throw new Error('ZIP library unavailable — download files individually.');
    const zip = new JSZip();
    files.forEach(f => zip.file(f.name, f.bytes));
    return zip.generateAsync({ type: 'blob', compression: 'STORE' }, m => onProgress && onProgress(m.percent / 100));
  };

  /* ---------- sample document (generated locally) ---------- */
  let sampleCache = null;
  E.sample = async () => {
    if (sampleCache) return sampleCache;
    const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
    const doc = await PDFDocument.create();
    doc.setTitle('Meridian Atelier — Brand Refresh Proposal');
    doc.setAuthor('Meridian Atelier'); doc.setProducer('PaperVault');
    const times = await doc.embedFont(StandardFonts.TimesRoman);
    const timesB = await doc.embedFont(StandardFonts.TimesBold);
    const timesI = await doc.embedFont(StandardFonts.TimesItalic);
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const helvB = await doc.embedFont(StandardFonts.HelveticaBold);
    const W = 595.28, H = 841.89;
    const ink = rgb(0.13, 0.11, 0.25), indigo = rgb(0.39, 0.4, 0.95), amber = rgb(0.96, 0.62, 0.04), gray = rgb(0.45, 0.44, 0.55), light = rgb(0.93, 0.92, 0.97);
    const footer = (p, n) => {
      p.drawLine({ start: { x: 56, y: 56 }, end: { x: W - 56, y: 56 }, thickness: 0.7, color: light });
      p.drawText('MERIDIAN ATELIER  ·  SAMPLE DOCUMENT', { x: 56, y: 42, size: 7, font: helv, color: gray });
      p.drawText(String(n) + ' / 3', { x: W - 76, y: 42, size: 7, font: helv, color: gray });
    };
    /* page 1 — cover */
    const p1 = doc.addPage([W, H]);
    p1.drawRectangle({ x: 0, y: H - 14, width: W, height: 14, color: indigo });
    p1.drawRectangle({ x: 0, y: H - 18, width: W * 0.4, height: 4, color: amber });
    p1.drawText('MERIDIAN ATELIER', { x: 56, y: H - 92, size: 11, font: helvB, color: indigo, characterSpacing: 2 });
    p1.drawText('Brand Refresh', { x: 54, y: H - 172, size: 46, font: timesB, color: ink });
    p1.drawText('Proposal', { x: 56, y: H - 224, size: 46, font: timesI, color: indigo });
    p1.drawText('Prepared December 2026  ·  Confidential draft for review', { x: 56, y: H - 262, size: 10.5, font: helv, color: gray });
    p1.drawLine({ start: { x: 56, y: H - 292 }, end: { x: 300, y: H - 292 }, thickness: 1.2, color: amber });
    const bullets = [
      ['01', 'Identity system', 'A revised wordmark, a two-type voice and a colour palette drawn from ink and warm paper.'],
      ['02', 'Digital presence', 'A rebuilt marketing site with a component library, motion language and editorial templates.'],
      ['03', 'Launch assets', 'Stationery, social kit and a 24-page brand book delivered as press-ready PDFs.'],
    ];
    let y = H - 350;
    bullets.forEach(b => {
      p1.drawRectangle({ x: 56, y: y - 26, width: 40, height: 40, rx: 0, color: light });
      p1.drawText(b[0], { x: 66, y: y - 11, size: 14, font: timesB, color: indigo });
      p1.drawText(b[1], { x: 112, y: y + 2, size: 13, font: helvB, color: ink });
      const words = b[2].split(' '); let line = '', ly = y - 14;
      words.forEach(w => {
        if (helv.widthOfTextAtSize(line + w + ' ', 9.5) > 400) { p1.drawText(line, { x: 112, y: ly, size: 9.5, font: helv, color: gray }); line = w + ' '; ly -= 13; }
        else line += w + ' ';
      });
      p1.drawText(line, { x: 112, y: ly, size: 9.5, font: helv, color: gray });
      y -= 92;
    });
    p1.drawRectangle({ x: 56, y: 96, width: W - 112, height: 54, color: rgb(0.97, 0.96, 0.99) });
    p1.drawText('“A brand should feel like paper you want to keep.”', { x: 72, y: 118, size: 12, font: timesI, color: ink });
    footer(p1, 1);
    /* page 2 — scope & timeline */
    const p2 = doc.addPage([W, H]);
    p2.drawText('Scope & Timeline', { x: 56, y: H - 96, size: 26, font: timesB, color: ink });
    p2.drawText('Four phases across ten working weeks.', { x: 56, y: H - 120, size: 10.5, font: helv, color: gray });
    const rows = [
      ['Phase', 'Deliverable', 'Weeks'],
      ['Discovery', 'Audit, interviews, positioning brief', '1–2'],
      ['Identity', 'Wordmark, palette, type system', '3–5'],
      ['Digital', 'Site design + component library', '6–8'],
      ['Launch', 'Brand book, assets, handover', '9–10'],
    ];
    let ry = H - 168;
    rows.forEach((r, i) => {
      if (i === 0) p2.drawRectangle({ x: 56, y: ry - 8, width: W - 112, height: 26, color: indigo });
      const f = i === 0 ? helvB : helv, col = i === 0 ? rgb(1, 1, 1) : ink;
      p2.drawText(r[0], { x: 66, y: ry, size: 9.5, font: i === 0 ? helvB : helvB, color: col });
      p2.drawText(r[1], { x: 190, y: ry, size: 9.5, font: f, color: i === 0 ? col : gray });
      p2.drawText(r[2], { x: W - 110, y: ry, size: 9.5, font: f, color: i === 0 ? col : gray });
      if (i > 0) p2.drawLine({ start: { x: 56, y: ry - 10 }, end: { x: W - 56, y: ry - 10 }, thickness: 0.6, color: light });
      ry -= 34;
    });
    p2.drawText('Working rhythm', { x: 56, y: ry - 30, size: 13, font: helvB, color: ink });
    ['Weekly review call every Tuesday, 30 minutes.', 'Two revision rounds included per phase.', 'All source files delivered at handover — nothing locked.'].forEach((t, i) => {
      p2.drawCircle({ x: 62, y: ry - 58 - i * 22 + 3, size: 2.4, color: amber });
      p2.drawText(t, { x: 74, y: ry - 58 - i * 22, size: 9.5, font: helv, color: gray });
    });
    footer(p2, 2);
    /* page 3 — terms & signature */
    const p3 = doc.addPage([W, H]);
    p3.drawText('Investment & Terms', { x: 56, y: H - 96, size: 26, font: timesB, color: ink });
    const terms = [['Identity system', '€ 6,400'], ['Digital design', '€ 9,800'], ['Launch assets & brand book', '€ 3,200'], ['Total (excl. VAT)', '€ 19,400']];
    let ty = H - 150;
    terms.forEach((t, i) => {
      const last = i === terms.length - 1;
      if (last) p3.drawRectangle({ x: 56, y: ty - 9, width: W - 112, height: 28, color: light });
      p3.drawText(t[0], { x: 66, y: ty, size: 10.5, font: last ? helvB : helv, color: ink });
      p3.drawText(t[1], { x: W - 150, y: ty, size: 10.5, font: last ? helvB : helv, color: last ? indigo : ink });
      ty -= 34;
    });
    p3.drawText('40% on signature · 40% at digital approval · 20% on handover.', { x: 56, y: ty - 16, size: 9.5, font: helv, color: gray });
    p3.drawText('This proposal is valid for 30 days. Sign below to begin discovery.', { x: 56, y: ty - 34, size: 9.5, font: helv, color: gray });
    const sy = 190;
    p3.drawLine({ start: { x: 56, y: sy }, end: { x: 280, y: sy }, thickness: 1, color: ink });
    p3.drawLine({ start: { x: 330, y: sy }, end: { x: 480, y: sy }, thickness: 1, color: ink });
    p3.drawText('Client signature', { x: 56, y: sy - 16, size: 8.5, font: helv, color: gray });
    p3.drawText('Date', { x: 330, y: sy - 16, size: 8.5, font: helv, color: gray });
    p3.drawText('Try the Edit & Sign tool on this page →', { x: 56, y: sy + 34, size: 9, font: timesI, color: indigo });
    footer(p3, 3);
    const bytes = await doc.save();
    sampleCache = { name: 'Meridian-Proposal.pdf', bytes, pages: 3 };
    return sampleCache;
  };
})();
