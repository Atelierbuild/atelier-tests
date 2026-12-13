// Turning push notifications on and off for a device.
const express = require('express');
const { requireAuth } = require('../auth');
const { route, httpError } = require('../helpers');
const push = require('../push');

const router = express.Router();

router.get('/push/key', (req, res) => res.json({ key: push.publicKey }));

router.get(
  '/push/status',
  requireAuth,
  route((req, res) => res.json({ devices: push.hasDevices(req.user.id) }))
);

router.post(
  '/push/subscribe',
  requireAuth,
  route((req, res) => {
    if (!push.subscribe(req.user.id, req.body.subscription, req.body.device)) throw httpError(400, 'That notification subscription isn’t valid.');
    res.json({ ok: true, devices: push.hasDevices(req.user.id) });
  })
);

router.post(
  '/push/unsubscribe',
  requireAuth,
  route((req, res) => {
    push.unsubscribe(req.user.id, req.body.endpoint);
    res.json({ ok: true, devices: push.hasDevices(req.user.id) });
  })
);

// "Send me a test": always delivered, even with Atelier open.
router.post(
  '/push/test',
  requireAuth,
  route(async (req, res) => {
    const sent = await push.sendTo(
      req.user.id,
      { kind: 'test', title: 'Notifications are on', body: 'This is how messages and calls from Atelier will reach you.', tag: 'test', url: '/settings.html#notifications' },
      { force: true, ttl: 300 }
    );
    res.json({ sent });
  })
);

module.exports = router;
