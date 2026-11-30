#!/usr/bin/env node
/**
 * Bake the no-JS / first-paint video fallbacks from assets/data/media-library.json:
 *   - index.html: featured video, six latest-upload tiles and snapshot note
 *   - videos.html: upload-count label and the first 24 catalog cards
 * The browser still hydrates from the JSON at runtime; this keeps the static HTML
 * (what search engines, link previews and no-JS visitors see) in step with each sync.
 * Usage: node scripts/bake-video-html.js [--check]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { catalogModel } = require('../shared/youtube-library.js');

const ROOT = path.resolve(__dirname, '..');
const CHECK = process.argv.includes('--check');
const media = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/data/media-library.json'), 'utf8'));
const model = catalogModel(media.videos);
if (!model.videos.length) throw new Error('media-library.json has no verified channel uploads');
const latest = model.select();
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const watch = id => 'https://www.youtube.com/watch?v=' + id;
const thumb = id => 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
const day = v => String(v || '').slice(0, 10);
const titleOf = v => v.title || v.rawTitle || v.videoId;

function pickFeatured() {
    const id = media.latestUploadVideoId || media.latestMusicVideoId;
    return media.videos.find(v => v.videoId === id) || media.videos.find(v => v.isLatestUpload) || latest[0];
}

function between(html, name, body, file) {
    const re = new RegExp('(<!-- hm:' + name + ':start -->)[\\s\\S]*?(<!-- hm:' + name + ':end -->)');
    if (!re.test(html)) throw new Error(file + ': missing hm:' + name + ' markers');
    return html.replace(re, (_, a, b) => a + body + b);
}

function sub(html, re, repl, label, file) {
    if (!re.test(html)) throw new Error(file + ': cannot find ' + label);
    return html.replace(re, repl);
}

const snapshot = day(media.youtubeMetricsUpdatedAt || media.videosUpdatedAt);
const jobs = {
    'index.html': html => {
        const f = pickFeatured();
        const t = esc(titleOf(f));
        html = sub(html, /(id="showcase-facade" data-embed=")[^"]*(" aria-label=")[^"]*(">\s*<img src=")[^"]*(")/,
            `$1https://www.youtube-nocookie.com/embed/${f.videoId}$2Play ${t}$3${thumb(f.videoId)}$4`, 'showcase facade', 'index.html');
        html = sub(html, /(<h2 id="showcase-title">)[^<]*(<\/h2>)/, `$1${t}$2`, 'showcase title', 'index.html');
        html = sub(html, /(<p id="showcase-copy">)[^<]*(<\/p>)/, `$1Latest verified channel upload${f.publishedAt ? ' · ' + day(f.publishedAt) : ''}.$2`, 'showcase copy', 'index.html');
        html = sub(html, /(<a id="showcase-link" href=")[^"]*(")/, `$1${watch(f.videoId)}$2`, 'showcase link', 'index.html');
        const tiles = latest.slice(0, 6).map(v => `\n                        <a class="hm-recent-video" href="${watch(v.videoId)}" target="_blank" rel="noopener noreferrer"><img src="${thumb(v.videoId)}" alt="" width="480" height="360" loading="lazy"><span>${esc(titleOf(v))}</span></a>`).join('') + '\n                    ';
        html = between(html, 'recent-videos', tiles, 'index.html');
        html = sub(html, /(<p class="hm-recent-note" id="hm-recent-note">)Verified channel snapshot: [^.<]*\./, `$1Verified channel snapshot: ${snapshot}.`, 'recent note', 'index.html');
        return html;
    },
    'videos.html': html => {
        html = sub(html, /(<span class="section-label" data-hm-video-count>)[^<]*(<\/span>)/, `$1${model.videos.length} channel uploads$2`, 'count label', 'videos.html');
        const cards = latest.slice(0, 24).map(v => {
            const t = esc(titleOf(v));
            return `
                <article class="video-card hm-catalog-card" data-video-id="${v.videoId}">
                    <a class="video-facade" href="${watch(v.videoId)}" aria-label="Watch ${t} on YouTube">
                        <img src="${thumb(v.videoId)}" alt="" width="480" height="360" loading="lazy">
                        <span class="video-play" aria-hidden="true"></span>
                    </a>
                    <div class="video-card-body"><h3 class="hm-video-title">${t}</h3><p class="video-meta">${day(v.publishedAt)}</p><a href="${watch(v.videoId)}" target="_blank" rel="noopener noreferrer">YouTube</a></div>
                </article>`;
        }).join('') + '\n                ';
        return between(html, 'video-catalog', cards, 'videos.html');
    },
};

let stale = [];
for (const [file, fn] of Object.entries(jobs)) {
    const p = path.join(ROOT, file);
    const before = fs.readFileSync(p, 'utf8');
    const after = fn(before);
    if (after === before) { console.log(`${file}: video fallback current`); continue; }
    if (CHECK) { stale.push(file); continue; }
    fs.writeFileSync(p, after);
    console.log(`${file}: baked video fallback (${model.videos.length} uploads, latest ${latest[0].videoId})`);
}
if (stale.length) {
    console.error('Video fallback HTML is stale; run node scripts/bake-video-html.js: ' + stale.join(', '));
    process.exit(1);
}
