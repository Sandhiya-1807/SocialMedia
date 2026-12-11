const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db/database');
const { requireAuth } = require('../middleware/auth');
const { cleanUsername, cleanEmail, cleanRole, cleanText, sendRouteError } = require('../lib/validate');

const router = express.Router();

router.post('/register', (req, res) => {
  try {
    const username = cleanUsername(req.body.username);
    const email = cleanEmail(req.body.email);
    const password = String(req.body.password || '');
    const role = cleanRole(req.body.role || '');
    const headline = cleanText(req.body.headline, 140);
    const organization = cleanText(req.body.organization, 80);

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    if (password.length > 72) {
      return res.status(400).json({ error: 'Password must be 72 characters or fewer' });
    }

    if (db.findUserByEmailOrUsername(username, email)) {
      return res.status(409).json({ error: 'Username or email already exists' });
    }

    const hashed = bcrypt.hashSync(password, 10);
    const user = db.createUser({
      username,
      email,
      password: hashed,
      role,
      headline,
      organization
    });

    req.session.userId = user.id;
    res.status(201).json({ user: db.publicUser(user) });
  } catch (err) {
    sendRouteError(res, err);
  }
});

router.post('/login', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  const user = db.findUserByLogin(username);

  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }

  req.session.userId = user.id;
  res.json({ user: db.publicUser(user) });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ message: 'Logged out' });
  });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.findUserById(req.session.userId);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ user: db.publicUser(user) });
});

module.exports = router;
