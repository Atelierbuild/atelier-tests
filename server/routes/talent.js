// Asking people to join your project, and their answer.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { route, httpError, clean, userBrief, notify, isMember } = require('../helpers');
const { myOpenRoles } = require('../talent');
const { termsText } = require('../terms');
const { assertRoomOnTeam } = require('../plans');

const router = express.Router();

const LEVELS = ['beginner', 'intermediate', 'expert'];

function inviteOut(i) {
  const p = db.prepare('SELECT id, name, logline, category, gradient, cover_url, team_name, color FROM projects WHERE id = ?').get(i.project_id);
  const r = i.role_id ? db.prepare('SELECT id, title, description, level, share_pct, pay, share FROM open_roles WHERE id = ?').get(i.role_id) : null;
  return {
    id: i.id,
    status: i.status,
    created_at: i.created_at,
    message: i.message,
    role_title: (r && r.title) || i.role_title || 'Member',
    role: r
      ? { id: r.id, title: r.title, description: r.description || '', level: r.level || '', terms: termsText(r.share_pct || 0, r.pay) || r.share || '' }
      : null,
    project: p,
    from: userBrief(i.from_user),
    to: userBrief(i.to_user),
  };
}

// What you can invite people to: projects you lead and their open roles. Also your own city/country
// (the gallery's "near me" filters need them).
router.get(
  '/talent/mine',
  requireAuth,
  route((req, res) => {
    const projects = db
      .prepare('SELECT id, name, gradient FROM projects WHERE owner_id = ? AND finished = 0 ORDER BY created_at DESC')
      .all(req.user.id);
    const me = db.prepare('SELECT city, country FROM users WHERE id = ?').get(req.user.id);
    res.json({ projects, roles: myOpenRoles(req.user.id), city: me.city || '', country: me.country || '' });
  })
);

// Ask someone to join a project you lead, optionally for one of its open roles.
router.post(
  '/projects/:id/invites',
  requireAuth,
  route((req, res) => {
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    if (!p) throw httpError(404, 'Project not found.');
    if (p.owner_id !== req.user.id) throw httpError(403, 'Only the project lead can invite people to join.');
    const to = db.prepare('SELECT * FROM users WHERE id = ? OR handle = ?').get(Number(req.body.user_id) || -1, clean(req.body.handle, 60).replace(/^@/, ''));
    if (!to) throw httpError(404, 'We couldn’t find that person.');
    if (to.id === req.user.id) throw httpError(400, 'You’re already on your own project.');
    if (isMember(p.id, to.id)) throw httpError(400, `${to.name} is already on ${p.name}.`);
    let roleId = null;
    let roleTitle = clean(req.body.role_title, 60);
    if (req.body.role_id) {
      const r = db.prepare('SELECT * FROM open_roles WHERE id = ? AND project_id = ?').get(req.body.role_id, p.id);
      if (!r) throw httpError(400, 'That role isn’t open on this project.');
      roleId = r.id;
      roleTitle = r.title;
    }
    assertRoomOnTeam(p.id);
    const pending = db.prepare("SELECT id FROM project_invites WHERE project_id = ? AND to_user = ? AND status = 'pending'").get(p.id, to.id);
    if (pending) throw httpError(400, `You’ve already asked ${to.name} to join ${p.name}. They haven’t answered yet.`);
    const id = db
      .prepare('INSERT INTO project_invites (project_id, role_id, role_title, from_user, to_user, message) VALUES (?, ?, ?, ?, ?, ?)')
      .run(p.id, roleId, roleTitle || 'Member', req.user.id, to.id, clean(req.body.message, 1000)).lastInsertRowid;
    notify(to.id, `${req.user.name} asked you to join ${p.name}${roleTitle ? ` as ${roleTitle}` : ''}`, `/invite.html?id=${id}`);
    res.status(201).json({ invite: inviteOut(db.prepare('SELECT * FROM project_invites WHERE id = ?').get(id)) });
  })
);

// Invites waiting for an answer: the ones you've received, or (for a project lead) the ones a project has sent.
router.get(
  '/invites',
  requireAuth,
  route((req, res) => {
    const rows = req.query.project
      ? db
          .prepare(
            `SELECT i.* FROM project_invites i JOIN projects p ON p.id = i.project_id
             WHERE i.project_id = ? AND p.owner_id = ? AND i.status = 'pending' ORDER BY i.id DESC`
          )
          .all(req.query.project, req.user.id)
      : db.prepare("SELECT * FROM project_invites WHERE to_user = ? AND status = 'pending' ORDER BY id DESC").all(req.user.id);
    res.json({ invites: rows.map(inviteOut) });
  })
);

function ownInvite(id, user) {
  const i = db.prepare('SELECT * FROM project_invites WHERE id = ?').get(id);
  if (!i || (i.to_user !== user.id && i.from_user !== user.id)) throw httpError(404, 'This invitation doesn’t exist or isn’t for you.');
  return i;
}

router.get(
  '/invites/:id',
  requireAuth,
  route((req, res) => res.json({ invite: inviteOut(ownInvite(req.params.id, req.user)), me: req.user.id }))
);

router.post(
  '/invites/:id/accept',
  requireAuth,
  route((req, res) => {
    const i = ownInvite(req.params.id, req.user);
    if (i.to_user !== req.user.id) throw httpError(403, 'Only the person invited can accept.');
    if (i.status !== 'pending') throw httpError(400, `You’ve already ${i.status} this invitation.`);
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(i.project_id);
    const r = i.role_id ? db.prepare('SELECT * FROM open_roles WHERE id = ?').get(i.role_id) : null;
    if (!isMember(p.id, req.user.id)) assertRoomOnTeam(p.id);
    const terms = r ? termsText(r.share_pct || 0, r.pay) || r.share || '' : '';
    const level = r && LEVELS.includes(r.level) ? r.level : '';
    db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, role, level, terms) VALUES (?, ?, ?, ?, ?)').run(
      p.id,
      req.user.id,
      (r && r.title) || i.role_title || 'Member',
      level,
      terms
    );
    const conv = db.prepare('SELECT id FROM conversations WHERE project_id = ?').get(p.id);
    if (conv) db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conv.id, req.user.id);
    db.prepare("UPDATE project_invites SET status = 'accepted', answered_at = datetime('now') WHERE id = ?").run(i.id);
    notify(i.from_user, `${req.user.name} accepted your invitation and joined ${p.name}`, `/project.html?id=${p.id}&tab=team`);
    res.json({ project_id: p.id });
  })
);

router.post(
  '/invites/:id/decline',
  requireAuth,
  route((req, res) => {
    const i = ownInvite(req.params.id, req.user);
    if (i.status !== 'pending') throw httpError(400, 'This invitation has already been answered.');
    const p = db.prepare('SELECT name FROM projects WHERE id = ?').get(i.project_id);
    if (i.to_user === req.user.id) {
      db.prepare("UPDATE project_invites SET status = 'declined', answered_at = datetime('now') WHERE id = ?").run(i.id);
      notify(i.from_user, `${req.user.name} declined your invitation to ${p.name}`, `/profile.html?u=${req.user.handle}`);
    } else {
      // The lead withdrawing their own invite.
      db.prepare("UPDATE project_invites SET status = 'withdrawn', answered_at = datetime('now') WHERE id = ?").run(i.id);
    }
    res.json({ ok: true });
  })
);

module.exports = router;
