const express = require('express');
const db = require('../db/database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const posts = db.getAllPosts().map(p => db.enrichPost(p, req.session.userId));
  res.json({ posts });
});

// Network feed: the signed-in user plus accounts they follow.
router.get('/feed', requireAuth, (req, res) => {
  const posts = db.getFeedPosts(req.session.userId).map(p => db.enrichPost(p, req.session.userId));
  res.json({ posts });
});

router.get('/user/:userId', requireAuth, (req, res) => {
  const posts = db.getPostsByUser(req.params.userId).map(p => db.enrichPost(p, req.session.userId));
  res.json({ posts });
});

router.post('/', requireAuth, (req, res) => {
  const content = String(req.body.content || '').trim();

  if (!content) {
    return res.status(400).json({ error: 'Post content is required' });
  }

  if (content.length > 1250) {
    return res.status(400).json({ error: 'Posts are limited to 1250 characters' });
  }

  const post = db.createPost(req.session.userId, content);
  res.status(201).json({ post: db.enrichPost(post, req.session.userId) });
});

router.delete('/:id', requireAuth, (req, res) => {
  const post = db.findPostById(req.params.id);

  if (!post) {
    return res.status(404).json({ error: 'Post not found' });
  }

  if (post.user_id !== req.session.userId) {
    return res.status(403).json({ error: 'Not authorized to delete this post' });
  }

  db.deletePost(req.params.id);
  res.json({ message: 'Post deleted' });
});

router.post('/:id/like', requireAuth, (req, res) => {
  const postId = parseInt(req.params.id, 10);

  if (!db.findPostById(postId)) {
    return res.status(404).json({ error: 'Post not found' });
  }

  const result = db.toggleLike(req.session.userId, postId);
  res.json(result);
});

router.get('/:id/comments', requireAuth, (req, res) => {
  const comments = db.getCommentsByPost(req.params.id).map(c => db.enrichComment(c));
  res.json({ comments });
});

router.post('/:id/comments', requireAuth, (req, res) => {
  const postId = parseInt(req.params.id, 10);
  const content = String(req.body.content || '').trim();

  if (!content) {
    return res.status(400).json({ error: 'Comment content is required' });
  }

  if (content.length > 600) {
    return res.status(400).json({ error: 'Comments are limited to 600 characters' });
  }

  if (!db.findPostById(postId)) {
    return res.status(404).json({ error: 'Post not found' });
  }

  const comment = db.createComment(postId, req.session.userId, content.trim());
  res.status(201).json({ comment: db.enrichComment(comment) });
});

module.exports = router;
