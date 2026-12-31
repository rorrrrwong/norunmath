/**
 * Cloudflare Worker: Google Maps Short URL Expander for NoRunMath
 *
 * Strictly allow-lists maps.app.goo.gl and goo.gl hosts to prevent abuse.
 * Follows redirects server-side and returns { resolvedUrl } with CORS headers
 * scoped to https://rorrrrwong.github.io.
 */
export default {
  async fetch(request) {
    const allowedOrigin = 'https://rorrrrwong.github.io';
    const cors = {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const raw = new URL(request.url).searchParams.get('url') || '';
    let target;
    try {
      target = new URL(raw);
    } catch {
      return Response.json({ error: 'Invalid URL' }, { status: 400, headers: cors });
    }

    if (
      target.protocol !== 'https:' ||
      !['maps.app.goo.gl', 'goo.gl'].includes(target.hostname)
    ) {
      return Response.json(
        { error: 'Only Google Maps short URLs are allowed' },
        { status: 400, headers: cors }
      );
    }

    try {
      const res = await fetch(target.toString(), {
        method: 'GET',
        redirect: 'follow',
      });
      return Response.json({ resolvedUrl: res.url }, { headers: cors });
    } catch {
      return Response.json(
        { error: 'Failed to expand URL' },
        { status: 502, headers: cors }
      );
    }
  },
};
