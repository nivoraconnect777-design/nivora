import express, { RequestHandler } from 'express';
import { authenticate, optionalAuthenticate } from '../middleware/auth';
import {
    createPost,
    getPosts,
    getPostById,
    deletePost,
    toggleLike,
    addComment,
    getComments,
    updatePost,
    toggleSave,
    getSavedPosts,
} from '../controllers/postController';
import { toggleCommentLike } from '../controllers/commentController';

const router = express.Router();

// Public read routes (optional auth so logged-out visitors and search crawlers can view posts)
router.get('/', optionalAuthenticate as RequestHandler, getPosts as RequestHandler);
router.get('/saved', authenticate as RequestHandler, getSavedPosts as RequestHandler); // Must be before /:id
router.get('/:id', optionalAuthenticate as RequestHandler, getPostById as RequestHandler);

// All remaining routes require authentication
router.use(authenticate as RequestHandler);

router.post('/', createPost as RequestHandler);
router.delete('/:id', deletePost as RequestHandler);
router.post('/:id/like', toggleLike as RequestHandler);
router.post('/:id/save', toggleSave as RequestHandler);
router.post('/:id/comments', addComment as RequestHandler);
router.get('/:id/comments', getComments as RequestHandler);
router.post('/comments/:commentId/like', toggleCommentLike as RequestHandler);
router.put('/:id', updatePost as RequestHandler);

export default router;
