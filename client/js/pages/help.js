import { icon, LOGO_SVG } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, isDev } from '../ui.js';

await mountShell({ publicPage: true, crumbs: '<span class="current">Help Center</span>' });

const FAQ = [
  ['How does a project work?', 'A project holds phases (like Pre Production and Production), and each phase holds task cards. Create one from Create → New project, then add phases and tasks from its timeline.'],
  ['What is a dossier?', 'Every task has a dossier: a freeform canvas for the actual work. The first time you open a task you pick a starting flow (Storm concepts, Mood board, Workflow timeline, Joint workflows or Deliverables). After that the task opens straight into its canvas.'],
  ['How do I work on the canvas?', 'Use + on the left toolbar for cards, notes, stickies, images, checklists, frames, headings, deliverable links and whole templates. Click into any card to type, drag it to move, and drag on empty canvas to select several. Drag the dot on the side of a card onto another card to connect them. Hold Space (or use the hand tool) to pan, scroll to move around, and pinch or ⌘+scroll to zoom. Everything saves automatically.'],
  ['How do approvals work?', 'Open a task’s details (clock icon in the dossier) and click Request approval. The project lead sees it under the Approvals tab on the timeline and can approve it or request changes.'],
  ['Who can see my project?', 'Projects are private to your team. Turn on the public preview in Share or Team & settings to list it in Project Discovery. Tasks and dossiers always stay private.'],
  ['What does Storm do?', 'Storm turns “what I want to make + the tools I’ll use” into a workflow. It breaks the job into the parts you need to create and writes step-by-step instructions for each. In a dossier, select reference images or notes first and Storm builds around them, then lays the workflow onto the canvas as linked cards with step checklists. “Run in your agent” is a preview of an upcoming feature.'],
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
    ${isDev ? `<section class="help-section" id="storm-ai"><h2 class="h2">Server setup: connect Storm and Spring to a free AI</h2>
      <div class="panel help-steps">
        <p class="small">Storm works with free AI services. Without one it gives a general outline. With one, it writes steps for your exact tools and, with Gemini, looks at your reference images.</p>
        <ol class="small">
          <li>Get a free key from <a class="link-pink" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a> (recommended, reads images) or <a class="link-pink" href="https://console.groq.com/keys" target="_blank" rel="noopener">Groq</a> (very fast, text only). Neither needs a card.</li>
          <li>In the Atelier project folder, copy <code>.env.example</code> to a new file called <code>.env</code>.</li>
          <li>Paste the key after <code>GEMINI_API_KEY=</code> (or <code>GROQ_API_KEY=</code>) and save.</li>
          <li>Restart the server (Ctrl + C, then <code>npm start</code>). Storm shows which AI it’s using under the Build button.</li>
        </ol>
        <p class="tiny muted">Keys stay on your server and are never sent to the browser. Without a key Storm tries Pollinations, a free service that needs no key but can be slow or busy. (Only shown when Atelier runs on your own computer.)</p>
      </div></section>` : ''}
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
