// Export a dossier's canvas pages as a PDF.
//
// Each canvas page is laid out on its own A4 or Letter sheet, scaled to fit, with a small header
// (project, task, page) and footer. The browser's own "Save as PDF" turns the sheets into the file,
// so text stays sharp and selectable at any zoom and links stay clickable.
import { initCanvas } from './canvas.js';

const PAPER = { a4: [297, 210], letter: [279.4, 215.9] }; // mm, landscape
const MM = 96 / 25.4; // CSS px per mm
const MARGIN = 12; // mm
const HEAD = 13; // mm
const FOOT = 9; // mm

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

// Draw a page that isn't open right now, off screen, just long enough to copy it.
async function snapshotOf(pageData, me) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:1600px;height:1000px;visibility:hidden;pointer-events:none';
  document.body.appendChild(host);
  const key = 'atelier.view.pdf-export';
  const c = initCanvas(host, { data: pageData, me, viewKey: key, save: async () => {} });
  await frame();
  const snap = c.snapshot();
  c.destroy();
  host.remove();
  try {
    localStorage.removeItem(key);
  } catch {}
  return snap;
}

function sheetHtml(snap, i, total, info, paper) {
  const [pw, ph] = PAPER[paper];
  const b = snap.bounds;
  const bw = b ? b.maxX - b.minX : 1;
  const bh = b ? b.maxY - b.minY : 1;
  const landscape = bw >= bh * 0.9;
  const W = landscape ? pw : ph;
  const H = landscape ? ph : pw;
  const boxW = (W - MARGIN * 2) * MM;
  const boxH = (H - MARGIN * 2 - HEAD - FOOT) * MM;
  const pad = 16;
  // Fit the board in the space; don't blow small boards up past 125%.
  const s = b ? Math.min((boxW - pad * 2) / bw, (boxH - pad * 2) / bh, 1.25) : 1;
  const tx = (boxW - bw * s) / 2 - (b ? b.minX : 0) * s;
  const ty = (boxH - bh * s) / 2 - (b ? b.minY : 0) * s;
  snap.world.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  return `<section class="pdf-sheet ${landscape ? 'land' : 'port'}" style="width:${W}mm;height:${H}mm;padding:${MARGIN}mm">
    <header class="pdf-head" style="height:${HEAD}mm">
      <span class="pdf-crumb"><span class="pdf-dot" style="background:${esc(info.color)}"></span>${esc(info.project)} <span class="pdf-sep">/</span> <strong>${esc(info.task)}</strong></span>
      <span class="pdf-page">${esc(info.pages[i])}</span>
    </header>
    <div class="pdf-board" style="width:${boxW}px;height:${boxH}px">
      <div class="canvas pdf-canvas${info.grid ? '' : ' no-grid'}" data-slot="${i}"></div>
      ${snap.empty ? '<p class="pdf-empty">This page is empty.</p>' : ''}
    </div>
    <footer class="pdf-foot" style="height:${FOOT}mm"><span>Made in Atelier · ${esc(info.date)}</span><span>${i + 1} / ${total}</span></footer>
  </section>`;
}

/**
 * @param {object} o
 * @param {Array<{id,name}>} o.pages   pages to export, in order
 * @param {number} o.currentId        the page open right now (copied from the live canvas)
 * @param {object} o.canvas           the live canvas
 * @param {(id) => Promise<object>} o.load  loads a page's saved data
 * @param {'light'|'dark'} o.theme
 * @param {'a4'|'letter'} o.paper
 */
export async function exportDossierPdf(o) {
  const snaps = [];
  for (const p of o.pages) {
    snaps.push(p.id === o.currentId ? o.canvas.snapshot() : await snapshotOf(await o.load(p.id), o.me));
  }
  const info = { ...o.info, pages: o.pages.map((p) => p.name), date: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) };

  document.getElementById('pdf-root')?.remove();
  const root = document.createElement('div');
  root.id = 'pdf-root';
  root.innerHTML = snaps.map((sn, i) => sheetHtml(sn, i, snaps.length, info, o.paper)).join('');
  root.querySelectorAll('[data-slot]').forEach((slot) => slot.appendChild(snaps[Number(slot.dataset.slot)].world));
  const style = document.createElement('style');
  style.id = 'pdf-page-size';
  const [pw, ph] = PAPER[o.paper];
  style.textContent = `@page { size: ${pw}mm ${ph}mm; margin: 0 }
    @page land { size: ${pw}mm ${ph}mm; margin: 0 }
    @page port { size: ${ph}mm ${pw}mm; margin: 0 }`;
  document.head.appendChild(style);
  document.body.appendChild(root);

  // Print in the chosen look, and name the file after the task.
  const html = document.documentElement;
  const before = { theme: html.getAttribute('data-theme'), scheme: html.style.colorScheme, title: document.title };
  html.setAttribute('data-theme', o.theme);
  html.style.colorScheme = o.theme;
  html.classList.add('printing-pdf');
  document.title = o.pages.length === 1 ? `${info.task} - ${info.pages[0]}` : info.task;

  // Wait for fonts and pictures so nothing prints half-loaded.
  await document.fonts?.ready;
  const urls = [...root.querySelectorAll('.img-box.has-img')].map((el) => (el.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/) || [])[1]).filter(Boolean);
  await Promise.all(
    urls.map(
      (u) =>
        new Promise((r) => {
          const im = new Image();
          im.onload = im.onerror = r;
          im.src = u;
          setTimeout(r, 4000);
        })
    )
  );
  await frame();

  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    root.remove();
    style.remove();
    html.classList.remove('printing-pdf');
    if (before.theme) html.setAttribute('data-theme', before.theme);
    html.style.colorScheme = before.scheme;
    document.title = before.title;
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  // Some browsers return from print() before the dialog closes; afterprint tidies up there.
  // As a backstop, tidy up when the person comes back to the page.
  setTimeout(() => {
    const back = () => {
      cleanup();
      window.removeEventListener('focus', back);
      document.removeEventListener('pointerdown', back);
    };
    window.addEventListener('focus', back);
    document.addEventListener('pointerdown', back);
  }, 1000);
}
