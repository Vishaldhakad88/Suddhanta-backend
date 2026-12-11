"use strict";
const webpush = require("web-push");
const { PushSubscription } = require("../models/PushSubscription");

let vapidConfigured = false;

function ensureVapidConfigured() {
  if (vapidConfigured) return true;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:suddhanta9@gmail.com";

  if (!publicKey || !privateKey) {
    return false;
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

async function deliverToSubscriptions(subs, payload) {
  if (!subs.length || !ensureVapidConfigured()) return { sent: 0 };

  const body = JSON.stringify({
    title: payload.title || "Suddhanta Dairy",
    body: payload.body || "",
    url: payload.url || "/",
    tag: payload.tag || "suddhanta-notification",
  });

  let sent = 0;
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          body
        );
        sent += 1;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await PushSubscription.deleteOne({ endpoint: sub.endpoint }).catch(() => {});
        }
      }
    })
  );

  return { sent };
}

async function sendPushToAdmins(payload) {
  const subs = await PushSubscription.find({
    role: { $in: ["SUPER_ADMIN", "PLANT_ADMIN", "SHOP_ADMIN"] },
  }).lean();
  return deliverToSubscriptions(subs, payload);
}

async function sendPushToRoles(roles, payload) {
  if (!roles || !roles.length) return { sent: 0 };
  const subs = await PushSubscription.find({ role: { $in: roles } }).lean();
  return deliverToSubscriptions(subs, payload);
}

async function sendPushToUser(userId, payload) {
  if (!userId) return { sent: 0 };
  const subs = await PushSubscription.find({ userId: String(userId) }).lean();
  return deliverToSubscriptions(subs, payload);
}

module.exports = {
  sendPushToAdmins,
  sendPushToRoles,
  sendPushToUser,
};
