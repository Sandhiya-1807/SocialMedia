const ROLES = ['student', 'fresher', 'employee', 'recruiter', 'company'];

function httpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function cleanText(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanMultiline(value, max) {
  return String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
}

function cleanUsername(value) {
  const username = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (username.length < 2 || username.length > 40 || !/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u.test(username)) {
    throw httpError('Username must be 2–40 characters and use letters, numbers, spaces, or . _ \' -');
  }
  return username;
}

function cleanEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError('Enter a valid email address');
  }
  return email;
}

function cleanRole(value) {
  const role = String(value ?? '').trim().toLowerCase();
  if (!role) return '';
  if (!ROLES.includes(role)) {
    throw httpError('Role must be student, fresher, employee, recruiter, or company');
  }
  return role;
}

function cleanAvatar(value) {
  const avatar = String(value ?? '').trim();
  if (!avatar) return '';
  if (avatar.length > 500 || !/^https?:\/\/\S+$/i.test(avatar)) {
    throw httpError('Avatar must be an empty value or an http(s) URL');
  }
  return avatar;
}

function cleanSkills(value) {
  const seen = new Set();
  const skills = [];
  String(value ?? '').split(',').forEach(part => {
    const skill = part.trim().replace(/\s+/g, ' ').slice(0, 32);
    const key = skill.toLowerCase();
    if (!skill || seen.has(key)) return;
    seen.add(key);
    skills.push(skill);
  });
  return skills.slice(0, 12).join(', ');
}

function profileUpdates(body) {
  const source = body || {};
  const updates = {};
  if (source.bio !== undefined) updates.bio = cleanMultiline(source.bio, 400);
  if (source.avatar !== undefined) updates.avatar = cleanAvatar(source.avatar);
  if (source.headline !== undefined) updates.headline = cleanText(source.headline, 140);
  if (source.role !== undefined) updates.role = cleanRole(source.role);
  if (source.location !== undefined) updates.location = cleanText(source.location, 80);
  if (source.organization !== undefined) updates.organization = cleanText(source.organization, 80);
  if (source.skills !== undefined) updates.skills = cleanSkills(source.skills);
  return updates;
}

function sendRouteError(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong' : err.message });
}

module.exports = {
  ROLES,
  cleanText,
  cleanUsername,
  cleanEmail,
  cleanRole,
  profileUpdates,
  sendRouteError
};
