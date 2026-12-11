const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data.json');

const defaultData = {
  users: [],
  posts: [],
  comments: [],
  likes: [],
  followers: []
};

function load() {
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(defaultData, null, 2));
    return structuredClone(defaultData);
  }
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function save(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

let data = load();

function nextId(collection) {
  if (!data[collection].length) return 1;
  return Math.max(...data[collection].map(item => item.id)) + 1;
}

const db = {
  getData() {
    return data;
  },

  save() {
    save(data);
  },

  reload() {
    data = load();
  },

  // Users
  createUser({ username, email, password, role = '', headline = '', organization = '', location = '', skills = '' }) {
    const user = {
      id: nextId('users'),
      username,
      email,
      password,
      bio: '',
      avatar: '',
      role,
      headline,
      organization,
      location,
      skills,
      created_at: new Date().toISOString()
    };
    data.users.push(user);
    save(data);
    return user;
  },

  findUserByUsername(username) {
    return data.users.find(u => u.username === username);
  },

  findUserByEmailOrUsername(username, email) {
    const name = String(username || '').trim().toLowerCase();
    const mail = String(email || '').trim().toLowerCase();
    return data.users.find(u =>
      u.username.toLowerCase() === name || u.email.toLowerCase() === mail
    );
  },

  findUserByLogin(identifier) {
    const key = String(identifier || '').trim().toLowerCase();
    if (!key) return undefined;
    return data.users.find(u =>
      u.username.toLowerCase() === key || u.email.toLowerCase() === key
    );
  },

  searchUsers(query, currentUserId) {
    const q = String(query || '').trim().toLowerCase();
    return data.users.filter(user => {
      if (Number(currentUserId) && user.id === Number(currentUserId)) return false;
      if (!q) return true;
      const haystack = [user.username, user.headline, user.organization, user.role, user.location, user.bio, user.skills]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  },

  findUserById(id) {
    return data.users.find(u => u.id === Number(id));
  },

  updateUser(id, updates) {
    const user = this.findUserById(id);
    if (!user) return null;
    Object.assign(user, updates);
    save(data);
    return user;
  },

  publicUser(user) {
    const { password, ...rest } = user;
    return rest;
  },

  // Posts
  createPost(userId, content) {
    const post = {
      id: nextId('posts'),
      user_id: Number(userId),
      content,
      created_at: new Date().toISOString()
    };
    data.posts.push(post);
    save(data);
    return post;
  },

  getAllPosts() {
    return [...data.posts].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  getPostsByUser(userId) {
    return data.posts
      .filter(p => p.user_id === Number(userId))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  getFeedPosts(userId) {
    const followingIds = data.followers
      .filter(f => f.follower_id === Number(userId))
      .map(f => f.following_id);

    const ids = new Set([Number(userId), ...followingIds]);

    return data.posts
      .filter(p => ids.has(p.user_id))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  findPostById(id) {
    return data.posts.find(p => p.id === Number(id));
  },

  deletePost(id) {
    const postId = Number(id);
    data.posts = data.posts.filter(p => p.id !== postId);
    data.comments = data.comments.filter(c => c.post_id !== postId);
    data.likes = data.likes.filter(l => l.post_id !== postId);
    save(data);
  },

  // Comments
  createComment(postId, userId, content) {
    const comment = {
      id: nextId('comments'),
      post_id: Number(postId),
      user_id: Number(userId),
      content,
      created_at: new Date().toISOString()
    };
    data.comments.push(comment);
    save(data);
    return comment;
  },

  getCommentsByPost(postId) {
    return data.comments
      .filter(c => c.post_id === Number(postId))
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  },

  countComments(postId) {
    return data.comments.filter(c => c.post_id === Number(postId)).length;
  },

  // Likes
  toggleLike(userId, postId) {
    const uid = Number(userId);
    const pid = Number(postId);
    const existing = data.likes.find(l => l.user_id === uid && l.post_id === pid);

    if (existing) {
      data.likes = data.likes.filter(l => l.id !== existing.id);
      save(data);
      return { liked: false, likeCount: this.countLikes(pid) };
    }

    data.likes.push({
      id: nextId('likes'),
      user_id: uid,
      post_id: pid,
      created_at: new Date().toISOString()
    });
    save(data);
    return { liked: true, likeCount: this.countLikes(pid) };
  },

  countLikes(postId) {
    return data.likes.filter(l => l.post_id === Number(postId)).length;
  },

  isLiked(userId, postId) {
    return data.likes.some(l => l.user_id === Number(userId) && l.post_id === Number(postId));
  },

  // Followers
  toggleFollow(followerId, followingId) {
    const fid = Number(followerId);
    const tid = Number(followingId);
    const existing = data.followers.find(f => f.follower_id === fid && f.following_id === tid);

    if (existing) {
      data.followers = data.followers.filter(f => f.id !== existing.id);
      save(data);
      return { following: false };
    }

    data.followers.push({
      id: nextId('followers'),
      follower_id: fid,
      following_id: tid,
      created_at: new Date().toISOString()
    });
    save(data);
    return { following: true };
  },

  countFollowers(userId) {
    return data.followers.filter(f => f.following_id === Number(userId)).length;
  },

  countFollowing(userId) {
    return data.followers.filter(f => f.follower_id === Number(userId)).length;
  },

  isFollowing(followerId, followingId) {
    return data.followers.some(
      f => f.follower_id === Number(followerId) && f.following_id === Number(followingId)
    );
  },

  getFollowers(userId) {
    return data.followers
      .filter(f => f.following_id === Number(userId))
      .map(f => this.findUserById(f.follower_id))
      .filter(Boolean)
      .map(u => this.publicUser(u));
  },

  getFollowing(userId) {
    return data.followers
      .filter(f => f.follower_id === Number(userId))
      .map(f => this.findUserById(f.following_id))
      .filter(Boolean)
      .map(u => this.publicUser(u));
  },

  countPosts(userId) {
    return data.posts.filter(p => p.user_id === Number(userId)).length;
  },

  enrichPost(post, userId) {
    const user = this.findUserById(post.user_id);
    return {
      id: post.id,
      content: post.content,
      created_at: post.created_at,
      user_id: post.user_id,
      username: user?.username || 'unknown',
      avatar: user?.avatar || '',
      role: user?.role || '',
      headline: user?.headline || '',
      organization: user?.organization || '',
      likeCount: this.countLikes(post.id),
      commentCount: this.countComments(post.id),
      liked: userId ? this.isLiked(userId, post.id) : false
    };
  },

  enrichComment(comment) {
    const user = this.findUserById(comment.user_id);
    return {
      id: comment.id,
      content: comment.content,
      created_at: comment.created_at,
      user_id: comment.user_id,
      username: user?.username || 'unknown',
      avatar: user?.avatar || ''
    };
  }
};

module.exports = db;
