# Atelier

Atelier is a project collaboration tool for creative teams. You plan a project as **phases** of **task cards** on a timeline. Each task opens into a **dossier**, a freeform canvas where the work happens. Around that are a gallery, project discovery with open roles, team chat, a learning academy (**Spring**) and an idea generator (**Storm**).

- **Front end:** plain HTML, CSS and JavaScript (ES modules, no framework, no build step). Every page has its own `.html`, `.css` and `.js` file.
- **Back end:** Node.js and Express, with the SQLite database built into Node.js (`node:sqlite`), so there is nothing native to compile.
- **Auth:** email and password. Sessions are stored in an httpOnly cookie.

---

## Run it locally

You need **Node.js 22.13 or newer** (Node 24 LTS or later recommended) ([nodejs.org](https://nodejs.org)).

```bash
git clone https://github.com/Atelierbuild/atelier-tests.git
cd atelier-tests
npm install
npm start
```

Then open **http://localhost:3000**.

The first time it starts, the app creates `data/atelier.db` and fills it with demo content. To sign in, use:

| Email | Password |
| --- | --- |
| `demo@atelier.app` | `atelier123` |

Other demo users (`helena@atelier.app`, `mario@atelier.app`, `sandra@atelier.app` and more) use the same password. Sign in as two different users in two browsers to try collaboration.

Useful commands:

| Command | What it does |
| --- | --- |
| `npm start` | Start the server on port 3000 (set `PORT` to change it) |
| `npm run dev` | Start and restart automatically when server files change |
| `npm run seed` | **Wipe the database** and reload the demo data |
| `npm test` | Run the API smoke tests |

---

## Design system

The interface aims for an editorial, film-studio feel: warm paper backgrounds, deep ink, and one vermilion accent kept for the main action.

- **Type:** *Instrument Serif* for display headings, *Geist* for the interface, *Geist Mono* for small labels, dates and counts. The fonts are self-hosted in `client/assets/fonts` (SIL Open Font License), so nothing loads from outside.
- **Color:** `--ink #1a1814`, `--bg #f6f5f1`, `--accent #f0532d`, plus muted supporting hues (clay, sage, ochre, slate, plum, lagoon). Status colors are blue (in progress), amber (in review) and green (done).
- **Cover art:** grainy, filmic gradients (`.g-*` classes) that stand in until a project has a real cover image.
- **Motion:** spring-eased buttons and toasts, staggered entrances, page cross-fades (View Transitions), and node drop-ins on the canvas. All of it switches off when the system "reduce motion" setting is on.
- **Haptics:** light vibration on taps, completions, drops and errors on phones that support it (`client/js/haptics.js`). It can be turned off in Settings → Preferences.
- **Keyboard:** ⌘K search, `C` create, `[` toggle the sidebar. The canvas has its own shortcuts (see Help).

All design tokens live at the top of `client/css/base.css`.

---

## How the app is organised

```
client/                 → everything the browser loads (served as static files)
  *.html                → one file per page
  css/base.css          → design tokens and shared components (buttons, cards, modals…)
  css/layout.css        → app shell: sidebar, topbar, command palette
  css/pages/*.css       → styles for each page
  js/api.js             → fetch wrapper for the API
  js/ui.js              → shared helpers (toasts, modals, menus, task card, dates)
  js/layout.js          → renders the sidebar and topbar, notifications, ⌘K palette
  js/canvas.js          → the dossier canvas engine
  js/pages/*.js         → logic for each page
  assets/               → logo (SVG and PNG)
server/
  index.js              → Express app, uploads, static hosting
  db.js                 → SQLite schema
  seed.js               → demo data
  templates.js          → dossier starter layouts
  routes/               → API routes (auth, projects, tasks + dossiers, social, spring)
  tests/                → API smoke tests
data/                   → database and uploaded images (created at runtime, not in git)
```

### Pages

| Page | File | What's on it |
| --- | --- | --- |
| Sign in / sign up | `login.html` | Account creation, demo account shortcut |
| Home | `index.html` | Greeting, quick actions, your projects, pending tasks, discover |
| Projects | `projects.html` | All projects, upcoming tasks (yours), deliverables |
| Create project | `new-project.html` | 6-step wizard: name → type → description → team → mood board → invite |
| Timeline | `project.html?id=` | Phases of task cards, approvals, team & settings |
| **Dossier** | `dossier.html?task=` | Start screen on first open, freeform canvas after that |
| Public preview | `public.html?id=` | Hero, stats, open roles (apply), team, notes, mood board |
| Project Discovery | `discover.html` | Public projects and open roles, matched to your field |
| Gallery | `gallery.html` | Project gallery, creator gallery, your gallery and saves |
| Profile | `profile.html?u=` | Creator profile and their public projects |
| Conversations | `conversations.html` | Direct messages and project team chats |
| Spring | `spring.html`, `spring-field.html`, `spring-lesson.html` | Fields → learning path → lessons |
| Storm | `storm.html` | Idea generator; turn ideas into tasks |
| Settings, Pricing, Help | `settings.html`, `pricing.html`, `help.html` | Profile, password, plans, FAQ and shortcuts |

### How the dossier works

1. On the timeline, click a task card.
2. **First open:** you see **“Your Dossier is ready”** with starting flows: Storm concepts, Create a moodboard, Create workflow timeline, Joint workflows, Deliverables, or a blank canvas. Picking one sets up the canvas and marks the dossier as started (`tasks.dossier_initialized`).
3. **Every open after that:** the task goes straight to the freeform canvas.

On the canvas:

- **Dot-grid background** that scales and moves as you pan and zoom.
- **Things you can add:** process cards, rich notes (bold, italic, lists, dividers), stickies, images (upload or drag and drop), checklists, frames and headings.
- **Connecting:** drag the small dot on the side of a card onto another card. Click a line and press Delete to remove it.
- **Moving around:** drag empty space, hold Space, or use the hand tool to pan. Pinch or ⌘/Ctrl + scroll to zoom. Press `1` to fit everything on screen.
- **Pages:** each teammate can have their own page (“Emmanuel’s Page”), using the switcher at the bottom left.
- **Comments:** pin a comment to a spot, then resolve or delete it.
- **Task details:** status, due date, people, approvals and the brief.
- **Undo/redo, duplicate, and autosave** (the status shows next to the title).

---

## How to test it (checklist)

Work through this list and note what works, what to improve and what to fix.

**Accounts**
- [ ] Sign up with a new email. You should land in the project wizard.
- [ ] Sign out (avatar menu → Sign out), then sign back in with the demo account.

**Projects & timeline**
- [ ] Create a project with the wizard. Upload 1–2 mood board images and invite `helena@atelier.app`.
- [ ] On the timeline: add a phase, add tasks, rename and delete a phase (⋯ menu).
- [ ] Assign people with the **+** on a card. Change status from the card’s ⋯ menu.
- [ ] Use Filters (status, “Assigned to me”) and the search icon.
- [ ] Collapse a phase, and expand **All Tasks**.

**Dossier**
- [ ] Open a task you haven’t opened before → you should see the start screen. Pick a flow.
- [ ] Go back and open the same task again → it should go **straight to the canvas**.
- [ ] Double-click to add a sticky, use **+** to add each node type, drag, resize and connect.
- [ ] Undo/redo (⌘/Ctrl+Z, ⇧⌘/Ctrl+Z). Refresh the page and check that everything was saved.
- [ ] Add a page, switch pages, rename a page.
- [ ] Pin a comment, then resolve it.
- [ ] In Task details (clock icon), click **Request approval**. Then go to Timeline → Approvals and approve it.

**Collaboration**
- [ ] Open a second browser (or a private window) and sign in as `helena@atelier.app`. Check her notifications, open the shared task and comment.
- [ ] Message each other in Conversations. Messages should appear within a few seconds.

**Discovery & profiles**
- [ ] In Settings, set your creative field, then check Project Discovery (matching roles show first).
- [ ] As Helena, open Project Diurnal’s public page and **Apply** for a role. The owner should get a notification.
- [ ] Save a project to your gallery, then check Gallery → Your Gallery.

**Everything else**
- [ ] ⌘/Ctrl + K from any page.
- [ ] Spring: pick a field, open a lesson, and mark it complete.
- [ ] Storm: generate ideas and turn one into a task.
- [ ] Resize the browser to phone width and try the menu button.

### What's a placeholder in this build

- **Storm** uses built-in creative prompts, not an AI model yet.
- **“Run in your agent”** is a preview screen only.
- **Voice and video calls, billing, and Spring videos** are not connected yet.
- **Real-time updates** use polling every few seconds (chat and comments). If two people edit the same canvas page at the same moment, the last save wins.
- **Email invites** only work for people who already have an Atelier account.

---

## Hosting (next step)

Because SQLite writes to a file, the host needs a **persistent disk**. Good options are Render (Web Service + Disk), Railway (with a Volume) or Fly.io (with a Volume).

| Setting | Value |
| --- | --- |
| Build command | `npm install` |
| Start command | `npm start` |
| Environment | `NODE_ENV=production`, `DATA_DIR=/path/to/persistent/disk` |

`DATA_DIR` holds the database, and uploads are stored inside it. On free hosts without a disk, the data resets whenever the app restarts.
