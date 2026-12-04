import { icon, LOGO_SVG } from '../icons.js';
import { mountShell } from '../layout.js';
import { $ } from '../ui.js';

await mountShell({ publicPage: true, crumbs: '<span class="current">Help Center</span>' });

const FAQ = [
  ['How does a project work?', 'A project holds phases (like Pre Production and Production), and each phase holds task cards. Create one from Create → New project, then add phases and tasks from its timeline.'],
  ['What is a dossier?', 'Every task has a dossier: a freeform canvas for the actual work. The first time you open a task you pick a starting flow (Storm concepts, Mood board, Workflow timeline, Joint workflows or Deliverables). After that the task opens straight into its canvas.'],
  ['How do I work on the canvas?', 'Use + on the left toolbar for cards, notes, stickies, images, checklists, frames, headings, deliverable links and whole templates. Click into any card to type, drag it to move, and drag on empty canvas to select several. Drag the dot on the side of a card onto another card to connect them. Hold Space (or use the hand tool) to pan, scroll to move around, and pinch or ⌘+scroll to zoom. Everything saves automatically.'],
  ['How do approvals work?', 'Open a task’s details (clock icon in the dossier) and click Request approval. The project lead sees it under the Approvals tab on the timeline and can approve it or request changes.'],
  ['Who can see my project?', 'Projects are private to your team. Turn on the public preview in Share or Team & settings to list it in Project Discovery. Tasks and dossiers always stay private.'],
  ['What are Storm and “Run in your agent”?', 'Storm suggests angles to push an idea further, and you can drop the ideas onto your canvas as stickies. In this build Storm uses built-in prompts, and “Run in your agent” is a preview of an upcoming feature.'],
];
const KEYS = [
  ['⌘K', 'Search, navigate or create anything'], ['V / H / C / M', 'Canvas: select, pan, connect, comment'],
  ['P N S I L F T D', 'Canvas: add card, note, sticky, image, checklist, frame, heading, deliverable link'], ['⌘C / ⌘V', 'Canvas: copy and paste'],
  ['⌘Z / ⇧⌘Z', 'Undo / redo'], ['⌘D', 'Duplicate selection'], ['Delete', 'Remove selection'], ['1 / 0', 'Fit to screen / zoom to 100%'],
];

$('#content').innerHTML = `
  <div class="narrow">
    <h1 class="h1">Help Center</h1>
    <p class="muted mt-8">Everything you need to get going with Atelier.</p>
    <section class="help-section faq"><h2 class="h2">Getting started</h2>${FAQ.map(([q, a], i) => `<details ${i < 2 ? 'open' : ''}><summary>${q}</summary><p>${a}</p></details>`).join('')}</section>
    <section class="help-section" id="shortcuts"><h2 class="h2">Keyboard shortcuts</h2><div class="panel kbd-table">${KEYS.map(([k, v]) => `<span>${v}</span><span class="kbd">${k}</span>`).join('')}</div></section>
    <section class="help-section" id="brand"><h2 class="h2">Brand kit</h2>
      <div class="panel"><div class="brand-row">
        <span style="width:64px;height:60px;color:#111">${LOGO_SVG.replace('class="logo-mark"', 'class="logo-mark" width="64" height="60"')}</span>
        <div class="brand-swatch" style="background:#111113;color:#fff">Ink</div>
        <div class="brand-swatch" style="background:#f4317f;color:#fff">Pink</div>
        <div class="brand-swatch" style="background:#f7f7f8;border:1px solid var(--border)">Canvas</div>
        <div class="brand-swatch g-aurora" style="border:1px solid var(--border)">Aurora</div>
      </div><p class="small muted mt-16">Type: Inter. Download the logo: <a class="link-pink" href="/assets/logo-mark.svg" download>SVG</a> · <a class="link-pink" href="/assets/logo.png" download>PNG</a></p></div></section>
    <section class="help-section" id="webinars"><h2 class="h2">Webinars</h2><div class="empty">${icon('video')}<strong>No webinars scheduled</strong><span class="small">Live sessions from Spring mentors will appear here.</span></div></section>
    <section class="help-section" id="feedback"><h2 class="h2">Give feedback</h2><div class="panel"><p class="small">Found a bug or have an idea? Message the team in <a class="link-pink" href="/conversations.html">Conversations</a>, or tell us in the project repo’s issue tracker.</p></div></section>
  </div>`;
if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
