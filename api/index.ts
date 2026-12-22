import express, { Request, Response } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

// Import routes
import authRoutes from '../backend/src/routes/authRoutes';
import userRoutes from '../backend/src/routes/userRoutes';
import followRoutes from '../backend/src/routes/followRoutes';
import searchRoutes from '../backend/src/routes/searchRoutes';
import mediaRoutes from '../backend/src/routes/mediaRoutes';
import exploreRoutes from '../backend/src/routes/exploreRoutes';
import reelsRoutes from '../backend/src/routes/reelsRoutes';
import postRoutes from '../backend/src/routes/postRoutes';
import streamRoutes from '../backend/src/routes/streamRoutes';
import notificationRoutes from '../backend/src/routes/notificationRoutes';
import storyRoutes from '../backend/src/routes/storyRoutes';
import healthRoutes from '../backend/src/routes/healthRoutes';
import seoRoutes from '../backend/src/routes/seoRoutes';

// Import middleware
import { errorHandler } from '../backend/src/middleware/errorHandler';
import { notFoundHandler } from '../backend/src/middleware/notFoundHandler';
import prisma from '../backend/src/config/database';

const app = express();

// SEO HTML & dynamic sitemap routes (mounted before helmet so default CSP does not block SPA scripts or external media)
app.use(seoRoutes);

// Middleware
app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cookieParser());

// Health check
app.get('/api/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', message: 'Server is running' });
});

// Database keep-alive ping (called daily by Vercel Cron to prevent Supabase free-tier pausing)
app.get('/api/keep-alive', async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      success: true,
      status: 'awake',
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('Keep-alive DB ping failed:', error);
    res.status(500).json({
      success: false,
      status: 'error',
      error: error.message,
      timestamp: new Date().toISOString(),
    });
  }
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/users', followRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/explore', exploreRoutes);
app.use('/api/reels', reelsRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/stream', streamRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/stories', storyRoutes);
app.use('/api', healthRoutes);

// Error handling
app.use(notFoundHandler);
app.use(errorHandler);

// Export for Vercel
export default app;
