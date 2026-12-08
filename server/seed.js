// Demo data so every screen has something to show on first run.
// Run `npm run seed` to wipe and reseed the database.
const db = require('./db');
const { hashPasswordSync: hashPassword } = require('./auth');
const { buildTemplate } = require('./templates');

const PASSWORD = 'atelier123';

function seed() {
  const hash = hashPassword(PASSWORD);
  const addUser = db.prepare(
    `INSERT INTO users (name, handle, email, password_hash, title, bio, avatar_color, role_field)
     VALUES (@name, @handle, @email, @hash, @title, @bio, @color, @field)`
  );
  const people = [
    ['Emmanuel Adams', 'emmanuel', 'demo@atelier.app', 'Film Director', 'Nigerian creative technologist, writer and aspiring filmmaker.', '#ec4899', 'Creative Direction'],
    ['Helena Hills', 'helena', 'helena@atelier.app', 'Script Supervisor', 'Keeps the story straight across every draft.', '#8b5cf6', 'Screenwriting'],
    ['Mario Alonso', 'mario', 'mario@atelier.app', 'Director & Writer', 'Director, writer, music and AI visual support.', '#0ea5e9', 'Cinematography'],
    ['Marina Rueda', 'marina', 'marina@atelier.app', 'Editor', 'AI visuals, editor and sound design.', '#10b981', 'Video Editing'],
    ['Sandra Okafor', 'sandra', 'sandra@atelier.app', 'Producer', 'Producer who loves a tight schedule.', '#f59e0b', 'Networking'],
    ['Carlo Emilio', 'carlo', 'carlo@atelier.app', 'Cinematographer', 'Light, lenses and long takes.', '#ef4444', 'Cinematography'],
    ['Oscar Davis', 'oscar', 'oscar@atelier.app', 'Visual Artist', '3D and concept art for film and games.', '#6366f1', '3D Animation'],
    ['Daniel Jay Park', 'daniel', 'daniel@atelier.app', 'Sound Designer', 'Foley, ambience and score.', '#14b8a6', 'Music Production'],
  ];
  const ids = {};
  for (const [name, handle, email, title, bio, color, field] of people) {
    ids[handle] = addUser.run({ name, handle, email, hash, title, bio, color, field }).lastInsertRowid;
  }
  // Where everyone is, for the gallery's "near me" filters.
  const PLACES = {
    emmanuel: ['Lagos', 'Nigeria'],
    helena: ['London', 'United Kingdom'],
    mario: ['Lagos', 'Nigeria'],
    marina: ['Abuja', 'Nigeria'],
    sandra: ['Accra', 'Ghana'],
    carlo: ['Lagos', 'Nigeria'],
    oscar: ['Abuja', 'Nigeria'],
    daniel: ['Nairobi', 'Kenya'],
  };
  // The demo lead runs big demo teams, so they're on the top plan; everyone else is on Starter.
  db.prepare("UPDATE users SET plan = 'plus' WHERE id = ?").run(ids.emmanuel);
  const setPlace = db.prepare('UPDATE users SET city = ?, country = ?, location = ? WHERE id = ?');
  for (const [h, [city, country]] of Object.entries(PLACES)) setPlace.run(city, country, `${city}, ${country}`, ids[h]);

  const addProject = db.prepare(
    `INSERT INTO projects (owner_id, name, type, category, description, logline, team_name, color, gradient, year, duration_days, is_public, notes, methodology)
     VALUES (@owner, @name, @type, @category, @description, @logline, @team, @color, @gradient, @year, @days, @public, @notes, @methodology)`
  );
  const addMember = db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)');
  const addPhase = db.prepare('INSERT INTO phases (project_id, name, position) VALUES (?, ?, ?)');
  const addTask = db.prepare(
    `INSERT INTO tasks (project_id, phase_id, title, description, status, approval, due_date, gradient, position, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const assign = db.prepare('INSERT INTO task_assignees (task_id, user_id) VALUES (?, ?)');
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

  // ---- Project Ivy ----
  const ivy = addProject.run({
    owner: ids.emmanuel,
    name: 'Project Ivy',
    type: 'Limited TV Series',
    category: 'Film',
    description:
      'Ivy is a six-episode limited TV series about mind control and political struggle. At its heart it is a warm story about love, family and science.',
    logline: 'A six-episode psychological sci-fi series about mind control, family and the cost of the truth.',
    team: 'Team Ivy',
    color: '#c084fc',
    gradient: 'forest',
    year: '2026',
    days: 180,
    public: 1,
    notes: JSON.stringify([
      { heading: 'Where Ivy came from', body: 'An original idea by Emmanuel Adams, shaped with the team into a story about a family pulled apart by an experiment none of them agreed to.' },
      { heading: 'The scene we can’t wait to shoot', body: 'A mother and her son share a quiet moment on a train platform. Nothing is said, and the audience understands everything.' },
    ]),
    methodology: JSON.stringify([
      { label: 'Look and sound', text: 'the grade, the lens and what the audience hears.' },
      { label: 'Who is who', text: 'each character tied to their references, so nobody swaps faces or clothes.' },
      { label: 'The action, shot by shot', text: 'with durations.' },
      { label: 'A closing', text: 'that repeats what must not change.' },
    ]),
  }).lastInsertRowid;
  addMember.run(ivy, ids.emmanuel, 'Original idea · Team Lead');
  addMember.run(ivy, ids.mario, 'Director, writer, music and AI visual support');
  addMember.run(ivy, ids.marina, 'AI visuals, editor and sound design');
  addMember.run(ivy, ids.sandra, 'Producer');
  addMember.run(ivy, ids.helena, 'Script supervisor');
  for (const [t, s, lvl] of [['Visual Effects', 5, 'intermediate'], ['Cinematographer', 10, 'expert'], ['Lead Actress', 7, 'intermediate'], ['Sound Designer', 6, 'beginner']]) {
    db.prepare('INSERT INTO open_roles (project_id, title, share, share_pct, level) VALUES (?, ?, ?, ?, ?)').run(ivy, t, `${s}%`, s, lvl);
  }
  ['Setting', 'Characters', 'Outfits', 'Story'].forEach((label, i) =>
    db.prepare('INSERT INTO moodboard_items (project_id, label, gradient, position) VALUES (?, ?, ?, ?)').run(ivy, label, ['forest', 'rose', 'ember', 'teal'][i], i)
  );
  const ivyPre = addPhase.run(ivy, 'Pre Production Phase', 0).lastInsertRowid;
  const ivyProd = addPhase.run(ivy, 'Production Phase', 1).lastInsertRowid;
  const ivyPost = addPhase.run(ivy, 'Post Production Phase', 2).lastInsertRowid;
  const g = ['teal', 'plum', 'rose', 'indigo', 'sunset', 'forest'];
  const ivyTasks = [
    [ivyPre, 'Research', 'Collect references on 1970s mind-control experiments and train-era Europe.', 'done', 'approved', day(-3), [ids.emmanuel, ids.helena]],
    [ivyPre, 'Ivy Screenplay', 'Episode one screenplay, from outline to locked draft.', 'in_progress', 'none', day(40), [ids.emmanuel, ids.mario, ids.helena]],
    [ivyPre, 'First Draft', 'Full first draft of episodes one to three.', 'review', 'pending', day(120), [ids.mario, ids.helena]],
    [ivyPre, 'Script Breakdown', 'Break every scene into cast, props, locations and costume.', 'todo', 'none', day(14), [ids.sandra]],
    [ivyProd, 'Location Scouting', 'Find the station, the farmhouse and the lab.', 'todo', 'none', day(30), [ids.sandra, ids.mario]],
    [ivyProd, 'Casting', 'Lead roles: Ana, Dani and Nico.', 'todo', 'none', day(45), [ids.emmanuel, ids.sandra]],
    [ivyProd, 'Costume Fittings', 'Period costume tests for the main cast.', 'todo', 'none', day(60), [ids.marina]],
    [ivyProd, 'Principal Photography', 'Block one: station and train interiors.', 'todo', 'none', day(90), [ids.mario, ids.marina, ids.emmanuel]],
    [ivyPost, 'Edit Assembly', 'First assembly of episode one.', 'todo', 'none', day(150), [ids.marina]],
    [ivyPost, 'Sound Design', 'Ambience, foley and the train.', 'todo', 'none', day(160), []],
  ];
  const ivyTaskIds = ivyTasks.map(([ph, title, desc, status, approval, due, who], i) => {
    const id = addTask.run(ivy, ph, title, desc, status, approval, due, g[i % g.length], i, ids.emmanuel).lastInsertRowid;
    who.forEach((u) => assign.run(id, u));
    return id;
  });

  // Ivy Screenplay already has a dossier, so it opens straight into the canvas.
  const screenplay = ivyTaskIds[1];
  const wf = buildTemplate('workflow');
  wf.nodes[0].body = 'Outline: six acts, cold open on the platform.';
  wf.nodes[1].body = 'Beat sheet for episode one.';
  wf.nodes.push({ id: 'note1', type: 'note', x: 1080, y: 120, w: 300, h: 180, body: 'My main idea for the project is a really clean visual language. Going forward I think we can do that.', author: 'Emmanuel Adams' });
  db.prepare('INSERT INTO dossier_pages (task_id, name, data, created_by) VALUES (?, ?, ?, ?)').run(screenplay, 'Emmanuel’s Page', JSON.stringify(wf), ids.emmanuel);
  db.prepare('INSERT INTO dossier_pages (task_id, name, data, created_by) VALUES (?, ?, ?, ?)').run(screenplay, 'Helena’s Page', JSON.stringify(buildTemplate('storm')), ids.helena);
  db.prepare("UPDATE tasks SET dossier_initialized = 1, dossier_template = 'workflow' WHERE id = ?").run(screenplay);
  const firstPage = db.prepare('SELECT id FROM dossier_pages WHERE task_id = ? ORDER BY id LIMIT 1').get(screenplay).id;
  db.prepare('INSERT INTO dossier_comments (page_id, user_id, body, x, y) VALUES (?, ?, ?, ?, ?)').run(firstPage, ids.helena, 'Can we move the cold open to Process 2? It reads stronger after the beat sheet.', 320, 120);

  // ---- Project Diurnal ----
  const diurnal = addProject.run({
    owner: ids.emmanuel,
    name: 'Project Diurnal',
    type: 'AI product · Basics',
    category: 'Technology',
    description: 'Basics is a diagnostic reasoning engine built by Team Diurnal.',
    logline: 'Basics: an AI reasoning engine that helps teams think through hard problems.',
    team: 'Team Diurnal',
    color: '#f5b301',
    gradient: 'lagoon',
    year: '2026',
    days: 90,
    public: 1,
    notes: '[]',
    methodology: '[]',
  }).lastInsertRowid;
  addMember.run(diurnal, ids.emmanuel, 'Founder');
  addMember.run(diurnal, ids.oscar, 'Designer');
  addMember.run(diurnal, ids.daniel, 'Engineer');
  const dPlan = addPhase.run(diurnal, 'Build Phase', 0).lastInsertRowid;
  const dLaunch = addPhase.run(diurnal, 'Launch Phase', 1).lastInsertRowid;
  [
    [dPlan, 'Basics Frontend', 'in_progress', day(7), [ids.emmanuel, ids.oscar]],
    [dPlan, 'Basics Backend', 'in_progress', day(10), [ids.daniel]],
    [dPlan, 'Untitled space', 'todo', null, []],
    [dLaunch, 'Landing page', 'todo', day(25), [ids.oscar]],
    [dLaunch, 'Beta invites', 'todo', day(35), [ids.emmanuel]],
  ].forEach(([ph, title, status, due, who], i) => {
    const id = addTask.run(diurnal, ph, title, '', status, 'none', due, g[(i + 2) % g.length], i, ids.emmanuel).lastInsertRowid;
    who.forEach((u) => assign.run(id, u));
  });
  db.prepare("INSERT INTO open_roles (project_id, title, share, share_pct, level) VALUES (?, ?, '8%', 8, 'intermediate')").run(diurnal, 'Frontend Developer');

  // ---- Public projects by others ----
  const td = addProject.run({
    owner: ids.oscar, name: 'Time and the Devil', type: 'Animated short', category: 'Visual Art',
    description: 'A painter makes a deal for more time and loses everything else.', logline: 'A painter trades with the devil for more time.',
    team: 'Team T&D', color: '#38bdf8', gradient: 'plum', year: '2026', days: 120, public: 1, notes: '[]', methodology: '[]',
  }).lastInsertRowid;
  addMember.run(td, ids.oscar, 'Director');
  addMember.run(td, ids.carlo, 'Lighting');
  // A finished project with its tasks and credits open to visitors.
  addMember.run(td, ids.emmanuel, 'Storyboard Artist');
  const tdConcept = addPhase.run(td, 'Concept Phase', 0).lastInsertRowid;
  const tdAnim = addPhase.run(td, 'Animation Phase', 1).lastInsertRowid;
  [
    [tdConcept, 'Character designs', [ids.oscar]],
    [tdConcept, 'Storyboard: the deal', [ids.emmanuel]],
    [tdConcept, 'Storyboard: the bill comes due', [ids.emmanuel]],
    [tdAnim, 'Key animation', [ids.oscar]],
    [tdAnim, 'Lighting passes', [ids.carlo]],
    [tdAnim, 'Colour script', [ids.carlo, ids.emmanuel]],
  ].forEach(([ph, title, who], i) => {
    const id = addTask.run(td, ph, title, '', 'done', 'approved', null, g[i % g.length], i, ids.oscar).lastInsertRowid;
    who.forEach((u) => assign.run(id, u));
  });
  db.prepare('UPDATE projects SET finished = 1, showcase_tasks = 1, views = 214 WHERE id = ?').run(td);

  // Finished pieces in people's galleries (made in and outside Atelier).
  const addWork = db.prepare(
    `INSERT INTO works (owner_id, title, kind, description, year, role, tools, gradient, views)
     VALUES (@owner, @title, @kind, @description, @year, @role, @tools, @gradient, @views)`
  );
  const credit = db.prepare('INSERT INTO work_credits (work_id, user_id, name, role) VALUES (?, ?, ?, ?)');
  const w1 = addWork.run({ owner: ids.emmanuel, title: 'Lagos After Rain', kind: 'Digital art', description: 'A night street study: wet tar, danfo lights and one open kiosk.', year: '2026', role: 'Illustrator', tools: 'Procreate', gradient: 'indigo', views: 341 }).lastInsertRowid;
  addWork.run({ owner: ids.emmanuel, title: 'Ivy: title sequence boards', kind: 'Illustration', description: 'Twelve boards exploring the opening of Ivy.', year: '2026', role: 'Storyboard Artist', tools: 'Photoshop', gradient: 'forest', views: 128 });
  const w3 = addWork.run({ owner: ids.oscar, title: 'Saints in Oil', kind: 'Painting', description: 'Oil on canvas, painted over three weekends.', year: '2025', role: 'Painter', tools: 'Oil on canvas', gradient: 'ember', views: 512 }).lastInsertRowid;
  const w4 = addWork.run({ owner: ids.carlo, title: 'Half Light', kind: 'Photography', description: 'A photo series shot at the hour the street lamps come on.', year: '2026', role: 'Photographer', tools: 'Sony A7 III', gradient: 'sunset', views: 97 }).lastInsertRowid;
  credit.run(w4, ids.emmanuel, '', 'Creative Director');
  credit.run(w3, null, 'Ada Okafor', 'Framing');
  credit.run(w1, null, 'Tobi Bello', 'Colour consult');

  const saints = addProject.run({
    owner: ids.emmanuel, name: 'Saints Boulevard', type: 'Feature film', category: 'Film',
    description: 'Mark, Shiela and Tayo on one long night on Saint’s Boulevard.', logline: 'One long night on Saint’s Boulevard.',
    team: 'Team Saints', color: '#34d399', gradient: 'sunset', year: '2027', days: 240, public: 1, notes: '[]', methodology: '[]',
  }).lastInsertRowid;
  addMember.run(saints, ids.emmanuel, 'Writer · Director');
  addMember.run(saints, ids.carlo, 'Cinematographer');
  addPhase.run(saints, 'Writing Phase', 0);

  const gheist = addProject.run({
    owner: ids.carlo, name: 'Project Gheist', type: 'Animated series', category: 'Visual Art',
    description: 'One-season animated TV series.', logline: 'A haunted city, one season.', team: 'Team Gheist',
    color: '#fb7185', gradient: 'crimson', year: '2026', days: 300, public: 1, notes: '[]', methodology: '[]',
  }).lastInsertRowid;
  addMember.run(gheist, ids.carlo, 'Creator');
  addPhase.run(gheist, 'Development', 0);

  // ---- Conversations ----
  const conv = (title, projectId, members, msgs) => {
    const c = db.prepare('INSERT INTO conversations (title, project_id) VALUES (?, ?)').run(title, projectId).lastInsertRowid;
    members.forEach((m) => db.prepare("INSERT INTO conversation_members (conversation_id, user_id, last_read_at) VALUES (?, ?, datetime('now', '-2 days'))").run(c, m));
    msgs.forEach(([who, body], i) =>
      db.prepare("INSERT INTO messages (conversation_id, user_id, body, created_at) VALUES (?, ?, ?, datetime('now', ?))").run(c, who, body, `-${(msgs.length - i) * 7} minutes`)
    );
  };
  conv('', null, [ids.emmanuel, ids.helena], [
    [ids.emmanuel, 'Honestly, I’m thinking of a career pivot.'],
    [ids.helena, 'Oh?'],
    [ids.helena, 'How does it work?'],
    [ids.emmanuel, 'Simple. Everything for a project lives in one place: timeline, dossiers, approvals.'],
    [ids.helena, 'I think I get it.'],
    [ids.helena, 'I’ll head to the Help Center if I have more questions.'],
  ]);
  conv('Team Ivy', ivy, [ids.emmanuel, ids.mario, ids.marina, ids.sandra, ids.helena], [
    [ids.sandra, 'Location scouting moves to next week.'],
    [ids.mario, 'Works for me. When are you coming to the station recce?'],
  ]);
  conv('Team Diurnal', diurnal, [ids.emmanuel, ids.oscar, ids.daniel], [[ids.daniel, 'Backend auth is merged.']]);
  conv('', null, [ids.emmanuel, ids.carlo], [[ids.carlo, 'Let’s go!']]);

  // ---- Notifications ----
  const n = db.prepare('INSERT INTO notifications (user_id, text, link) VALUES (?, ?, ?)');
  n.run(ids.emmanuel, 'Mario requested approval on “First Draft”', `/project.html?id=${ivy}&tab=approvals`);
  n.run(ids.emmanuel, 'Helena commented on “Ivy Screenplay”', `/dossier.html?task=${screenplay}`);
  n.run(ids.emmanuel, 'Carlo Emilio added you to their network', '/profile.html?u=carlo');

  // ---- Spring academy ----
  const fields = [
    ['front-end-development', 'Front End Development', 'indigo', 'code'],
    ['3d-animation', '3D Animation', 'plum', 'cube'],
    ['video-editing', 'Video Editing', 'teal', 'film'],
    ['cinematography', 'Cinematography', 'forest', 'camera'],
    ['creative-direction', 'Creative Direction', 'rose', 'spark'],
    ['2d-animation', '2D Animation', 'sunset', 'pen'],
    ['character-design', 'Character Design', 'ember', 'user'],
    ['screenwriting', 'Screenwriting', 'plum', 'doc'],
    ['networking', 'Networking', 'teal', 'people'],
    ['music-directing', 'Music Directing', 'rose', 'music'],
    ['acting', 'Acting', 'indigo', 'mask'],
    ['music-production', 'Music Production', 'sunset', 'wave'],
  ];
  const addField = db.prepare('INSERT INTO spring_fields (slug, name, gradient, icon) VALUES (?, ?, ?, ?)');
  const addLesson = db.prepare('INSERT INTO spring_lessons (field_id, title, summary, video_count, project_count, gradient, position) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const addRes = db.prepare('INSERT INTO spring_resources (lesson_id, title, author, gradient) VALUES (?, ?, ?, ?)');
  for (const [slug, name, grad, icon] of fields) {
    const fid = addField.run(slug, name, grad, icon).lastInsertRowid;
    const lessons =
      slug === 'cinematography'
        ? [['Introduction to film making', 'Fundamentals and mindset shifts', 7, 1], ['Camera', 'Sensors, lenses, exposure and movement', 12, 2], ['Composition', 'Framing that tells the story for you', 22, 2], ['Lighting', 'Shape, contrast and motivation', 9, 1], ['Colour', 'Palettes and grading for mood', 6, 1]]
        : [[`Introduction to ${name}`, 'Fundamentals and mindset shifts', 6, 1], [`${name}: core tools`, 'The tools professionals use every day', 10, 2], [`${name} in practice`, 'Build a portfolio piece with a team', 14, 2]];
    lessons.forEach(([title, summary, v, p], i) => {
      const lid = addLesson.run(fid, title, summary, v, p, ['teal', 'plum', 'rose'][i % 3], i).lastInsertRowid;
      const CINE = [
        ['What a cinematographer does', 'The language of film', 'Film production phases explained'],
        ['How to set ISO', 'Shutter speed and the 180 degree rule', 'Choosing lenses for film'],
        ['Rule of thirds and beyond', 'Leading lines and depth in film', 'Shot sizes explained'],
        ['Three point lighting', 'Motivated lighting for film', 'Lighting on a budget'],
        ['Colour theory for film', 'Colour grading in DaVinci Resolve', 'Building a film look with LUTs'],
      ];
      const titles = slug === 'cinematography' ? CINE[i] : [`${name} for beginners`, `${title} step by step`, `${title}: tips from professionals`];
      titles.forEach((t, j) => addRes.run(lid, t, 'Free on YouTube', ['teal', 'plum', 'rose'][j]));
    });
  }
  db.prepare('INSERT INTO user_fields (user_id, field_id) SELECT ?, id FROM spring_fields WHERE slug = ?').run(ids.emmanuel, 'cinematography');
  // Topics help Spring match lessons to projects and roles.
  const topics = {
    'Introduction to film making': ['film', 'production', 'storytelling', 'crew'],
    Camera: ['camera', 'lens', 'exposure', 'shutter', 'photography', 'shoot'],
    Composition: ['composition', 'framing', 'storyboard', 'shot'],
    Lighting: ['lighting', 'light', 'contrast', 'gaffer'],
    Colour: ['colour', 'color', 'grading', 'palette', 'lut'],
  };
  for (const [t, list] of Object.entries(topics)) {
    db.prepare("UPDATE spring_lessons SET topics = ? WHERE title = ? AND field_id = (SELECT id FROM spring_fields WHERE slug = 'cinematography')").run(JSON.stringify(list), t);
  }
  ['Camera', 'Composition'].forEach((t) => db.prepare("UPDATE spring_lessons SET level = 'beginner' WHERE title = ?").run(t));
  ['Lighting', 'Colour'].forEach((t) => db.prepare("UPDATE spring_lessons SET level = 'intermediate' WHERE title = ?").run(t));
  // Deliverable links on Ivy's tasks (shown on the Approvals tab).
  const addDeliv = db.prepare('INSERT INTO deliverables (task_id, title, url, note, created_by) SELECT id, ?, ?, ?, ? FROM tasks WHERE project_id = ? AND title = ?');
  addDeliv.run('Research board', 'https://www.figma.com/board/ivy-research', 'References, interviews and notes', ids.helena, ivy, 'Research');
  addDeliv.run('First draft (PDF)', 'https://drive.google.com/file/d/ivy-first-draft', 'v1 for review', ids.mario, ivy, 'First Draft');

  // What each open role involves (shown when people apply).
  const ROLE_DESC = {
    'Visual Effects': 'Composite and clean up shots for six episodes: screen replacements, set extensions and two hero shots in episode 4. About 10 hours a week from March, in Nuke or After Effects. You work with the editor and report to the director.',
    Cinematographer: 'Shape the look of Ivy with the director: lens and lighting plan, camera tests, then lead the camera department on a 24-day shoot in Lagos and Abuja. Paid shoot days plus the share.',
    'Lead Actress': 'Play Ada, a neuroscientist pulled into a mind-control programme. Lead role across all six episodes; rehearsals in April, shooting May to June.',
    'Sound Designer': 'Build the sound world: room tones, the “signal” motif and foley for key scenes, then a 5.1 mix with the editor. Remote-friendly; reviews every two weeks.',
    'Frontend Developer': 'Build the web app’s screens from the Figma designs in React and TypeScript, with tests. About 15 hours a week; code review with the backend engineer.',
    'Camera Assistant': 'Help the camera team on set: prep and check gear, pull focus on simple shots, keep camera reports. Great first set job; you’ll learn the whole camera workflow.',
    Colourist: 'Grade six short episodes in DaVinci Resolve from a look the cinematographer sets. Beginners welcome: a supervisor reviews each episode with you.',
    'Lighting Designer': 'Plan and run lighting for the haunted-city night scenes, working from storyboards with the cinematographer. Some practical lighting experience needed.',
  };
  for (const [t, d] of Object.entries(ROLE_DESC)) db.prepare('UPDATE open_roles SET description = ? WHERE title = ?').run(d, t);

  // Experience levels on every team role.
  db.prepare("UPDATE project_members SET level = 'intermediate' WHERE level = ''").run();
  db.prepare("UPDATE project_members SET level = 'expert' WHERE user_id IN (SELECT owner_id FROM projects WHERE id = project_members.project_id)").run();

  // A Cinematography group (groups hold up to 20 people on the same path).
  const cineId = db.prepare("SELECT id FROM spring_fields WHERE slug = 'cinematography'").get().id;
  const gconv = db.prepare('INSERT INTO conversations (title) VALUES (?)').run('Cinematography · Group 1').lastInsertRowid;
  const gid = db.prepare('INSERT INTO spring_groups (field_id, number, conversation_id) VALUES (?, 1, ?)').run(cineId, gconv).lastInsertRowid;
  for (const h of ['carlo', 'mario', 'marina', 'sandra', 'daniel']) {
    db.prepare('INSERT INTO spring_group_members (group_id, user_id) VALUES (?, ?)').run(gid, ids[h]);
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(gconv, ids[h]);
  }
  const cineLessons = db.prepare('SELECT id FROM spring_lessons WHERE field_id = ? ORDER BY position').all(cineId).map((l) => l.id);
  [['carlo', 4], ['mario', 2], ['marina', 1]].forEach(([h, n]) => cineLessons.slice(0, n).forEach((lid) => db.prepare('INSERT INTO spring_progress (user_id, lesson_id) VALUES (?, ?)').run(ids[h], lid)));
  for (const [h, body] of [
    ['mario', 'Anyone else finding the exposure triangle confusing? ISO vs shutter is clicking slowly.'],
    ['carlo', 'Think of shutter as motion and ISO as noise. Keep shutter at double your frame rate and fix exposure with light first.'],
    ['marina', 'That 180 degree rule video in the Camera lesson helped me a lot.'],
    ['sandra', 'We should shoot a one-minute scene together for the Composition project. Who’s in?'],
  ]) db.prepare('INSERT INTO messages (conversation_id, user_id, body) VALUES (?, ?, ?)').run(gconv, ids[h], body);

  // Cinematography's stage deliverables (other fields get general ones when the server starts).
  const addDel = db.prepare('INSERT INTO spring_deliverables (field_id, level, position, title, brief, kind) VALUES (?, ?, ?, ?, ?, ?)');
  [
    ['beginner', 'Exposure test', 'Shoot the same scene at three exposures and show which one you chose and why.', 'Photography'],
    ['beginner', 'Shot sizes sheet', 'Six stills of one subject: wide, medium, close-up, extreme close-up, over-the-shoulder and insert.', 'Photography'],
    ['beginner', 'One-minute silent scene', 'A one-minute scene told only with pictures: no dialogue, at least eight shots.', 'Film & video'],
    ['intermediate', 'Lighting breakdown', 'Light one scene three ways (high key, low key, motivated) with diagrams of each setup.', 'Film & video'],
    ['intermediate', 'Colour grade', 'Grade the same clip in two moods and show the before and after.', 'Film & video'],
    ['intermediate', 'Shot list to screen', 'A shot list and storyboard for a short scene, then the finished scene shot from it.', 'Film & video'],
    ['expert', 'Short film as DP', 'Be the director of photography on a short film made with a team on Atelier.', 'Film & video'],
    ['expert', 'Look book', 'A visual treatment for a film: references, palette, lenses and lighting plan.', 'Graphic design'],
    ['expert', 'Teach a technique', 'A tutorial that teaches one camera or lighting technique to beginners.', 'Film & video'],
  ].forEach(([lv, t, b, k], i) => addDel.run(cineId, lv, i % 3, t, b, k));

  // Daniel joined Ivy through Spring (the demo lead can put a supervisor on him);
  // casting the lead actress is kept off Spring.
  db.prepare("INSERT INTO project_members (project_id, user_id, role, level, terms, spring_pct) VALUES (?, ?, 'Sound Designer', 'beginner', '6% share', 6)").run(ivy, ids.daniel);
  db.prepare("UPDATE open_roles SET spring = 0 WHERE project_id = ? AND title = 'Lead Actress'").run(ivy);

  // Roles on Carlo's series that Spring learners can join.
  for (const [t, pct, pay, lvl] of [['Camera Assistant', 0, '₦80,000 per episode', 'beginner'], ['Colourist', 3, '', 'beginner'], ['Lighting Designer', 4, '', 'intermediate']]) {
    db.prepare('INSERT INTO open_roles (project_id, title, share, share_pct, pay, level) VALUES (?, ?, ?, ?, ?, ?)').run(gheist, t, pct ? `${pct}%` : '', pct, pay, lvl);
  }
  db.prepare('INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)').run(ids.carlo, ids.emmanuel);
}

function seedIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (count === 0) {
    db.transaction(seed)();
    console.log(`Seeded demo data. Sign in with demo@atelier.app / ${PASSWORD}`);
  }
}

function reset() {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
  db.exec('PRAGMA foreign_keys = OFF');
  for (const t of tables) db.prepare(`DELETE FROM ${t.name}`).run();
  db.prepare('DELETE FROM sqlite_sequence').run();
  db.exec('PRAGMA foreign_keys = ON');
}

if (require.main === module) {
  if (process.argv.includes('--reset')) reset();
  seedIfEmpty();
}

module.exports = { seedIfEmpty };
