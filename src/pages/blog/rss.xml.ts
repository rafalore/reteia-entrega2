import { getCollection } from 'astro:content';

/**
 * GET /blog/rss.xml — RSS 2.0 feed with every published blog post.
 * Statically generated at build time (output: 'static').
 *
 * The link rel="alternate" in SeoHead points here; before CW-149 this
 * URL 404'd because no endpoint existed.
 */

const SITE = 'https://comway.com.ar';

const escapeXml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export async function GET() {
  const posts = (await getCollection('blog', ({ data }) => !data.draft))
    .sort((a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime());

  const items = posts
    .map((post) => {
      const link = `${SITE}/ar/blog/${post.id}/`;
      const pubDate = post.data.pubDate.toUTCString();
      return `    <item>
      <title>${escapeXml(post.data.title)}</title>
      <link>${link}</link>
      <guid isPermaLink="true">${link}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>${escapeXml(post.data.description)}</description>
    </item>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Comway — Blog</title>
    <link>${SITE}/ar/blog/</link>
    <description>Notas sobre telecomunicaciones, IoT, IA aplicada y ciberseguridad para empresas.</description>
    <language>es</language>
    <atom:link href="${SITE}/blog/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
}
