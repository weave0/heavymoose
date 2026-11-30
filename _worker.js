import { applyHomepagePromo, isHomepagePath } from "./workers/heavymoose-release-notice.mjs";

/**
 * Cloudflare Pages Advanced Mode Worker — heavymoose.com
 * Blocks internal files from public access.
 * Serves static assets for all other routes.
 */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.hostname === "www.heavymoose.com") {
      url.hostname = "heavymoose.com";
      return Response.redirect(url.toString(), 301);
    }

    const rawPath = url.pathname || "/";
    let decodedPath = rawPath;
    try {
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      // Leave as-is if decoding fails
    }

    const pathLower = String(decodedPath).toLowerCase();
    const normalizedPath = pathLower.endsWith("/") ? pathLower : `${pathLower}/`;

    const blockedPrefixes = [
      "/scripts/",
      "/.github/",
      "/.husky/",
      "/.git/",
      "/workers/",
    ];

    const blockedExact = new Set([
      "/_worker.js",
      "/package.json",
      "/package-lock.json",
      "/wrangler.toml",
      "/.gitignore",
    ]);

    if (blockedExact.has(pathLower)) {
      return new Response("Not found", { status: 404 });
    }

    for (const prefix of blockedPrefixes) {
      if (normalizedPath.startsWith(prefix)) {
        return new Response("Not found", { status: 404 });
      }
    }

    // Permanent file rename only. This is not an HTML pretty-URL alias.
    // Do not map extensionless HTML routes such as /videos → videos.html;
    // Cloudflare Pages already 308s *.html and that alias loops.
    if (decodedPath === "/assets/images/Heavy Moose DJ Sillouette.png") {
      url.pathname = "/assets/images/heavy-moose-dj-silhouette.png";
      return Response.redirect(url.toString(), 301);
    }

    // Serve static asset via Cloudflare Pages
    const response = await env.ASSETS.fetch(request);

    // Homepage promo (Listening Room CTA, Restricted feature, compact notice).
    // Applied here so every query-string variant (?utm_*, ?fbclid, ...) gets it;
    // the heavymoose.com/ route Worker skips responses already marked.
    if (isHomepagePath(decodedPath)) return applyHomepagePromo(response);
    return response;
  },
};
