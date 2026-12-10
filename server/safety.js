// Keeping strangers from spamming people with messages and calls.
//
// - People you already know (you work on a project together, you added them to your network,
//   or you've chatted before) can message you straight away.
// - Anyone else's first message lands in your Requests. They can send a few text messages, no
//   photos, voice notes or calls, until you accept. You can accept, delete or block.
// - Blocking works both ways: neither of you can message or call the other.
// - Settings let you turn off requests from strangers and choose who can call you.
const db = require('./db');
const { httpError } = require('./helpers');

const REQUEST_MESSAGE_LIMIT = 3; // texts a stranger can send before you accept
const NEW_REQUESTS_PER_DAY = 15; // new chats with strangers one person can start in a day

function isBlocked(a, b) {
  return !!db.prepare('SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)').get(a, b, b, a);
}
function iBlocked(me, other) {
  return !!db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(me, other);
}

// People who work on a project together (as lead or member).
function shareProject(a, b) {
  return !!db
    .prepare(
      `SELECT 1 FROM (
         SELECT id pid FROM projects WHERE owner_id = @a UNION SELECT project_id FROM project_members WHERE user_id = @a
       ) x JOIN (
         SELECT id pid FROM projects WHERE owner_id = @b UNION SELECT project_id FROM project_members WHERE user_id = @b
       ) y ON x.pid = y.pid LIMIT 1`
    )
    .get({ a, b });
}

// Does `owner` know `other` well enough that `other` can message them without a request?
function knows(owner, other) {
  if (shareProject(owner, other)) return true;
  // owner added other to their network
  if (db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(owner, other)) return true;
  // an accepted chat already exists (direct or group, not a pending request)
  return !!db
    .prepare(
      `SELECT 1 FROM conversations c
       JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
       JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
       WHERE COALESCE(c.status, '') = '' LIMIT 1`
    )
    .get(owner, other);
}

function policy(uid) {
  return db.prepare('SELECT dm_policy, call_policy FROM users WHERE id = ?').get(uid) || { dm_policy: 'requests', call_policy: 'chats' };
}

// Starting a direct chat with someone. Returns the status the new chat should have ('' or 'request').
function statusForNewChat(from, to) {
  if (isBlocked(from, to)) throw httpError(403, 'You can’t message this person.');
  if (knows(to, from)) return '';
  if (policy(to).dm_policy === 'connections') {
    throw httpError(403, 'This person only takes messages from people they work with.');
  }
  const today = db
    .prepare(
      `SELECT COUNT(*) c FROM conversations WHERE created_by = ? AND status IN ('request', 'declined') AND created_at > datetime('now', '-1 day')`
    )
    .get(from).c;
  if (today >= NEW_REQUESTS_PER_DAY) throw httpError(429, 'You’ve sent a lot of message requests today. Try again tomorrow.');
  return 'request';
}

// Can `uid` post this message in conversation `c`?
function assertCanSend(c, uid, kind) {
  const others = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id != ?').all(c.id, uid);
  if (!c.project_id && others.length === 1 && isBlocked(uid, others[0].user_id)) {
    throw httpError(403, iBlocked(uid, others[0].user_id) ? 'You blocked this person. Unblock them to send messages.' : 'You can’t message this person.');
  }
  if (c.status === 'request' || c.status === 'declined') {
    if (c.requested_to === uid) return 'accept'; // replying accepts the request
    if (kind !== 'text') throw httpError(403, 'You can send photos and voice notes once they accept your message request.');
    const sent = db.prepare('SELECT COUNT(*) c FROM messages WHERE conversation_id = ? AND user_id = ?').get(c.id, uid).c;
    if (sent >= REQUEST_MESSAGE_LIMIT) {
      throw httpError(403, `You can send up to ${REQUEST_MESSAGE_LIMIT} messages until they accept your request.`);
    }
  }
  return 'ok';
}

// Can `uid` start a call in conversation `c`? Returns the members who should ring.
function assertCanCall(c, uid) {
  if (c.status === 'request' || c.status === 'declined') throw httpError(403, 'You can call once they accept your message request.');
  if (c.kind === 'announcements') throw httpError(403, 'Calls aren’t available in Announcements.');
  const others = db
    .prepare('SELECT u.id, u.call_policy FROM conversation_members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ? AND m.user_id != ?')
    .all(c.id, uid);
  if (!others.length) throw httpError(400, 'There’s no one else in this chat to call.');
  const reachable = others.filter((o) => {
    if (isBlocked(uid, o.id)) return false;
    if (o.call_policy === 'off') return false;
    if (o.call_policy === 'connections') return shareProject(o.id, uid) || !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(o.id, uid);
    return true;
  });
  if (!reachable.length) throw httpError(403, others.length === 1 ? 'This person isn’t taking calls from you right now.' : 'No one here is taking calls right now.');
  return reachable.map((o) => o.id);
}

module.exports = { isBlocked, iBlocked, knows, shareProject, statusForNewChat, assertCanSend, assertCanCall, REQUEST_MESSAGE_LIMIT };
