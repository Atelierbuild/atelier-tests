const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { split, termsText } = require('../terms');
const {
  route,
  httpError,
  clean,
  isMember,
  getProjectOr404,
  assertMember,
  serializeTask,
  withDossierPreview,
  projectStats,
  userBrief,
  notify,
  countView,
} = require('../helpers');
const { assertCanCreateProject, assertRoomOnTeam, planOf } = require('../plans');
const planner = require('../planner');
const { limit } = require('../security');

const router = express.Router();

const PROJECT_COLORS = ['#f5b301', '#c084fc', '#38bdf8', '#34d399', '#fb7185', '#f97316'];
const GRADIENTS = ['indigo', 'crimson', 'lagoon', 'sunset', 'teal', 'plum', 'ember', 'forest'];
const DEFAULT_PHASES = ['Pre Production Phase', 'Production Phase', 'Post Production Phase'];

// Add a planned set of tasks to one phase, each due a number of days from today.
function addPlanTasks(projectId, phaseId, tasks, userId, start = new Date()) {
  let pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 n FROM tasks WHERE project_id = ?').get(projectId).n;
  const ins = db.prepare(
    `INSERT INTO tasks (project_id, phase_id, title, description, due_date, gradient, position, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const t of tasks) {
    ins.run(projectId, phaseId, t.title, t.description || '', planner.dueDate(t.day, start), GRADIENTS[pos % GRADIENTS.length], pos, userId);
    pos++;
  }
  return tasks.length;
}

function members(projectId) {
  const list = db
    .prepare(
      `SELECT u.id, u.name, u.handle, u.title, u.avatar_url, u.avatar_color, m.role, m.level, m.terms, m.spring_pct, m.spring_pay
       FROM project_members m JOIN users u ON u.id = m.user_id
       WHERE m.project_id = ? ORDER BY m.rowid`
    )
    .all(projectId);
  const sups = db.prepare('SELECT * FROM spring_supervisions WHERE project_id = ?').all(projectId);
  const brief = (id) => {
    const u = list.find((x) => x.id === id);
    return u ? { id: u.id, name: u.name, handle: u.handle } : null;
  };
  return list.map((m) => {
    const out = { ...m, spring: !!(m.terms && (m.spring_pct || m.spring_pay)) };
    const sv = sups.find((x) => x.student_id === m.id);
    if (sv) {
      const t = split({ pct: m.spring_pct, pay: m.spring_pay }, sv);
      out.supervision = { supervisor: brief(sv.supervisor_id), extra_pct: sv.extra_pct, extra_pay: sv.extra_pay, student_terms: t.student, supervisor_terms: t.supervisor };
    }
    const mine = sups.filter((x) => x.supervisor_id === m.id);
    if (mine.length) {
      out.supervising = mine.map((x) => {
        const st = list.find((y) => y.id === x.student_id);
        return { student: brief(x.student_id), terms: st ? split({ pct: st.spring_pct, pay: st.spring_pay }, x).supervisor : '' };
      });
    }
    return out;
  });
}

function projectSummary(p, userId) {
  return {
    ...p,
    notes: JSON.parse(p.notes || '[]'),
    methodology: JSON.parse(p.methodology || '[]'),
    is_public: !!p.is_public,
    owner: userBrief(p.owner_id),
    stats: projectStats(p.id),
    members: members(p.id).slice(0, 5),
    is_member: isMember(p.id, userId),
    saved: userId
      ? !!db.prepare('SELECT 1 FROM gallery_saves WHERE user_id = ? AND project_id = ?').get(userId, p.id)
      : false,
  };
}

// ---- Projects ----
router.get(
  '/projects',
  requireAuth,
  route((req, res) => {
    const rows = db
      .prepare(
        `SELECT DISTINCT p.* FROM projects p
         LEFT JOIN project_members m ON m.project_id = p.id
         WHERE p.owner_id = ? OR m.user_id = ?
         ORDER BY p.id`
      )
      .all(req.user.id, req.user.id);
    res.json({ projects: rows.map((p) => projectSummary(p, req.user.id)) });
  })
);

router.post(
  '/projects',
  requireAuth,
  route((req, res) => {
    const name = clean(req.body.name, 80);
    if (!name) throw httpError(400, 'Give your project a name.');
    assertCanCreateProject(req.user);
    const count = db.prepare('SELECT COUNT(*) c FROM projects WHERE owner_id = ?').get(req.user.id).c;
    const color = PROJECT_COLORS[count % PROJECT_COLORS.length];
    const gradient = GRADIENTS[count % GRADIENTS.length];

    const create = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO projects (owner_id, name, type, category, description, logline, team_name, color, gradient, year, is_public)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.user.id,
          name,
          clean(req.body.type, 80),
          clean(req.body.category, 40) || 'Film',
          clean(req.body.description, 2000),
          clean(req.body.description, 200),
          clean(req.body.team_name, 80) || `Team ${name.replace(/^project\s+/i, '')}`,
          color,
          gradient,
          String(new Date().getFullYear()),
          req.body.is_public ? 1 : 0
        );
      const pid = info.lastInsertRowid;
      db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(
        pid,
        req.user.id,
        'Team Lead'
      );
      // Phases chosen in the wizard (renamed, removed or added), or the film defaults.
      const chosen = Array.isArray(req.body.phases) ? req.body.phases.map((x) => clean(x, 80)).filter(Boolean).slice(0, 12) : [];
      const phaseIds = (Array.isArray(req.body.phases) ? chosen : DEFAULT_PHASES).map(
        (ph, i) => db.prepare('INSERT INTO phases (project_id, name, position) VALUES (?, ?, ?)').run(pid, ph, i).lastInsertRowid
      );
      // Tasks from a planned timeline: plan[i] holds the tasks for the i-th phase above.
      if (Array.isArray(req.body.plan)) {
        req.body.plan.slice(0, phaseIds.length).forEach((tasks, i) => {
          const planned = planner.sanitizePlan([{ name: 'x', tasks }])[0];
          if (planned) addPlanTasks(pid, phaseIds[i], planned.tasks, req.user.id);
        });
      }
      const mood = Array.isArray(req.body.moodboard) ? req.body.moodboard.slice(0, 5) : [];
      mood.forEach((m, i) =>
        db
          .prepare('INSERT INTO moodboard_items (project_id, label, url, position) VALUES (?, ?, ?, ?)')
          .run(pid, clean(m.label, 40), clean(m.url, 500), i)
      );
      const room = planOf(req.user).members - 1; // the lead is already on the team
      const invites = Array.isArray(req.body.invites) ? req.body.invites.slice(0, Math.max(0, Math.min(20, room))) : [];
      const invited = [];
      for (const email of invites) {
        const u = db.prepare('SELECT * FROM users WHERE email = ?').get(clean(email, 160).toLowerCase());
        if (u && u.id !== req.user.id) {
          db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(
            pid,
            u.id,
            'Member'
          );
          notify(u.id, `${req.user.name} added you to ${name}`, `/project.html?id=${pid}`);
          invited.push(u.email);
        }
      }
      // A project conversation for the team.
      const conv = db
        .prepare('INSERT INTO conversations (title, project_id) VALUES (?, ?)')
        .run(`Team ${name.replace(/^project\s+/i, '')}`, pid);
      for (const m of db.prepare('SELECT user_id FROM project_members WHERE project_id = ?').all(pid)) {
        db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(
          conv.lastInsertRowid,
          m.user_id
        );
      }
      return { pid, invited };
    });

    const { pid, invited } = create();
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(pid);
    const notFound = invites(req.body.invites).filter((e) => !invited.includes(e));
    res.status(201).json({ project: projectSummary(p, req.user.id), invites_not_found: notFound });
  })
);

function invites(list) {
  return Array.isArray(list) ? list.map((e) => clean(e, 160).toLowerCase()).filter(Boolean) : [];
}

router.get(
  '/projects/:id',
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    const uid = req.user && req.user.id;
    if (!p.is_public && !isMember(p.id, uid)) throw httpError(403, 'This project is private.');
    const member = isMember(p.id, uid);
    countView('projects', p.id, req, member);
    const phases = db.prepare('SELECT * FROM phases WHERE project_id = ? ORDER BY position, id').all(p.id);
    // Visitors only see tasks when the lead has opened the showcase, and then only
    // finished ones (no briefs). Dossiers always stay private.
    const tasks = db
      .prepare('SELECT * FROM tasks WHERE project_id = ? ORDER BY position, id')
      .all(p.id)
      .filter((t) => member || (p.showcase_tasks && t.status === 'done'))
      .map((t) => (member ? t : { ...t, description: '' }))
      .map(serializeTask)
      // Canvas thumbnails only for people on the project; visitors see the cover.
      .map((t) => (isMember(p.id, uid) ? withDossierPreview(t) : t));
    res.json({
      project: { ...projectSummary(p, uid), members: members(p.id) },
      phases: phases.map((ph) => ({ ...ph, tasks: tasks.filter((t) => t.phase_id === ph.id) })),
      unphased: tasks.filter((t) => !t.phase_id),
      roles: db.prepare('SELECT * FROM open_roles WHERE project_id = ?').all(p.id).map(roleOut),
      moodboard: db.prepare('SELECT * FROM moodboard_items WHERE project_id = ? ORDER BY position').all(p.id),
    });
  })
);

router.patch(
  '/projects/:id',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const text = ['name', 'type', 'category', 'description', 'logline', 'team_name', 'cover_url', 'gradient', 'color', 'year'];
    const updates = {};
    for (const f of text) if (req.body[f] !== undefined) updates[f] = clean(req.body[f], 2000);
    if (req.body.is_public !== undefined) updates.is_public = req.body.is_public ? 1 : 0;
    // Only the project lead decides when it's finished and whether visitors see the tasks.
    for (const f of ['finished', 'showcase_tasks']) {
      if (req.body[f] === undefined) continue;
      if (p.owner_id !== req.user.id) throw httpError(403, 'Only the project lead can change this.');
      updates[f] = req.body[f] ? 1 : 0;
    }
    if (req.body.duration_days !== undefined) updates.duration_days = parseInt(req.body.duration_days, 10) || 0;
    if (req.body.notes !== undefined) updates.notes = JSON.stringify(req.body.notes);
    if (req.body.methodology !== undefined) updates.methodology = JSON.stringify(req.body.methodology);
    if (updates.name === '') throw httpError(400, 'Project name cannot be empty.');
    const keys = Object.keys(updates);
    if (keys.length) {
      db.prepare(`UPDATE projects SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({
        ...updates,
        id: p.id,
      });
    }
    res.json({ project: projectSummary(getProjectOr404(p.id), req.user.id) });
  })
);

router.delete(
  '/projects/:id',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    if (p.owner_id !== req.user.id) throw httpError(403, 'Only the project owner can delete it.');
    db.prepare('DELETE FROM projects WHERE id = ?').run(p.id);
    res.json({ ok: true });
  })
);

// ---- Planning a timeline ----
// A suggested plan to preview (nothing is saved).
router.post(
  '/plan/draft',
  requireAuth,
  limit('plan', 20, 60 * 60 * 1000, null, 'That’s a lot of plans in a short time. Try again in a little while.'),
  route(async (req, res) => {
    res.json(await planner.draftPlan(req.body || {}));
  })
);

// Add a (possibly edited) plan to an existing project: phases are matched by name or created.
router.post(
  '/projects/:id/plan',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const plan = planner.sanitizePlan(req.body.phases);
    if (!plan.length) throw httpError(400, 'There are no tasks in that plan.');
    const added = db.transaction(() => {
      const existing = db.prepare('SELECT id, name FROM phases WHERE project_id = ? ORDER BY position, id').all(p.id);
      let pos = existing.length;
      let n = 0;
      for (const ph of plan) {
        let row = existing.find((e) => e.name.trim().toLowerCase() === ph.name.trim().toLowerCase());
        if (!row) {
          const id = db.prepare('INSERT INTO phases (project_id, name, position) VALUES (?, ?, ?)').run(p.id, ph.name, pos++).lastInsertRowid;
          row = { id, name: ph.name };
          existing.push(row);
        }
        n += addPlanTasks(p.id, row.id, ph.tasks, req.user.id);
      }
      return n;
    })();
    res.status(201).json({ added });
  })
);

// ---- Phases ----
router.post(
  '/projects/:id/phases',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const name = clean(req.body.name, 80);
    if (!name) throw httpError(400, 'Name the phase.');
    const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 n FROM phases WHERE project_id = ?').get(p.id).n;
    const info = db.prepare('INSERT INTO phases (project_id, name, position) VALUES (?, ?, ?)').run(p.id, name, pos);
    res.status(201).json({ phase: db.prepare('SELECT * FROM phases WHERE id = ?').get(info.lastInsertRowid) });
  })
);

router.patch(
  '/phases/:id',
  requireAuth,
  route((req, res) => {
    const ph = db.prepare('SELECT * FROM phases WHERE id = ?').get(req.params.id);
    if (!ph) throw httpError(404, 'Phase not found.');
    assertMember(ph.project_id, req.user);
    // Move earlier/later: swap places with the neighbouring phase.
    if (req.body.move === 'up' || req.body.move === 'down') {
      const list = db.prepare('SELECT id FROM phases WHERE project_id = ? ORDER BY position, id').all(ph.project_id).map((x) => x.id);
      const i = list.indexOf(ph.id);
      const j = req.body.move === 'up' ? i - 1 : i + 1;
      if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
      list.forEach((id, k) => db.prepare('UPDATE phases SET position = ? WHERE id = ?').run(k, id));
      return res.json({ ok: true });
    }
    const name = clean(req.body.name, 80);
    if (!name) throw httpError(400, 'Name the phase.');
    db.prepare('UPDATE phases SET name = ? WHERE id = ?').run(name, ph.id);
    res.json({ phase: { ...ph, name } });
  })
);

router.delete(
  '/phases/:id',
  requireAuth,
  route((req, res) => {
    const ph = db.prepare('SELECT * FROM phases WHERE id = ?').get(req.params.id);
    if (!ph) throw httpError(404, 'Phase not found.');
    assertMember(ph.project_id, req.user);
    db.prepare('DELETE FROM phases WHERE id = ?').run(ph.id);
    res.json({ ok: true });
  })
);

// ---- Members ----
router.post(
  '/projects/:id/members',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const q = clean(req.body.email || req.body.handle, 160).toLowerCase().replace(/^@/, '');
    const u = db.prepare('SELECT * FROM users WHERE email = ? OR handle = ?').get(q, q);
    if (!u) throw httpError(404, 'No Atelier user with that email or handle yet.');
    if (!isMember(p.id, u.id)) assertRoomOnTeam(p.id);
    db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(
      p.id,
      u.id,
      clean(req.body.role, 60) || 'Member'
    );
    const conv = db.prepare('SELECT id FROM conversations WHERE project_id = ?').get(p.id);
    if (conv) {
      db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conv.id, u.id);
    }
    if (u.id !== req.user.id) notify(u.id, `${req.user.name} added you to ${p.name}`, `/project.html?id=${p.id}`);
    res.status(201).json({ members: members(p.id) });
  })
);

// Set a member's role title (e.g. "UI Designer"): the lead for anyone, members for themselves.
router.patch(
  '/projects/:id/members/:userId',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const target = Number(req.params.userId);
    if (p.owner_id !== req.user.id && target !== req.user.id) throw httpError(403, 'Only the project lead can change other people’s roles.');
    if (req.body.role !== undefined) {
      const role = clean(req.body.role, 60);
      if (!role) throw httpError(400, 'Add a role, e.g. UI Designer.');
      db.prepare('UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?').run(role, p.id, target);
    }
    if (req.body.level !== undefined) {
      const level = LEVELS.includes(req.body.level) ? req.body.level : '';
      db.prepare('UPDATE project_members SET level = ? WHERE project_id = ? AND user_id = ?').run(level, p.id, target);
    }
    res.json({ members: members(p.id) });
  })
);

// Credits for a finished project: everyone on it, their role and the tasks they completed.
router.get(
  '/projects/:id/credits',
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    const uid = req.user && req.user.id;
    const member = isMember(p.id, uid);
    if (!p.is_public && !member) throw httpError(403, 'This project is private.');
    const people = members(p.id).map((m) => {
      const done = db
        .prepare(
          `SELECT t.id, t.title, t.updated_at, t.gradient, t.cover_url, ph.name AS phase FROM tasks t
           JOIN task_assignees a ON a.task_id = t.id LEFT JOIN phases ph ON ph.id = t.phase_id
           WHERE t.project_id = ? AND a.user_id = ? AND t.status = 'done' ORDER BY ph.position, t.position`
        )
        .all(p.id, m.id);
      return { ...m, is_lead: m.id === p.owner_id, tasks_done: done.length, tasks: member || p.showcase_tasks ? done : [] };
    });
    res.json({ showcase: !!p.showcase_tasks || member, people });
  })
);

router.delete(
  '/projects/:id/members/:userId',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    if (Number(req.params.userId) === p.owner_id) throw httpError(400, 'The owner can’t be removed.');
    const uid = Number(req.params.userId);
    // Leaving ends any supervision they were part of; a supervised hire gets their full terms back.
    for (const sv of db.prepare('SELECT * FROM spring_supervisions WHERE project_id = ? AND supervisor_id = ?').all(p.id, uid)) {
      const st = db.prepare('SELECT * FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, sv.student_id);
      if (st) db.prepare('UPDATE project_members SET terms = ? WHERE project_id = ? AND user_id = ?').run(termsText(st.spring_pct, st.spring_pay), p.id, sv.student_id);
    }
    db.prepare('DELETE FROM spring_supervisions WHERE project_id = ? AND (student_id = ? OR supervisor_id = ?)').run(p.id, uid, uid);
    db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(p.id, uid);
    res.json({ members: members(p.id) });
  })
);

// ---- Open roles ----
const LEVELS = ['beginner', 'intermediate', 'expert'];
const MIN_SHARE = 2;
function roleOut(r) {
  const terms = [r.share_pct ? `${r.share_pct}% share` : '', r.pay].filter(Boolean).join(' + ');
  return { ...r, spring: r.spring !== 0, level: r.level || 'beginner', terms: terms || r.share || 'Terms to be agreed' };
}
router.post(
  '/projects/:id/roles',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const title = clean(req.body.title, 80);
    if (!title) throw httpError(400, 'Name the role.');
    const level = LEVELS.includes(req.body.level) ? req.body.level : 'beginner';
    const pct = Math.round(Number(String(req.body.share_pct ?? req.body.share ?? '').replace(/[%\s]/g, '').replace(',', '.')) * 10) / 10 || 0;
    const description = clean(req.body.description, 1500);
    const pay = clean(req.body.pay, 40);
    // Anyone can join through Spring without being turned down, so every role has to
    // pay something: at least a 2% share, or money.
    if (!pay && pct < MIN_SHARE) throw httpError(400, `Offer at least a ${MIN_SHARE}% share, or a payment, for this role.`);
    if (pct > 100) throw httpError(400, 'A share can’t be more than 100%.');
    // Only the project lead decides whether a role is open to Spring learners.
    const spring = p.owner_id === req.user.id ? (req.body.spring === false || req.body.spring === 0 ? 0 : 1) : 0;
    const info = db
      .prepare('INSERT INTO open_roles (project_id, title, share, share_pct, pay, level, spring, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, title, pct ? `${pct}%` : '', pct, pay, level, spring, description);
    res.status(201).json({ role: roleOut(db.prepare('SELECT * FROM open_roles WHERE id = ?').get(info.lastInsertRowid)) });
  })
);

// The lead opens or closes a role to Spring learners.
router.patch(
  '/roles/:id',
  requireAuth,
  route((req, res) => {
    const r = db.prepare('SELECT * FROM open_roles WHERE id = ?').get(req.params.id);
    if (!r) throw httpError(404, 'Role not found.');
    const p = getProjectOr404(r.project_id);
    const leadOnly = req.body.spring !== undefined || req.body.level !== undefined;
    if (leadOnly && p.owner_id !== req.user.id) throw httpError(403, 'Only the project lead can change this.');
    if (req.body.description !== undefined) {
      assertMember(r.project_id, req.user);
      db.prepare('UPDATE open_roles SET description = ? WHERE id = ?').run(clean(req.body.description, 1500), r.id);
    }
    if (req.body.spring !== undefined) db.prepare('UPDATE open_roles SET spring = ? WHERE id = ?').run(req.body.spring ? 1 : 0, r.id);
    if (req.body.level !== undefined && LEVELS.includes(req.body.level)) db.prepare('UPDATE open_roles SET level = ? WHERE id = ?').run(req.body.level, r.id);
    res.json({ role: roleOut(db.prepare('SELECT * FROM open_roles WHERE id = ?').get(r.id)) });
  })
);

// ---- Supervisors for Spring hires ----
// The lead can put a supervisor on a Spring hire who needs support. The hire keeps half of
// what the role offered; the supervisor gets the other half as a flat fee, plus any
// supervision fee the lead adds.
router.post(
  '/projects/:id/members/:userId/supervisor',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    if (p.owner_id !== req.user.id) throw httpError(403, 'Only the project lead can add a supervisor.');
    const sid = Number(req.params.userId);
    const st = db.prepare('SELECT * FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, sid);
    if (!st) throw httpError(404, 'That person isn’t on this project.');
    if (!st.spring_pct && !st.spring_pay) throw httpError(400, 'Supervisors are for people who joined through Spring.');
    const who = String(req.body.supervisor || '').trim().replace(/^@/, '');
    const sup = db.prepare('SELECT * FROM users WHERE handle = ? OR email = ? OR id = ?').get(who, who, Number(who) || -1);
    if (!sup) throw httpError(404, 'No one on Atelier with that handle.');
    if (sup.id === sid) throw httpError(400, 'Someone can’t supervise themselves.');
    const extraPct = Math.max(0, Math.round(Number(String(req.body.extra_pct ?? '').replace(',', '.')) * 10) / 10 || 0);
    const extraPay = clean(req.body.extra_pay, 40);
    if (extraPct > 100) throw httpError(400, 'A share can’t be more than 100%.');
    db.prepare(
      `INSERT INTO spring_supervisions (project_id, student_id, supervisor_id, extra_pct, extra_pay) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(project_id, student_id) DO UPDATE SET supervisor_id = excluded.supervisor_id, extra_pct = excluded.extra_pct, extra_pay = excluded.extra_pay`
    ).run(p.id, sid, sup.id, extraPct, extraPay);
    const t = split({ pct: st.spring_pct, pay: st.spring_pay }, { extra_pct: extraPct, extra_pay: extraPay });
    db.prepare('UPDATE project_members SET terms = ? WHERE project_id = ? AND user_id = ?').run(`${t.student} (supervised)`, p.id, sid);
    if (!db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, sup.id)) {
      assertRoomOnTeam(p.id);
      db.prepare("INSERT INTO project_members (project_id, user_id, role, level) VALUES (?, ?, ?, 'expert')").run(p.id, sup.id, `Supervisor · ${st.role}`);
      const conv = db.prepare('SELECT id FROM conversations WHERE project_id = ?').get(p.id);
      if (conv) db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conv.id, sup.id);
    }
    const student = db.prepare('SELECT name FROM users WHERE id = ?').get(sid);
    notify(sup.id, `${req.user.name} asked you to supervise ${student.name} on ${p.name} (${t.supervisor})`, `/project.html?id=${p.id}&tab=team`);
    notify(sid, `${sup.name} will supervise your work on ${p.name}. Your pay is now ${t.student}.`, `/project.html?id=${p.id}&tab=team`);
    res.json({ members: members(p.id) });
  })
);

router.delete(
  '/projects/:id/members/:userId/supervisor',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    if (p.owner_id !== req.user.id) throw httpError(403, 'Only the project lead can end a supervision.');
    const sid = Number(req.params.userId);
    const st = db.prepare('SELECT * FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, sid);
    db.prepare('DELETE FROM spring_supervisions WHERE project_id = ? AND student_id = ?').run(p.id, sid);
    if (st) db.prepare('UPDATE project_members SET terms = ? WHERE project_id = ? AND user_id = ?').run(termsText(st.spring_pct, st.spring_pay), p.id, sid);
    res.json({ members: members(p.id) });
  })
);

router.delete(
  '/roles/:id',
  requireAuth,
  route((req, res) => {
    const r = db.prepare('SELECT * FROM open_roles WHERE id = ?').get(req.params.id);
    if (!r) throw httpError(404, 'Role not found.');
    assertMember(r.project_id, req.user);
    db.prepare('DELETE FROM open_roles WHERE id = ?').run(r.id);
    res.json({ ok: true });
  })
);

router.post(
  '/roles/:id/apply',
  requireAuth,
  route((req, res) => {
    const r = db.prepare('SELECT * FROM open_roles WHERE id = ?').get(req.params.id);
    if (!r) throw httpError(404, 'Role not found.');
    const p = getProjectOr404(r.project_id);
    db.prepare('INSERT OR IGNORE INTO role_applications (role_id, user_id, message) VALUES (?, ?, ?)').run(
      r.id,
      req.user.id,
      clean(req.body.message, 1000)
    );
    notify(p.owner_id, `${req.user.name} applied for ${r.title} on ${p.name}`, `/profile.html?u=${req.user.handle}`);
    res.json({ ok: true });
  })
);

// ---- Mood board ----
router.post(
  '/projects/:id/moodboard',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 n FROM moodboard_items WHERE project_id = ?').get(p.id).n;
    const info = db
      .prepare('INSERT INTO moodboard_items (project_id, label, url, gradient, position) VALUES (?, ?, ?, ?, ?)')
      .run(p.id, clean(req.body.label, 40), clean(req.body.url, 500), clean(req.body.gradient, 20), pos);
    res.status(201).json({ item: db.prepare('SELECT * FROM moodboard_items WHERE id = ?').get(info.lastInsertRowid) });
  })
);

router.delete(
  '/moodboard/:id',
  requireAuth,
  route((req, res) => {
    const m = db.prepare('SELECT * FROM moodboard_items WHERE id = ?').get(req.params.id);
    if (!m) throw httpError(404, 'Item not found.');
    assertMember(m.project_id, req.user);
    db.prepare('DELETE FROM moodboard_items WHERE id = ?').run(m.id);
    res.json({ ok: true });
  })
);

// ---- Discovery (public projects) ----
router.get(
  '/discover',
  route((req, res) => {
    const cat = clean(req.query.category, 40);
    const q = clean(req.query.q, 80);
    let sql = 'SELECT * FROM projects WHERE is_public = 1';
    const args = [];
    if (cat && cat !== 'all') {
      sql += ' AND category = ?';
      args.push(cat);
    }
    if (q) {
      sql += ' AND (name LIKE ? OR team_name LIKE ? OR type LIKE ?)';
      args.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY created_at DESC, id DESC';
    const rows = db.prepare(sql).all(...args);
    const uid = req.user && req.user.id;
    res.json({
      projects: rows.map((p) => ({
        ...projectSummary(p, uid),
        roles: db.prepare('SELECT * FROM open_roles WHERE project_id = ?').all(p.id).map(roleOut),
      })),
    });
  })
);

router.post(
  '/projects/:id/save',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    const exists = db.prepare('SELECT 1 FROM gallery_saves WHERE user_id = ? AND project_id = ?').get(req.user.id, p.id);
    if (exists) db.prepare('DELETE FROM gallery_saves WHERE user_id = ? AND project_id = ?').run(req.user.id, p.id);
    else db.prepare('INSERT INTO gallery_saves (user_id, project_id) VALUES (?, ?)').run(req.user.id, p.id);
    res.json({ saved: !exists });
  })
);

module.exports = router;
module.exports.roleOut = roleOut;
module.exports.LEVELS = LEVELS;
module.exports.MIN_SHARE = MIN_SHARE;
