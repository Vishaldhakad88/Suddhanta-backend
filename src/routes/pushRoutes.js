"use strict";
const { Router } = require("express");
const { authenticate } = require("../middleware/auth");
const { PushSubscription } = require("../models/PushSubscription");
const { sendPushToUser } = require("../services/pushService");

const router = Router();

router.get("/vapid-public-key", (_req, res) => {
  const publicKey = process.env.VAPID_PUBLIC_KEY || "";
  if (!publicKey) {
    return res.status(503).json({
      success: false,
      message: "Push notifications are not configured on server.",
    });
  }
  return res.json({ success: true, publicKey });
});

router.post("/subscribe", authenticate, async (req, res) => {
  try {
    const { subscription } = req.body || {};
    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return res.status(400).json({ success: false, message: "Invalid push subscription object." });
    }

    await PushSubscription.findOneAndUpdate(
      { endpoint: subscription.endpoint },
      {
        userId: String(req.user.id),
        role: req.user.role,
        endpoint: subscription.endpoint,
        keys: {
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
        },
      },
      { upsert: true, new: true }
    );

    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/unsubscribe", authenticate, async (req, res) => {
  try {
    const { endpoint } = req.body || {};
    if (endpoint) {
      await PushSubscription.deleteOne({ endpoint, userId: String(req.user.id) });
    }
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/test", authenticate, async (req, res) => {
  try {
    const result = await sendPushToUser(req.user.id, {
      title: "Suddhanta Dairy",
      body: "Push notifications are active on this device!",
      url: "/",
      tag: "suddhanta-test",
    });
    return res.json({ success: true, sent: result.sent });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
