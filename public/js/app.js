/* ConnectHub client.
   Role ids stay in sync with lib/validate.js.
   Sections: helpers, navigation, auth, feed, posts, profile, discover, init. */

const API = '/api';
const ROLE_LABELS = {
  student: 'Student',
  fresher: 'Fresher',
  employee: 'Employee',
  recruiter: 'Recruiter',
  company: 'Company'
};
const AVATAR_COLORS = ['#0b2545', '#16375d', '#1d4e89', '#0e4d6c', '#234e70', '#14507a'];
const ORG_PLACEHOLDERS = {
  student: 'College or university',
  fresher: 'College or latest organization',
  employee: 'Company',
  recruiter: 'Firm or company',
  company: 'Company name'
};
const POST_PLACEHOLDERS = {
  student: 'Share a project, course, or question',
  fresher: 'Share what you are learning or a role you are exploring',
  employee: 'Share an insight from your work',
  recruiter: 'Share a hiring update or career note',
  company: 'Share company news or an open role'
};

let currentUser = null;
let feedTab = 'all';
let discoverPeople = [];
let discoverRole = 'all';
let latestAllPosts = [];
let activeProfileId = null;
let activeDialog = 0;
let dialogResolver = null;
let ignoreHashChange = false;
let discoverTimer = null;
let searchTimer = null;

function roleLabel(role) {
  return ROLE_LABELS[role] || 'Member';
}

async function api(endpoint, options = {}) {
  let res;
  try {
    res = await fetch(`${API}${endpoint}`, {
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      ...options
    });
  } catch {
    throw new Error('Unable to reach ConnectHub. Check your connection and try again.');
  }

  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && currentUser && !endpoint.startsWith('/auth/')) {
    currentUser = null;
    setHash('login');
    showView('login-view');
    throw new Error('Your session expired. Sign in again.');
  }
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('out');
    setTimeout(() => toast.remove(), 200);
  }, 2800);
}

function setButtonLoading(btn, loading) {
  if (!btn) return;
  btn.disabled = loading;
  btn.classList.toggle('loading', loading);
}

function formatTime(dateStr) {
  const date = new Date(dateStr);
  const diff = (Date.now() - date.getTime()) / 1000;
  if (Number.isNaN(diff)) return '';
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return date.toLocaleDateString();
}

function formatJoined(dateStr) {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).slice(0, 2);
  return parts.map(part => part.charAt(0).toUpperCase()).join('') || '?';
}

function avatarColor(name) {
  let hash = 0;
  for (const char of String(name || '')) hash = (hash + char.charCodeAt(0)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[hash];
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(text, length) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

function renderAvatar(user, size = 'avatar-sm') {
  const name = user?.username || '?';
  const color = avatarColor(name);
  if (user?.avatar && /^https?:\/\//i.test(user.avatar)) {
    return `<span class="avatar ${size}" style="--avatar:${color}"><img src="${escapeHtml(user.avatar)}" alt="${escapeHtml(name)}"></span>`;
  }
  return `<span class="avatar ${size}" style="--avatar:${color}">${escapeHtml(getInitials(name))}</span>`;
}

function skeletonPosts() {
  return '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
}

function emptyState(title, text) {
  return `<div class="empty-state"><h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p></div>`;
}

function parseHash() {
  const [page, a, b] = window.location.hash.replace(/^#/, '').split('/');
  return { page, a, b };
}

function setHash(hash) {
  const next = hash ? `#${hash}` : '';
  if ((window.location.hash || '') === next) return;
  if (!hash) {
    history.pushState(null, '', window.location.pathname + window.location.search);
    return;
  }
  ignoreHashChange = true;
  window.location.hash = hash;
}

function showView(viewId) {
  const authed = viewId !== 'login-view' && viewId !== 'register-view';
  document.body.classList.toggle('app-mode', authed);
  document.getElementById('app-shell').classList.toggle('hidden', !authed);
  document.getElementById('login-view').classList.toggle('hidden', viewId !== 'login-view');
  document.getElementById('register-view').classList.toggle('hidden', viewId !== 'register-view');
  document.querySelectorAll('.app-view').forEach(view => {
    view.classList.toggle('hidden', view.id !== viewId);
  });
  const titles = {
    'feed-view': 'Home',
    'discover-view': 'Discover',
    'profile-view': 'Profile',
    'login-view': 'Sign in',
    'register-view': 'Join'
  };
  document.title = `${titles[viewId] || 'ConnectHub'} · ConnectHub`;
  hideSearch();
}

function setActiveNav(page) {
  document.querySelectorAll('[data-nav]').forEach(btn => {
    const active = btn.dataset.nav === page;
    btn.classList.toggle('active', active);
    if (btn.getAttribute('role') === 'tab') btn.setAttribute('aria-selected', String(active));
  });
}

function go(hash, page, param, extra) {
  setHash(hash);
  navigateTo(page, param, extra);
}

function navigateTo(page, param, extra) {
  if (page === 'feed') {
    showView('feed-view');
    setActiveNav('home');
    document.querySelectorAll('.tab-btn').forEach(btn => {
      const active = btn.dataset.tab === feedTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    loadFeed(feedTab);
    refreshSidebar();
    loadSuggestions();
  } else if (page === 'discover') {
    showView('discover-view');
    setActiveNav('discover');
    refreshSidebar();
    loadDiscover();
  } else if (page === 'profile') {
    showView('profile-view');
    setActiveNav(String(param) === String(currentUser?.id) ? 'profile' : '');
    refreshSidebar();
    loadProfile(param || currentUser.id, extra);
  } else if (page === 'login') {
    showView('login-view');
  } else if (page === 'register') {
    showView('register-view');
  }
}

async function checkAuth() {
  try {
    const data = await api('/auth/me');
    currentUser = data.user;
    return true;
  } catch {
    currentUser = null;
    return false;
  }
}

async function routeFromHash() {
  const authed = await checkAuth();
  const { page, a, b } = parseHash();
  document.body.classList.add('ready');
  document.getElementById('boot').classList.add('hidden');

  if (!authed) {
    navigateTo(page === 'register' ? 'register' : 'login');
    return;
  }
  if (page === 'discover') navigateTo('discover');
  else if (page === 'profile' && a) navigateTo('profile', a, b === 'edit');
  else navigateTo('feed');
}

function openDialog({ title, html, confirmLabel }) {
  activeDialog += 1;
  const id = activeDialog;
  document.getElementById('dialog-title').textContent = title;
  document.getElementById('dialog-body').innerHTML = html || '';
  document.getElementById('dialog-footer').innerHTML = confirmLabel
    ? `<button type="button" class="btn btn-ghost" data-dialog="cancel">Cancel</button>
       <button type="button" class="btn btn-danger" data-dialog="confirm">${escapeHtml(confirmLabel)}</button>`
    : `<button type="button" class="btn btn-secondary" data-dialog="cancel">Close</button>`;
  document.getElementById('dialog').classList.remove('hidden');
  document.getElementById('dialog-close').focus();
  const done = new Promise(resolve => {
    dialogResolver = resolve;
  });
  return { id, done };
}

function closeDialog(result) {
  activeDialog += 1;
  document.getElementById('dialog').classList.add('hidden');
  const resolve = dialogResolver;
  dialogResolver = null;
  if (resolve) resolve(Boolean(result));
}

async function showConnections(userId, kind) {
  const title = kind === 'followers' ? 'Followers' : 'Following';
  const { id } = openDialog({ title, html: '<p class="muted">Loading…</p>' });
  try {
    const data = await api(`/users/${userId}/${kind}`);
    if (id !== activeDialog) return;
    const people = data[kind] || [];
    document.getElementById('dialog-body').innerHTML = people.length
      ? people.map(renderPersonRow).join('')
      : `<p class="muted">No ${title.toLowerCase()} yet.</p>`;
  } catch (err) {
    if (id !== activeDialog) return;
    document.getElementById('dialog-body').innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>`;
  }
}

function renderPersonRow(user) {
  const sub = user.headline || user.organization || (user.role ? roleLabel(user.role) : '');
  return `<button type="button" class="person-row" data-user-id="${user.id}">
    ${renderAvatar(user, 'avatar-sm')}
    <span><strong>${escapeHtml(user.username)}</strong>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</span>
  </button>`;
}

function renderSidebar() {
  if (!currentUser) return;
  document.getElementById('side-avatar').innerHTML = renderAvatar(currentUser, 'avatar-lg');
  document.getElementById('composer-avatar').innerHTML = renderAvatar(currentUser, 'avatar-md');
  document.getElementById('nav-avatar').innerHTML = renderAvatar(currentUser, 'avatar-sm');
  document.getElementById('side-name').textContent = currentUser.username;
  document.getElementById('side-role').textContent = roleLabel(currentUser.role);
  document.getElementById('side-headline').textContent = currentUser.headline || '';
  document.getElementById('side-meta').textContent = [currentUser.organization, currentUser.location].filter(Boolean).join(' · ');
  document.getElementById('stat-posts-value').textContent = Number(currentUser.postCount) || 0;
  document.getElementById('stat-followers-value').textContent = Number(currentUser.followerCount) || 0;
  document.getElementById('stat-following-value').textContent = Number(currentUser.followingCount) || 0;
  document.getElementById('side-tip').classList.toggle('hidden', Boolean(currentUser.headline && currentUser.bio));
  const composer = document.getElementById('post-content');
  if (document.activeElement !== composer) {
    composer.placeholder = POST_PLACEHOLDERS[currentUser.role] || 'Share a project, a question, or an update from your work';
  }
}

async function refreshSidebar() {
  if (!currentUser) return;
  try {
    const data = await api(`/users/${currentUser.id}`);
    currentUser = data.user;
  } catch {
    /* Keep the last known profile if the refresh fails. */
  }
  renderSidebar();
}

async function loadSuggestions() {
  const box = document.getElementById('suggestions-list');
  try {
    const data = await api('/users');
    const people = data.users.filter(user => !user.isFollowing).slice(0, 5);
    box.innerHTML = people.length
      ? people.map(renderSuggestion).join('')
      : '<p class="muted">No new suggestions right now. Use Discover to look through the directory.</p>';
  } catch (err) {
    box.innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>`;
  }
}

function renderSuggestion(user) {
  const sub = user.headline || user.organization || roleLabel(user.role);
  return `<div class="suggestion">
    <button type="button" class="suggestion-main js-user" data-user-id="${user.id}">
      ${renderAvatar(user, 'avatar-sm')}
      <span><strong>${escapeHtml(user.username)}</strong><small>${escapeHtml(sub)}</small></span>
    </button>
    <button type="button" class="btn btn-secondary js-follow" data-user-id="${user.id}">Follow</button>
  </div>`;
}

function renderTrending(posts) {
  const list = document.getElementById('trending-list');
  const score = post => (post.likeCount || 0) * 2 + (post.commentCount || 0);
  const ranked = [...posts].sort((a, b) => score(b) - score(a) || new Date(b.created_at) - new Date(a.created_at));
  const engaged = ranked.filter(post => score(post) > 0).slice(0, 4);
  const items = engaged.length ? engaged : ranked.slice(0, 3);
  document.getElementById('trending-label').textContent = engaged.length ? 'Trending discussions' : 'Recent discussions';
  list.innerHTML = items.length
    ? items.map(post => `<button type="button" class="trend-item" data-post-id="${post.id}">
        <span><strong>${escapeHtml(post.username)}</strong><span>${escapeHtml(truncate(post.content, 90))}</span><small>${post.likeCount} likes · ${post.commentCount} comments</small></span>
      </button>`).join('')
    : '<p class="muted">Posts with likes and comments will appear here.</p>';
}

function syncPost(postId, mutate) {
  latestAllPosts.forEach(post => {
    if (String(post.id) === String(postId)) mutate(post);
  });
  renderTrending(latestAllPosts);
}

async function loadFeed(tab) {
  const container = document.getElementById('posts-container');
  document.getElementById('feed-note').classList.toggle('hidden', tab !== 'following');
  container.innerHTML = skeletonPosts();
  try {
    const endpoint = tab === 'following' ? '/posts/feed' : '/posts';
    const data = await api(endpoint);
    if (tab !== 'following') latestAllPosts = data.posts;
    renderPosts(data.posts, container, tab);
    if (tab === 'following') {
      const all = await api('/posts');
      latestAllPosts = all.posts;
    }
    renderTrending(latestAllPosts);
  } catch (err) {
    container.innerHTML = emptyState('Unable to load posts', err.message);
  }
}

function renderPosts(posts, container, tab) {
  if (!posts.length) {
    const copy = {
      following: ['Your network is quiet', 'Follow people to see their posts here. Your own posts stay in this view too.'],
      profile: ['No posts yet', 'Posts from this profile will show up here.'],
      all: ['No posts yet', 'Share a project, a question, or an update from your work.']
    };
    const [title, text] = copy[tab] || copy.all;
    container.innerHTML = emptyState(title, text);
    return;
  }
  container.innerHTML = posts.map(renderPostCard).join('');
}

function postSubtitle(post) {
  if (post.headline) return post.headline;
  return [post.role ? roleLabel(post.role) : '', post.organization].filter(Boolean).join(' · ');
}

function renderPostCard(post) {
  const mine = currentUser && post.user_id === currentUser.id;
  const subtitle = postSubtitle(post);
  const when = formatTime(post.created_at);
  return `<article class="card post-card" data-post-id="${post.id}">
    <div class="post-header">
      <button type="button" class="js-user" data-user-id="${post.user_id}" aria-label="View ${escapeHtml(post.username)}">${renderAvatar(post, 'avatar-md')}</button>
      <div class="post-author">
        <button type="button" class="js-user" data-user-id="${post.user_id}">${escapeHtml(post.username)}</button>
        ${subtitle ? `<div class="post-sub">${escapeHtml(subtitle)}</div>` : ''}
        <time class="post-time" datetime="${escapeHtml(post.created_at)}">${escapeHtml(when)}</time>
      </div>
      ${mine ? `<button type="button" class="action-btn delete-btn js-delete" data-post-id="${post.id}">Delete</button>` : ''}
    </div>
    <div class="post-content">${escapeHtml(post.content)}</div>
    <div class="post-actions">
      <button type="button" class="action-btn js-like ${post.liked ? 'is-liked' : ''}" data-post-id="${post.id}" aria-pressed="${post.liked ? 'true' : 'false'}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 11v9M7 11l4.2-7.2a2 2 0 0 1 3.6 1.2V11h3.4a2 2 0 0 1 2 2.4l-1.2 6A2 2 0 0 1 17 21H7"/></svg>
        <span>Like</span>
        <span class="like-count">${post.likeCount}</span>
      </button>
      <button type="button" class="action-btn js-comment-toggle" data-post-id="${post.id}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 0 1-8 8H7l-4 3V12a8 8 0 1 1 18 0z"/></svg>
        <span>Comment</span>
        <span class="comment-count">${post.commentCount}</span>
      </button>
    </div>
    <div class="comments-section hidden">
      <form class="comment-form" data-post-id="${post.id}">
        <input type="text" maxlength="600" required placeholder="Add a comment" aria-label="Add a comment">
        <button type="submit" class="btn btn-primary"><span class="btn-label">Reply</span><span class="spinner" aria-hidden="true"></span></button>
      </form>
      <div class="comments-list"></div>
    </div>
  </article>`;
}

async function onPostClick(event) {
  const like = event.target.closest('.js-like');
  if (like) {
    try {
      const data = await api(`/posts/${like.dataset.postId}/like`, { method: 'POST' });
      like.classList.toggle('is-liked', data.liked);
      like.setAttribute('aria-pressed', String(data.liked));
      like.querySelector('.like-count').textContent = data.likeCount;
      syncPost(like.dataset.postId, post => {
        post.liked = data.liked;
        post.likeCount = data.likeCount;
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }

  const toggle = event.target.closest('.js-comment-toggle');
  if (toggle) {
    const card = toggle.closest('.post-card');
    const section = card.querySelector('.comments-section');
    const wasHidden = section.classList.contains('hidden');
    const root = card.parentElement;
    root.querySelectorAll('.comments-section').forEach(item => item.classList.add('hidden'));
    root.querySelectorAll('.js-comment-toggle').forEach(item => item.classList.remove('is-open'));
    if (wasHidden) {
      section.classList.remove('hidden');
      toggle.classList.add('is-open');
      await loadComments(card, card.dataset.postId);
      section.querySelector('input')?.focus();
    }
    return;
  }

  const remove = event.target.closest('.js-delete');
  if (remove) {
    const { done } = openDialog({
      title: 'Delete this post?',
      html: '<p>Likes and comments on this post will also be removed.</p>',
      confirmLabel: 'Delete'
    });
    if (!(await done)) return;
    try {
      await api(`/posts/${remove.dataset.postId}`, { method: 'DELETE' });
      showToast('Post deleted', 'info');
      loadFeed(feedTab);
      refreshSidebar();
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }

  const person = event.target.closest('.js-user');
  if (person) go(`profile/${person.dataset.userId}`, 'profile', person.dataset.userId);
}

async function onCommentSubmit(event) {
  const form = event.target.closest?.('.comment-form') || (event.target.classList?.contains('comment-form') ? event.target : null);
  if (!form) return;
  event.preventDefault();
  const input = form.querySelector('input');
  const content = input.value.trim();
  if (!content) return;
  const button = form.querySelector('button');
  setButtonLoading(button, true);
  try {
    await api(`/posts/${form.dataset.postId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content })
    });
    input.value = '';
    const card = form.closest('.post-card');
    await loadComments(card, form.dataset.postId);
    const count = card.querySelector('.comment-count');
    count.textContent = Number(count.textContent) + 1;
    syncPost(form.dataset.postId, post => {
      post.commentCount = Number(count.textContent);
    });
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setButtonLoading(button, false);
  }
}

async function loadComments(card, postId) {
  const list = card.querySelector('.comments-list');
  list.innerHTML = '<p class="muted">Loading comments…</p>';
  try {
    const data = await api(`/posts/${postId}/comments`);
    if (!data.comments.length) {
      list.innerHTML = '<p class="muted">No comments yet. Start the conversation.</p>';
      return;
    }
    list.innerHTML = data.comments.map(comment => `<div class="comment">
      <button type="button" class="js-user" data-user-id="${comment.user_id}" aria-label="View ${escapeHtml(comment.username)}">${renderAvatar(comment, 'avatar-sm')}</button>
      <div>
        <button type="button" class="js-user comment-author" data-user-id="${comment.user_id}">${escapeHtml(comment.username)}</button>
        <p>${escapeHtml(comment.content)}</p>
        <time datetime="${escapeHtml(comment.created_at)}">${escapeHtml(formatTime(comment.created_at))}</time>
      </div>
    </div>`).join('');
  } catch (err) {
    list.innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>`;
  }
}

function roleOptions(selected) {
  const blank = `<option value="" ${selected ? '' : 'selected'}>Select a role</option>`;
  const options = Object.entries(ROLE_LABELS).map(([id, label]) =>
    `<option value="${id}" ${selected === id ? 'selected' : ''}>${label}</option>`
  ).join('');
  return blank + options;
}

async function loadProfile(userId, openEdit) {
  const container = document.getElementById('profile-container');
  activeProfileId = userId;
  container.innerHTML = '<div class="skeleton"></div>';
  try {
    const [profile, posts] = await Promise.all([
      api(`/users/${userId}`),
      api(`/posts/user/${userId}`)
    ]);
    const user = profile.user;
    const isOwn = currentUser && currentUser.id === user.id;
    const skills = String(user.skills || '').split(',').map(skill => skill.trim()).filter(Boolean);
    const meta = [user.organization, user.location, user.created_at ? `Joined ${formatJoined(user.created_at)}` : '']
      .filter(Boolean)
      .join(' · ');

    container.innerHTML = `<section class="card profile-main">
      <div class="profile-cover"></div>
      <div class="profile-body">
        ${renderAvatar(user, 'avatar-xl')}
        <h2>${escapeHtml(user.username)}</h2>
        <p class="role-badge">${escapeHtml(roleLabel(user.role))}</p>
        <p class="profile-headline">${user.headline ? escapeHtml(user.headline) : (isOwn ? 'Add a headline so people know what you do.' : 'No headline yet.')}</p>
        <p class="profile-meta">${escapeHtml(meta)}</p>
        ${isOwn && user.email ? `<p class="profile-email">${escapeHtml(user.email)}</p>` : ''}
        <p class="profile-headline">${user.bio ? escapeHtml(user.bio) : (isOwn ? 'Add a short summary of your work, studies, or hiring focus.' : 'No summary yet.')}</p>
        ${skills.length ? `<div class="skill-list">${skills.map(skill => `<span>${escapeHtml(skill)}</span>`).join('')}</div>` : ''}
        <div class="profile-stats">
          <button type="button" class="stat"><strong>${user.postCount}</strong><span>Posts</span></button>
          <button type="button" class="stat js-connections" data-kind="followers"><strong data-stat="followers">${user.followerCount}</strong><span>Followers</span></button>
          <button type="button" class="stat js-connections" data-kind="following"><strong data-stat="following">${user.followingCount}</strong><span>Following</span></button>
        </div>
        <div class="profile-actions">
          ${isOwn
            ? '<button type="button" class="btn btn-secondary" id="edit-profile-btn">Edit profile</button>'
            : `<button type="button" class="btn ${user.isFollowing ? 'btn-ghost is-following' : 'btn-primary'}" id="follow-btn" data-user-id="${user.id}">${user.isFollowing ? 'Following' : 'Follow'}</button>`}
        </div>
        ${isOwn ? `<form class="edit-profile-form ${openEdit ? '' : 'hidden'}" id="edit-profile-form">
          <div class="field"><label for="edit-headline">Headline</label><input id="edit-headline" maxlength="140" value="${escapeHtml(user.headline || '')}"></div>
          <div class="field"><label for="edit-role">Role</label><select id="edit-role">${roleOptions(user.role)}</select></div>
          <div class="field"><label for="edit-organization">Organization</label><input id="edit-organization" maxlength="80" value="${escapeHtml(user.organization || '')}"></div>
          <div class="field"><label for="edit-location">Location</label><input id="edit-location" maxlength="80" value="${escapeHtml(user.location || '')}"></div>
          <div class="field"><label for="edit-skills">Skills</label><input id="edit-skills" value="${escapeHtml(user.skills || '')}" placeholder="Comma-separated, such as Java, SQL, recruiting"></div>
          <div class="field"><label for="edit-bio">Summary</label><textarea id="edit-bio" maxlength="400" rows="4">${escapeHtml(user.bio || '')}</textarea></div>
          <div class="field"><label for="edit-avatar">Photo URL</label><input id="edit-avatar" type="url" value="${escapeHtml(user.avatar || '')}" placeholder="https://example.com/photo.jpg"></div>
          <button type="submit" class="btn btn-primary"><span class="btn-label">Save profile</span><span class="spinner" aria-hidden="true"></span></button>
        </form>` : ''}
      </div>
    </section>
    <h3 class="profile-posts-title">Posts</h3>
    <div id="profile-posts"></div>`;

    renderPosts(posts.posts, document.getElementById('profile-posts'), 'profile');
    if (openEdit) document.getElementById('edit-headline')?.focus();
  } catch (err) {
    container.innerHTML = emptyState('Profile unavailable', err.message);
  }
}

async function saveProfile(event) {
  event.preventDefault();
  const button = event.target.querySelector('button[type="submit"]');
  setButtonLoading(button, true);
  try {
    const data = await api('/users/profile', {
      method: 'PUT',
      body: JSON.stringify({
        headline: document.getElementById('edit-headline').value,
        role: document.getElementById('edit-role').value,
        organization: document.getElementById('edit-organization').value,
        location: document.getElementById('edit-location').value,
        skills: document.getElementById('edit-skills').value,
        bio: document.getElementById('edit-bio').value,
        avatar: document.getElementById('edit-avatar').value
      })
    });
    currentUser = data.user;
    showToast('Profile saved', 'success');
    renderSidebar();
    loadProfile(currentUser.id, false);
  } catch (err) {
    showToast(err.message, 'error');
    setButtonLoading(button, false);
  }
}

async function toggleFollow(userId, button) {
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    const result = await api(`/users/${userId}/follow`, { method: 'POST' });
    const following = result.following;
    button.classList.remove('btn-primary', 'btn-secondary', 'btn-ghost', 'is-following');
    if (following) button.classList.add('btn-ghost', 'is-following');
    else button.classList.add(button.id === 'follow-btn' ? 'btn-primary' : 'btn-secondary');
    button.textContent = following ? 'Following' : 'Follow';
    const stat = document.querySelector('#profile-container [data-stat="followers"]');
    if (stat && String(activeProfileId) === String(userId)) {
      stat.textContent = Math.max(0, Number(stat.textContent) + (following ? 1 : -1));
    }
    showToast(following ? 'Following' : 'Unfollowed', 'info');
    refreshSidebar();
    if (!document.getElementById('discover-view').classList.contains('hidden')) loadDiscover();
    else loadSuggestions();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
}

function onPeopleClick(event) {
  const follow = event.target.closest('.js-follow');
  if (follow) {
    toggleFollow(follow.dataset.userId, follow);
    return;
  }
  const person = event.target.closest('.js-user');
  if (person) go(`profile/${person.dataset.userId}`, 'profile', person.dataset.userId);
}

function renderDiscoverCard(user) {
  const sub = user.headline || 'No headline yet';
  const meta = [roleLabel(user.role), user.organization, user.location].filter(Boolean).join(' · ');
  return `<article class="card person-card">
    <button type="button" class="person-main js-user" data-user-id="${user.id}">
      ${renderAvatar(user, 'avatar-lg')}
      <strong>${escapeHtml(user.username)}</strong>
      <small>${escapeHtml(sub)}</small>
      <small>${escapeHtml(meta)}</small>
    </button>
    <button type="button" class="btn ${user.isFollowing ? 'btn-ghost is-following' : 'btn-secondary'} js-follow" data-user-id="${user.id}">${user.isFollowing ? 'Following' : 'Follow'}</button>
  </article>`;
}

async function loadDiscover() {
  const list = document.getElementById('discover-list');
  const query = document.getElementById('discover-search').value.trim();
  list.innerHTML = '<div class="skeleton"></div>';
  try {
    const data = await api(`/users${query ? `?q=${encodeURIComponent(query)}` : ''}`);
    discoverPeople = data.users;
    const visible = discoverPeople.filter(user => discoverRole === 'all' || user.role === discoverRole);
    list.innerHTML = visible.length
      ? visible.map(renderDiscoverCard).join('')
      : emptyState('No people found', 'Try another name, skill, or role filter.');
  } catch (err) {
    list.innerHTML = emptyState('Discover is unavailable', err.message);
  }
}

function hideSearch() {
  document.getElementById('search-results').classList.add('hidden');
  document.getElementById('search-results').innerHTML = '';
}

async function runSearch() {
  const query = document.getElementById('search-input').value.trim();
  const box = document.getElementById('search-results');
  if (!query) {
    hideSearch();
    return;
  }
  try {
    const data = await api(`/users?q=${encodeURIComponent(query)}`);
    const people = data.users.slice(0, 6);
    box.classList.remove('hidden');
    box.innerHTML = people.length
      ? people.map(user => `<button type="button" class="person-row js-user" data-user-id="${user.id}">${renderAvatar(user, 'avatar-sm')}<span><strong>${escapeHtml(user.username)}</strong><small>${escapeHtml(user.headline || roleLabel(user.role))}</small></span></button>`).join('')
      : '<p class="muted">No matching people.</p>';
  } catch (err) {
    box.classList.remove('hidden');
    box.innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>`;
  }
}

async function focusPost(postId) {
  feedTab = 'all';
  setHash('');
  showView('feed-view');
  setActiveNav('home');
  document.querySelectorAll('.tab-btn').forEach(btn => {
    const active = btn.dataset.tab === 'all';
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  await loadFeed('all');
  const card = document.querySelector(`#posts-container .post-card[data-post-id="${CSS.escape(String(postId))}"]`);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  card.classList.add('is-highlight');
  setTimeout(() => card.classList.remove('is-highlight'), 1600);
}

async function handleLogin(event) {
  event.preventDefault();
  const errorEl = document.getElementById('login-error');
  const button = event.target.querySelector('button[type="submit"]');
  errorEl.classList.add('hidden');
  setButtonLoading(button, true);
  try {
    const data = await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('login-username').value.trim(),
        password: document.getElementById('login-password').value
      })
    });
    currentUser = data.user;
    showToast(`Welcome back, ${currentUser.username}`, 'success');
    go('', 'feed');
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  } finally {
    setButtonLoading(button, false);
  }
}

async function handleRegister(event) {
  event.preventDefault();
  const errorEl = document.getElementById('register-error');
  const button = event.target.querySelector('button[type="submit"]');
  errorEl.classList.add('hidden');
  setButtonLoading(button, true);
  try {
    const data = await api('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('register-username').value.trim(),
        email: document.getElementById('register-email').value.trim(),
        password: document.getElementById('register-password').value,
        role: document.querySelector('input[name="role"]:checked')?.value || '',
        headline: document.getElementById('register-headline').value.trim(),
        organization: document.getElementById('register-organization').value.trim()
      })
    });
    currentUser = data.user;
    showToast('Welcome to ConnectHub', 'success');
    go('', 'feed');
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  } finally {
    setButtonLoading(button, false);
  }
}

async function handleCreatePost(event) {
  event.preventDefault();
  const textarea = document.getElementById('post-content');
  const button = event.target.querySelector('button[type="submit"]');
  const content = textarea.value.trim();
  if (!content) return;
  setButtonLoading(button, true);
  try {
    await api('/posts', { method: 'POST', body: JSON.stringify({ content }) });
    textarea.value = '';
    document.getElementById('char-count').textContent = '0 / 1250';
    document.getElementById('char-count').classList.remove('warn', 'limit');
    showToast('Post published', 'success');
    loadFeed(feedTab);
    refreshSidebar();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setButtonLoading(button, false);
  }
}

function updateOrgPlaceholder() {
  const role = document.querySelector('input[name="role"]:checked')?.value;
  document.getElementById('register-organization').placeholder = ORG_PLACEHOLDERS[role] || 'Organization';
}

function setupEventListeners() {
  document.getElementById('logo').addEventListener('click', () => go('', 'feed'));
  document.getElementById('nav-home').addEventListener('click', () => go('', 'feed'));
  document.getElementById('bottom-home').addEventListener('click', () => go('', 'feed'));
  document.getElementById('go-home').addEventListener('click', () => go('', 'feed'));
  document.getElementById('nav-discover').addEventListener('click', () => go('discover', 'discover'));
  document.getElementById('bottom-discover').addEventListener('click', () => go('discover', 'discover'));
  document.getElementById('go-discover').addEventListener('click', () => go('discover', 'discover'));
  document.getElementById('see-discover').addEventListener('click', () => go('discover', 'discover'));
  document.getElementById('nav-profile').addEventListener('click', () => go(`profile/${currentUser.id}`, 'profile', currentUser.id));
  document.getElementById('bottom-profile').addEventListener('click', () => go(`profile/${currentUser.id}`, 'profile', currentUser.id));
  document.getElementById('go-profile').addEventListener('click', () => go(`profile/${currentUser.id}`, 'profile', currentUser.id));
  document.getElementById('go-edit').addEventListener('click', () => go(`profile/${currentUser.id}/edit`, 'profile', currentUser.id, true));
  document.getElementById('tip-edit').addEventListener('click', () => go(`profile/${currentUser.id}/edit`, 'profile', currentUser.id, true));
  document.getElementById('profile-back').addEventListener('click', () => go('', 'feed'));
  document.getElementById('stat-posts').addEventListener('click', () => go(`profile/${currentUser.id}`, 'profile', currentUser.id));

  document.querySelectorAll('.js-own-connections').forEach(btn => {
    btn.addEventListener('click', () => {
      if (currentUser) showConnections(currentUser.id, btn.dataset.kind);
    });
  });

  document.getElementById('nav-logout').addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST' });
    currentUser = null;
    showToast('Signed out', 'info');
    go('login', 'login');
  });

  document.getElementById('login-form').addEventListener('submit', handleLogin);
  document.getElementById('register-form').addEventListener('submit', handleRegister);
  document.getElementById('login-form').addEventListener('input', () => {
    document.getElementById('login-error').classList.add('hidden');
  });
  document.getElementById('show-register').addEventListener('click', event => {
    event.preventDefault();
    go('register', 'register');
  });
  document.getElementById('show-login').addEventListener('click', event => {
    event.preventDefault();
    go('login', 'login');
  });
  document.querySelectorAll('input[name="role"]').forEach(input => {
    input.addEventListener('change', updateOrgPlaceholder);
  });
  document.querySelectorAll('[data-toggle-password]').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.togglePassword);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
    });
  });

  document.getElementById('create-post-form').addEventListener('submit', handleCreatePost);
  document.getElementById('post-content').addEventListener('input', event => {
    const count = document.getElementById('char-count');
    const length = event.target.value.length;
    count.textContent = `${length} / 1250`;
    count.classList.toggle('warn', length > 1100);
    count.classList.toggle('limit', length >= 1250);
  });
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      feedTab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(item => {
        const active = item === btn;
        item.classList.toggle('active', active);
        item.setAttribute('aria-selected', String(active));
      });
      loadFeed(feedTab);
    });
  });

  document.getElementById('posts-container').addEventListener('click', onPostClick);
  document.getElementById('posts-container').addEventListener('submit', onCommentSubmit);
  document.getElementById('profile-container').addEventListener('click', event => {
    if (event.target.closest('#edit-profile-btn')) {
      document.getElementById('edit-profile-form').classList.toggle('hidden');
      return;
    }
    const follow = event.target.closest('#follow-btn');
    if (follow) {
      toggleFollow(follow.dataset.userId, follow);
      return;
    }
    const connections = event.target.closest('.js-connections');
    if (connections) {
      showConnections(activeProfileId, connections.dataset.kind);
      return;
    }
    onPostClick(event);
  });
  document.getElementById('profile-container').addEventListener('submit', event => {
    if (event.target.id === 'edit-profile-form') saveProfile(event);
    else onCommentSubmit(event);
  });

  document.getElementById('suggestions-list').addEventListener('click', onPeopleClick);
  document.getElementById('discover-list').addEventListener('click', onPeopleClick);
  document.getElementById('trending-list').addEventListener('click', event => {
    const item = event.target.closest('.trend-item');
    if (item) focusPost(item.dataset.postId);
  });
  document.querySelectorAll('.chip').forEach(chip => {
    chip.addEventListener('click', () => {
      discoverRole = chip.dataset.role;
      document.querySelectorAll('.chip').forEach(item => item.classList.toggle('active', item === chip));
      loadDiscover();
    });
  });
  document.getElementById('discover-search').addEventListener('input', () => {
    clearTimeout(discoverTimer);
    discoverTimer = setTimeout(loadDiscover, 200);
  });

  const searchInput = document.getElementById('search-input');
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 200);
  });
  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Escape') hideSearch();
  });
  document.getElementById('search-results').addEventListener('mousedown', event => event.preventDefault());
  document.getElementById('search-results').addEventListener('click', event => {
    const person = event.target.closest('.js-user');
    if (!person) return;
    searchInput.value = '';
    hideSearch();
    go(`profile/${person.dataset.userId}`, 'profile', person.dataset.userId);
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.search')) hideSearch();
  });

  document.getElementById('dialog').addEventListener('click', event => {
    const person = event.target.closest('.person-row');
    if (person?.dataset.userId) {
      const userId = person.dataset.userId;
      closeDialog(false);
      go(`profile/${userId}`, 'profile', userId);
      return;
    }
    const action = event.target.closest('[data-dialog]')?.dataset.dialog;
    if (action) closeDialog(action === 'confirm');
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !document.getElementById('dialog').classList.contains('hidden')) closeDialog(false);
  });
  document.body.addEventListener('error', event => {
    const image = event.target;
    if (image.tagName !== 'IMG' || !image.closest('.avatar')) return;
    const avatar = image.parentElement;
    avatar.textContent = getInitials(image.alt);
  }, true);

  window.addEventListener('hashchange', () => {
    if (ignoreHashChange) {
      ignoreHashChange = false;
      return;
    }
    routeFromHash();
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
  routeFromHash();
});
