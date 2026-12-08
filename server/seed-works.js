// Adds ~20 sample works across fields to the Gallery, without touching anything else.
//   npm run seed:works            add them (safe to run twice; existing ones are skipped)
//   npm run seed:works -- --remove   take them out again
// Any of the demo creators missing from your database are created (password: atelier123).
const db = require('./db');
const { hashPasswordSync: hashPassword } = require('./auth');

const IMG = (f) => `/assets/demo-works/${f}.jpg`;

const CREATORS = [
  ['Emmanuel Adams', 'emmanuel', 'demo@atelier.app', 'Film Director', 'Nigerian creative technologist, writer and aspiring filmmaker.', '#ec4899', 'Creative Direction'],
  ['Oscar Davis', 'oscar', 'oscar@atelier.app', 'Visual Artist', '3D and concept art for film and games.', '#6366f1', '3D Animation'],
  ['Carlo Emilio', 'carlo', 'carlo@atelier.app', 'Cinematographer', 'Light, lenses and long takes.', '#ef4444', 'Cinematography'],
  ['Marina Rueda', 'marina', 'marina@atelier.app', 'Editor', 'AI visuals, editor and sound design.', '#10b981', 'Video Editing'],
  ['Daniel Jay Park', 'daniel', 'daniel@atelier.app', 'Sound Designer', 'Foley, ambience and score.', '#14b8a6', 'Music Production'],
  ['Helena Hills', 'helena', 'helena@atelier.app', 'Script Supervisor', 'Keeps the story straight across every draft.', '#8b5cf6', 'Screenwriting'],
  ['Amara Nwosu', 'amara', 'amara@atelier.app', 'Painter', 'Oil and acrylic. Light on water, mostly.', '#f97316', 'Fine Art'],
  ['Zainab Bello', 'zainab', 'zainab@atelier.app', 'Product Designer', 'Designing calm apps for busy people.', '#a855f7', 'UI/UX Design'],
  ['Kofi Mensah', 'kofi', 'kofi@atelier.app', 'Graphic Designer', 'Posters, type and identities from Accra.', '#0ea5e9', 'Graphic Design'],
  ['Lucía Ortega', 'lucia', 'lucia@atelier.app', 'Animator', '2D animator. Timing nerd.', '#f43f5e', 'Animation'],
];

// [owner, title, kind, image|null, gradient, year, role, tools, views, description, credits[[handle|name, role]]]
const WORKS = [
  ['emmanuel', 'Neon Lagos', 'Digital art', 'neon-lagos', 'plum', '2026', 'Illustrator', 'Procreate', 862, 'Victoria Island in the rain, imagined as if every window stayed lit all night.', [['oscar', 'Lighting pass']]],
  ['amara', 'Harmattan Fields', 'Painting', 'harmattan-fields', 'ember', '2025', 'Painter', 'Oil on canvas', 1240, 'Painted from memory of the dry season in Kaduna: dust in the air, gold on everything.', []],
  ['amara', 'River at Dawn', 'Painting', 'river-at-dawn', 'teal', '2024', 'Painter', 'Acrylic on board', 640, 'Early morning on the Niger, before the boats go out.', []],
  ['carlo', 'Bar Beach, Long Exposure', 'Photography', 'bar-beach-long-exposure', 'sunset', '2026', 'Photographer', 'Sony A7 III, 30s exposure', 455, 'Thirty seconds at sunset. The sea turns to fog.', [['marina', 'Retouching']]],
  ['carlo', 'After Hours', 'Photography', 'after-hours', 'rose', '2025', 'Photographer', '85mm f/1.4', 312, 'Street lights, out of focus on purpose.', []],
  ['oscar', 'Still Life with Spheres', '3D', 'still-life-spheres', 'indigo', '2026', '3D Artist', 'Blender, Cycles', 978, 'A lighting study: one key light, four materials.', []],
  ['oscar', 'Primary Objects', '3D', 'primary-objects', 'aurora', '2026', '3D Artist', 'Blender', 401, 'The same scene re-lit for a dark gallery wall.', []],
  ['kofi', 'Lagos Jazz ’26', 'Graphic design', 'jazz-poster', 'ember', '2026', 'Designer', 'Illustrator, InDesign', 733, 'Poster series for a three-night jazz festival at Freedom Park.', [['Ama Owusu', 'Copywriter']]],
  ['kofi', 'Type Matters', 'Graphic design', 'type-festival', 'indigo', '2025', 'Designer', 'Figma', 288, 'Identity for a weekend type festival in Abuja.', []],
  ['zainab', 'Kudi: budgeting app', 'UI/UX', 'budget-app', 'plum', '2026', 'Product Designer', 'Figma', 1105, 'A budgeting app for people paid weekly. Three core screens and a prototype.', [['emmanuel', 'Product Manager'], ['Tolu Ade', 'Engineer']]],
  ['daniel', 'Tides (EP cover + score)', 'Music', 'album-tides', 'rose', '2026', 'Composer', 'Ableton Live', 520, 'A four-track ambient EP recorded at the coast. Cover made with Kofi.', [['kofi', 'Cover design']]],
  ['helena', 'The Long Rains', 'Writing', 'book-cover', 'forest', '2025', 'Author', '', 377, 'A short novel about a family waiting out the rainy season. Cover designed in-house.', [['kofi', 'Cover design']]],
  ['marina', 'Golden Hour, Scene 12', 'Film & video', 'film-still', 'sunset', '2026', 'Editor & Colourist', 'DaVinci Resolve', 690, 'A frame from the final grade of a short film shot on the Lekki coast.', [['carlo', 'Cinematographer'], ['emmanuel', 'Director']]],
  ['lucia', 'Bounce: key poses', 'Animation', 'bounce-keys', 'aurora', '2026', 'Animator', 'Toon Boom Harmony', 254, 'A classic exercise, done properly: squash, stretch and timing charts.', []],
  ['lucia', 'Soft Hills', 'Illustration', 'soft-hills', 'sunset', '2025', 'Illustrator', 'Procreate', 815, 'Background painting for a children’s picture book.', [['helena', 'Writer']]],
  ['zainab', 'Night Garden', 'Illustration', 'night-garden', 'indigo', '2026', 'Illustrator', 'Affinity Designer', 433, 'Splash screen for a sleep app.', []],
  ['emmanuel', 'Blue Hour', 'Digital art', 'blue-hour', 'teal', '2025', 'Artist', 'Photoshop', 199, 'The ten minutes after sunset, from a rooftop in Wuse.', []],
  ['amara', 'Green Market', 'Painting', 'green-market', 'forest', '2026', 'Painter', 'Oil on canvas', 342, 'Plein-air study at a farm market outside Abuja.', []],
  ['daniel', 'Field Recordings, Vol. 2', 'Music', null, 'teal', '2026', 'Sound Recordist', 'Zoom F3', 141, 'Forty minutes of markets, rain and generators. No cover yet, so it uses a gradient.', [['marina', 'Mastering']]],
  ['helena', 'Six Rooms (short story)', 'Writing', null, 'plum', '2026', 'Writer', '', 96, 'A story told through six rooms of one house. Read the full text via the link.', []],
];

function run() {
  const remove = process.argv.includes('--remove');
  const userId = (h) => (db.prepare('SELECT id FROM users WHERE handle = ?').get(h) || {}).id;

  if (remove) {
    let n = 0;
    for (const [owner, title] of WORKS) {
      const id = userId(owner);
      if (id) n += db.prepare('DELETE FROM works WHERE owner_id = ? AND title = ?').run(id, title).changes;
    }
    console.log(`Removed ${n} sample work${n === 1 ? '' : 's'}.`);
    return;
  }

  const hash = hashPassword('atelier123');
  let made = 0;
  for (const [name, handle, email, title, bio, color, field] of CREATORS) {
    if (userId(handle) || db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) continue;
    db.prepare(
      `INSERT INTO users (name, handle, email, password_hash, title, bio, avatar_color, role_field) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(name, handle, email, hash, title, bio, color, field);
    made++;
  }

  const add = db.prepare(
    `INSERT INTO works (owner_id, title, kind, description, cover_url, images, link, year, role, tools, gradient, views, is_public, created_at)
     VALUES (?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, 1, datetime('now', ?))`
  );
  const credit = db.prepare('INSERT INTO work_credits (work_id, user_id, name, role) VALUES (?, ?, ?, ?)');
  let added = 0;
  // Oldest first, so the gallery's "Newest" order matches the list above.
  [...WORKS].reverse().forEach(([owner, title, kind, img, gradient, year, role, tools, views, desc, credits], i) => {
    const oid = userId(owner);
    if (!oid || db.prepare('SELECT 1 FROM works WHERE owner_id = ? AND title = ?').get(oid, title)) return;
    const link = kind === 'Writing' && !img ? 'https://example.com/six-rooms' : '';
    const wid = add.run(oid, title, kind, desc, img ? IMG(img) : '', link, year, role, tools, gradient, views, `-${WORKS.length - i} hours`).lastInsertRowid;
    for (const [who, r] of credits) {
      const cid = userId(who);
      credit.run(wid, cid || null, cid ? '' : who, r);
    }
    added++;
  });
  console.log(`Added ${added} sample works${made ? ` and ${made} creators (password: atelier123)` : ''}. Open /gallery.html to see them.`);
}

run();
