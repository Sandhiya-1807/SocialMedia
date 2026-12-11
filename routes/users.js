const express = require('express');
const db = require('../db/database');
const { requireAuth } = require('../middleware/auth');
const { profileUpdates, sendRouteError } = require('../lib/validate');

const router = express.Router();

function getUserStats(userId, currentUserId) {
  return {
    postCount: db.countPosts(userId),
    followerCount: db.countFollowers(userId),
    followingCount: db.countFollowing(userId),
    isFollowing: currentUserId && Number(currentUserId) !== Number(userId)
      ? db.isFollowing(currentUserId, userId)
      : false
  };
}

function presentUser(user, currentUserId, includeEmail) {
  const pub = db.publicUser(user);
  if (!includeEmail) delete pub.email;
  return {
    ...pub,
    role: pub.role || '',
    headline: pub.headline || '',
    location: pub.location || '',
    organization: pub.organization || '',
    skills: pub.skills || '',
    ...getUserStats(user.id, currentUserId)
  };
}

router.get('/', requireAuth, (req, res) => {
  const users = db.searchUsers(req.query.q || '', req.session.userId)
    .map(user => presentUser(user, req.session.userId, false))
    .sort((a, b) => Number(a.isFollowing) - Number(b.isFollowing) || a.username.localeCompare(b.username));
  res.json({ users });
});

router.get('/:id', requireAuth, (req, res) => {
  const user = db.findUserById(req.params.id);

  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  res.json({ user: presentUser(user, req.session.userId, true) });
});

router.put('/profile', requireAuth, (req, res) => {
  try {
    const updates = profileUpdates(req.body);
    const user = db.updateUser(req.session.userId, updates);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user: presentUser(user, req.session.userId, true) });
  } catch (err) {
    sendRouteError(res, err);
  }
});

router.post('/:id/follow', requireAuth, (req, res) => {
  const followingId = parseInt(req.params.id, 10);

  if (followingId === req.session.userId) {
    return res.status(400).json({ error: 'You cannot follow yourself' });
  }

  if (!db.findUserById(followingId)) {
    return res.status(404).json({ error: 'User not found' });
  }

  const result = db.toggleFollow(req.session.userId, followingId);
  res.json({ ...result, message: result.following ? 'Followed' : 'Unfollowed' });
});

router.get('/:id/followers', requireAuth, (req, res) => {
  res.json({ followers: db.getFollowers(req.params.id) });
});

router.get('/:id/following', requireAuth, (req, res) => {
  res.json({ following: db.getFollowing(req.params.id) });
});

module.exports = router;
