import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import http from 'http';
import https from 'https';
import prisma from '../config/database';

const router = Router();

const SITE_URL = (process.env.SITE_URL || 'https://nivora-omega.vercel.app').replace(/\/+$/, '');
const SITE_NAME = 'Nivora';
const DEFAULT_DESCRIPTION =
  'Nivora is a modern social platform to share photos, create reels, and connect with friends and creators.';

let cachedTemplate: string | null = null;

function setSafeHtmlHeaders(res: Response, cacheControl: string) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeUrl(value?: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return undefined;
}

function truncateText(value: string, maxLength = 155): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 3).trimEnd()}...`;
}

function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function fetchUrl(url: string, timeoutMs = 5000): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https://') ? https : http;
    const req = client.get(url, (res) => {
      if (
        res.statusCode &&
        res.statusCode >= 300 &&
        res.statusCode < 400 &&
        res.headers.location
      ) {
        res.resume();
        fetchUrl(res.headers.location, timeoutMs).then(resolve).catch(reject);
        return;
      }

      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Unexpected status code ${res.statusCode} fetching ${url}`));
        return;
      }

      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => resolve(body));
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timeout fetching ${url}`));
    });
    req.on('error', reject);
  });
}

async function getBaseTemplate(): Promise<string> {
  if (cachedTemplate) {
    return cachedTemplate;
  }

  const candidatePaths = [
    path.join(process.cwd(), 'frontend', 'dist', 'index.html'),
    path.resolve(__dirname, '../../../frontend/dist/index.html'),
    path.join(process.cwd(), 'dist', 'index.html'),
  ];

  for (const filePath of candidatePaths) {
    try {
      if (fs.existsSync(filePath)) {
        const html = fs.readFileSync(filePath, 'utf8');
        if (html.includes('<div id="root">')) {
          cachedTemplate = html;
          return html;
        }
      }
    } catch {
      // Continue to next candidate
    }
  }

  try {
    const html = await fetchUrl(`${SITE_URL}/index.html`);
    if (html.includes('<div id="root">')) {
      cachedTemplate = html;
      return html;
    }
  } catch (err) {
    console.error('SEO template fetch fallback failed:', err);
  }

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="google-site-verification" content="wgo2AHFZJQzRmiAEeO13YOsFxTbjMizXaGkHhEqhZy4" />
    <title>${SITE_NAME}</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;
}

interface SeoPayload {
  title: string;
  description: string;
  canonical: string;
  ogType: 'profile' | 'article' | 'website';
  ogImage?: string;
  robots?: string;
  jsonLd?: Record<string, unknown>;
  fallbackHtml: string;
}

function injectSeoTags(template: string, payload: SeoPayload): string {
  const safeTitle = escapeHtml(payload.title);
  const safeDesc = escapeHtml(payload.description);
  const safeCanonical = escapeHtml(payload.canonical);
  const safeRobots = escapeHtml(payload.robots || 'index, follow');
  const validatedImage = safeUrl(payload.ogImage);

  // Strip base tags that will be overridden for this specific route
  let html = template
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name=["']description["'][^>]*>\s*/gi, '')
    .replace(/<meta\s+name=["']robots["'][^>]*>\s*/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '')
    .replace(/<meta\s+property=["']og:[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<meta\s+name=["']twitter:[^"']+["'][^>]*>\s*/gi, '');

  const headTags = [
    `<title>${safeTitle}</title>`,
    `<meta name="description" content="${safeDesc}" />`,
    `<meta name="robots" content="${safeRobots}" />`,
    `<link rel="canonical" href="${safeCanonical}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="${payload.ogType}" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:url" content="${safeCanonical}" />`,
    `<meta name="twitter:card" content="${validatedImage ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
  ];

  if (validatedImage) {
    const safeImage = escapeHtml(validatedImage);
    headTags.push(`<meta property="og:image" content="${safeImage}" />`);
    headTags.push(`<meta name="twitter:image" content="${safeImage}" />`);
  }

  if (payload.jsonLd) {
    headTags.push(
      `<script type="application/ld+json">${serializeJsonLd(payload.jsonLd)}</script>`
    );
  }

  html = html.replace('</head>', () => `    ${headTags.join('\n    ')}\n  </head>`);
  html = html.replace(
    '<div id="root"></div>',
    () => `<div id="root">${payload.fallbackHtml}</div>`
  );

  return html;
}

function buildNotFoundFallback(heading: string, message: string): string {
  return `<main style="max-width:640px;margin:64px auto;padding:0 16px;font-family:system-ui,sans-serif;text-align:center;">
      <h1>${escapeHtml(heading)}</h1>
      <p>${escapeHtml(message)}</p>
      <p><a href="${escapeHtml(SITE_URL)}/">Back to ${SITE_NAME}</a></p>
    </main>`;
}

const handleProfileSeo = async (req: Request, res: Response): Promise<void> => {
  const rawUsername = req.params.username;
  if (!rawUsername) {
    res.redirect(302, '/');
    return;
  }

  let username = rawUsername;
  try {
    username = decodeURIComponent(rawUsername);
  } catch {
    // Keep raw username if malformed encoding
  }

  const canonical = `${SITE_URL}/profile/${encodeURIComponent(username)}`;

  try {
    const [template, user] = await Promise.all([
      getBaseTemplate(),
      prisma.user.findUnique({
        where: { username },
        select: {
          username: true,
          displayName: true,
          bio: true,
          profilePicUrl: true,
          isVerified: true,
          createdAt: true,
          updatedAt: true,
          _count: {
            select: {
              posts: true,
              followers: true,
              following: true,
            },
          },
          posts: {
            take: 12,
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              caption: true,
              mediaUrl: true,
              mediaType: true,
              thumbnailUrl: true,
              createdAt: true,
            },
          },
        },
      }),
    ]);

    if (!user) {
      const html = injectSeoTags(template, {
        title: `Profile not found • ${SITE_NAME}`,
        description: `The profile @${username} could not be found on ${SITE_NAME}.`,
        canonical,
        ogType: 'profile',
        robots: 'noindex, nofollow',
        fallbackHtml: buildNotFoundFallback(
          'User not found',
          `The user @${username} doesn't exist on ${SITE_NAME}.`
        ),
      });
      setSafeHtmlHeaders(res, 'public, s-maxage=60, stale-while-revalidate=300');
      res.status(404).send(html);
      return;
    }

    const displayName = user.displayName?.trim() || user.username;
    const title =
      user.displayName && user.displayName.trim() !== user.username
        ? `${displayName} (@${user.username}) • ${SITE_NAME}`
        : `@${user.username} • ${SITE_NAME}`;

    const description = user.bio?.trim()
      ? truncateText(
          `${user.bio.trim()} — ${user._count.followers} followers, ${user._count.posts} posts on ${SITE_NAME}.`
        )
      : truncateText(
          `View ${displayName} (@${user.username}) on ${SITE_NAME}. ${user._count.posts} posts, ${user._count.followers} followers, ${user._count.following} following.`
        );

    const firstImagePost = user.posts.find(
      (p) => p.mediaType !== 'video' || Boolean(p.thumbnailUrl)
    );
    const ogImage =
      safeUrl(user.profilePicUrl) ||
      safeUrl(firstImagePost?.mediaType === 'video' ? firstImagePost.thumbnailUrl : firstImagePost?.mediaUrl);

    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      dateCreated: user.createdAt.toISOString(),
      dateModified: user.updatedAt.toISOString(),
      mainEntity: {
        '@type': 'Person',
        name: displayName,
        alternateName: `@${user.username}`,
        url: canonical,
        ...(user.bio ? { description: user.bio } : {}),
        ...(safeUrl(user.profilePicUrl) ? { image: user.profilePicUrl } : {}),
        interactionStatistic: [
          {
            '@type': 'InteractionCounter',
            interactionType: 'https://schema.org/FollowAction',
            userInteractionCount: user._count.followers,
          },
        ],
      },
    };

    const postsMarkup = user.posts
      .map((post) => {
        const postUrl = `${SITE_URL}/post/${encodeURIComponent(post.id)}`;
        const imgUrl = safeUrl(
          post.mediaType === 'video' ? post.thumbnailUrl : post.mediaUrl
        );
        const captionText = post.caption ? truncateText(post.caption, 120) : `Post by @${user.username}`;
        return `<article>
          <a href="${escapeHtml(postUrl)}">
            ${imgUrl ? `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(captionText)}" loading="lazy" />` : ''}
            <p>${escapeHtml(captionText)}</p>
          </a>
        </article>`;
      })
      .join('\n');

    const profileImgUrl = safeUrl(user.profilePicUrl);
    const fallbackHtml = `<main style="max-width:960px;margin:0 auto;padding:24px 16px;font-family:system-ui,sans-serif;">
      <header>
        ${profileImgUrl ? `<img src="${escapeHtml(profileImgUrl)}" alt="${escapeHtml(displayName)}" width="128" height="128" />` : ''}
        <h1>${escapeHtml(displayName)} (@${escapeHtml(user.username)})</h1>
        ${user.bio ? `<p>${escapeHtml(user.bio)}</p>` : ''}
        <p>${user._count.posts} posts · ${user._count.followers} followers · ${user._count.following} following</p>
      </header>
      <section aria-label="Posts">
        <h2>Posts</h2>
        ${postsMarkup || `<p>${escapeHtml(user.username)} hasn't posted yet.</p>`}
      </section>
      <p><a href="${escapeHtml(SITE_URL)}/">Explore ${SITE_NAME}</a></p>
    </main>`;

    const html = injectSeoTags(template, {
      title,
      description,
      canonical,
      ogType: 'profile',
      ogImage,
      jsonLd,
      fallbackHtml,
    });

    setSafeHtmlHeaders(res, 'public, s-maxage=300, stale-while-revalidate=600');
    res.status(200).send(html);
  } catch (error) {
    console.error('Error rendering profile SEO HTML:', error);
    const template = await getBaseTemplate();
    setSafeHtmlHeaders(res, 'no-store');
    res.status(200).send(template);
  }
};

const handlePostSeo = async (req: Request, res: Response): Promise<void> => {
  const rawId = req.params.id;
  if (!rawId) {
    res.redirect(302, '/');
    return;
  }

  let postId = rawId;
  try {
    postId = decodeURIComponent(rawId);
  } catch {
    // Keep raw id if malformed encoding
  }

  const canonical = `${SITE_URL}/post/${encodeURIComponent(postId)}`;

  try {
    const [template, post] = await Promise.all([
      getBaseTemplate(),
      prisma.post.findUnique({
        where: { id: postId },
        select: {
          id: true,
          caption: true,
          mediaUrl: true,
          mediaType: true,
          thumbnailUrl: true,
          createdAt: true,
          updatedAt: true,
          user: {
            select: {
              username: true,
              displayName: true,
              profilePicUrl: true,
            },
          },
          _count: {
            select: {
              likes: true,
              comments: true,
            },
          },
        },
      }),
    ]);

    if (!post) {
      const html = injectSeoTags(template, {
        title: `Post not found • ${SITE_NAME}`,
        description: `This post could not be found on ${SITE_NAME}.`,
        canonical,
        ogType: 'article',
        robots: 'noindex, nofollow',
        fallbackHtml: buildNotFoundFallback(
          'Post not found',
          `This post doesn't exist or may have been removed.`
        ),
      });
      setSafeHtmlHeaders(res, 'public, s-maxage=60, stale-while-revalidate=300');
      res.status(404).send(html);
      return;
    }

    const authorName = post.user.displayName?.trim() || post.user.username;
    const authorUrl = `${SITE_URL}/profile/${encodeURIComponent(post.user.username)}`;
    const caption = post.caption?.trim() || '';
    const title = caption
      ? `${authorName} on ${SITE_NAME}: "${truncateText(caption, 60)}"`
      : `Post by @${post.user.username} • ${SITE_NAME}`;

    const description = caption
      ? truncateText(
          `${caption} — ${post._count.likes} likes, ${post._count.comments} comments on ${SITE_NAME}.`
        )
      : truncateText(
          `See this ${post.mediaType === 'video' ? 'video' : 'photo'} shared by @${post.user.username} on ${SITE_NAME}. ${post._count.likes} likes, ${post._count.comments} comments.`
        );

    const ogImage = safeUrl(
      post.mediaType === 'video' ? post.thumbnailUrl : post.mediaUrl
    );
    const mediaUrl = safeUrl(post.mediaUrl);

    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'SocialMediaPosting',
      headline: title,
      ...(caption ? { articleBody: caption } : {}),
      datePublished: post.createdAt.toISOString(),
      dateModified: post.updatedAt.toISOString(),
      url: canonical,
      ...(ogImage ? { image: ogImage } : {}),
      author: {
        '@type': 'Person',
        name: authorName,
        alternateName: `@${post.user.username}`,
        url: authorUrl,
      },
      interactionStatistic: [
        {
          '@type': 'InteractionCounter',
          interactionType: 'https://schema.org/LikeAction',
          userInteractionCount: post._count.likes,
        },
        {
          '@type': 'InteractionCounter',
          interactionType: 'https://schema.org/CommentAction',
          userInteractionCount: post._count.comments,
        },
      ],
    };

    const mediaMarkup =
      post.mediaType === 'video'
        ? ogImage
          ? `<img src="${escapeHtml(ogImage)}" alt="${escapeHtml(caption || `Video by @${post.user.username}`)}" />`
          : ''
        : mediaUrl
          ? `<img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(caption || `Photo by @${post.user.username}`)}" />`
          : '';

    const fallbackHtml = `<main style="max-width:680px;margin:0 auto;padding:24px 16px;font-family:system-ui,sans-serif;">
      <article>
        <header>
          <p><a href="${escapeHtml(authorUrl)}">${escapeHtml(authorName)} (@${escapeHtml(post.user.username)})</a></p>
          <h1>${escapeHtml(caption ? truncateText(caption, 100) : `Post by @${post.user.username}`)}</h1>
        </header>
        ${mediaMarkup}
        ${caption ? `<p>${escapeHtml(caption)}</p>` : ''}
        <footer>
          <p>${post._count.likes} likes · ${post._count.comments} comments</p>
          <time datetime="${post.createdAt.toISOString()}">${post.createdAt.toISOString().slice(0, 10)}</time>
        </footer>
      </article>
      <p><a href="${escapeHtml(authorUrl)}">More posts by @${escapeHtml(post.user.username)}</a></p>
    </main>`;

    const html = injectSeoTags(template, {
      title,
      description,
      canonical,
      ogType: 'article',
      ogImage,
      jsonLd,
      fallbackHtml,
    });

    setSafeHtmlHeaders(res, 'public, s-maxage=300, stale-while-revalidate=600');
    res.status(200).send(html);
  } catch (error) {
    console.error('Error rendering post SEO HTML:', error);
    const template = await getBaseTemplate();
    setSafeHtmlHeaders(res, 'no-store');
    res.status(200).send(template);
  }
};

const handleSitemap = async (_req: Request, res: Response): Promise<void> => {
  try {
    const [users, posts] = await Promise.all([
      prisma.user.findMany({
        select: { username: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: 5000,
      }),
      prisma.post.findMany({
        select: { id: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: 10000,
      }),
    ]);

    const urls: string[] = [
      `  <url>
    <loc>${escapeXml(`${SITE_URL}/`)}</loc>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>`,
    ];

    for (const user of users) {
      const loc = `${SITE_URL}/profile/${encodeURIComponent(user.username)}`;
      const lastmod = user.updatedAt.toISOString().slice(0, 10);
      urls.push(`  <url>
    <loc>${escapeXml(loc)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`);
    }

    for (const post of posts) {
      const loc = `${SITE_URL}/post/${encodeURIComponent(post.id)}`;
      const lastmod = post.updatedAt.toISOString().slice(0, 10);
      urls.push(`  <url>
    <loc>${escapeXml(loc)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`);
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>`;

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(xml);
  } catch (error) {
    console.error('Error generating dynamic sitemap:', error);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.status(503).send('Sitemap temporarily unavailable');
  }
};

// Direct paths (when rewritten to /api/index preserving original path)
router.get('/sitemap.xml', handleSitemap);
router.get('/profile/:username', handleProfileSeo);
router.get('/post/:id', handlePostSeo);

// Namespaced API aliases (for direct testing or alternate rewrites)
router.get('/api/seo/sitemap', handleSitemap);
router.get('/api/seo/profile/:username', handleProfileSeo);
router.get('/api/seo/post/:id', handlePostSeo);

export default router;
