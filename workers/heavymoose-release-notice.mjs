// Homepage-only promotion of the independent Heavy Moose Listening Room.
const listenUrl = 'https://listen.heavymoose.com/';
const caseUrl = 'https://goodflippinyikes.com/heavy-moose/distrokid';
const mastheadLink = `<a class="hm-listen-nav" href="${listenUrl}"><span class="hm-listen-nav-icon" aria-hidden="true">&#9654;</span><span><strong>Listen now</strong><small>Get the app</small></span></a>`;
const menuLink = `<a class="hm-menu-link hm-listen-menu" href="${listenUrl}"><span class="hm-link-chip">PLAY</span><span class="hm-link-copy"><span class="hm-link-title">Listening Room / Get the app</span><span class="hm-link-subtitle">Free streaming, shuffle, playlists and browser installation.</span></span></a>`;
const listenFeature = `<section class="hm-listen-feature" aria-labelledby="hm-listen-title"><div class="hm-listen-feature-inner"><div class="hm-listen-feature-copy"><p class="hm-listen-kicker">OFFICIAL HEAVY MOOSE LISTENING ROOM</p><h2 id="hm-listen-title">The music. All yours to explore.</h2><p class="hm-listen-summary">128+ songs. Free streaming. No account required.</p></div><div class="hm-listen-feature-action"><a class="hm-listen-primary" href="${listenUrl}"><span aria-hidden="true">&#9654;</span> Open Listening Room</a><p>Want the app? Open the Listening Room and tap <strong>Get the app</strong> to install from your browser.</p></div></div></section>`;
const notice = `<aside class="hm-dispute-notice" aria-label="Heavy Moose distribution update"><details><summary>Artist update: DistroKid distribution restriction <span>(Oct 29, 2026)</span></summary><p>DistroKid reported a distribution restriction without identifying a specific track or violation. <a href="${caseUrl}" target="_blank" rel="noopener noreferrer">Read the documented case file</a>.</p></details></aside>`;
const css = `
nav.hm-masthead{position:sticky;top:0}
.hm-masthead .hm-masthead-inner{grid-template-columns:minmax(0,1fr) auto auto auto;gap:14px}
.hm-listen-nav,.hm-listen-primary{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:10px;background:#d4b3ff;color:#180c23!important;text-decoration:none!important;border:1px solid #e6d3ff;font-family:system-ui,sans-serif;font-weight:800;line-height:1.15;transition:background .15s ease}
.hm-listen-nav{min-height:48px;padding:7px 13px;white-space:nowrap}
.hm-listen-nav strong,.hm-listen-nav small{display:block}.hm-listen-nav strong{font-size:14px}.hm-listen-nav small{font-size:11px;margin-top:2px;font-weight:700}
.hm-listen-nav-icon{font-size:16px}
.hm-listen-nav:hover,.hm-listen-primary:hover{background:#f0e1ff}
.hm-listen-nav:focus-visible,.hm-listen-primary:focus-visible,.hm-dispute-notice summary:focus-visible,.hm-dispute-notice a:focus-visible{outline:2px solid white;outline-offset:3px}
.hm-listen-menu .hm-link-chip{color:#d4b3ff;border-color:#b68bea}.hm-listen-menu{border-color:#8e69b3}
.hm-listen-feature{background:linear-gradient(125deg,#251635 0%,#100c17 55%,#08080c 100%);border-bottom:1px solid #785b99;color:#f6efff;padding:clamp(22px,3.5vw,46px) 0;position:relative;z-index:1}
.hm-listen-feature *,.hm-dispute-notice *{box-sizing:border-box}
.hm-listen-feature-inner{max-width:1240px;width:calc(100% - 44px);margin:auto;display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:clamp(20px,4vw,64px);align-items:center}
.hm-listen-kicker{margin:0 0 10px!important;color:#d4b3ff!important;font:700 11px/1.4 ui-monospace,monospace!important;letter-spacing:.12em!important}
.hm-listen-feature h2{margin:0!important;color:#fff!important;font:800 clamp(28px,4vw,54px)/1.04 system-ui,sans-serif!important;letter-spacing:-.045em!important}
.hm-listen-summary{margin:10px 0 0!important;color:#ded1ed!important;font:500 15px/1.5 system-ui,sans-serif!important}
.hm-listen-primary{width:100%;min-height:58px;padding:15px;font-size:clamp(16px,2vw,20px);text-align:center}
.hm-listen-feature-action p{margin:9px 0 0!important;color:#d9cbe9!important;font:400 13px/1.45 system-ui,sans-serif!important}
.hm-dispute-notice{background:#0c0a0e;color:#b8aebd;border-bottom:1px solid #392c40;padding:0 22px;font:400 13px/1.5 system-ui,sans-serif}
.hm-dispute-notice details{max-width:1240px;margin:auto}.hm-dispute-notice summary{min-height:44px;padding:12px 0;cursor:pointer;color:#c9bece;overflow-wrap:anywhere}.hm-dispute-notice summary span{color:#a79aad;white-space:nowrap}.hm-dispute-notice p{margin:0!important;padding:0 0 14px;color:#c9bece}.hm-dispute-notice a{color:#e0c6ff;text-decoration:underline}
@media(max-width:1100px){.hm-masthead .hm-masthead-inner{grid-template-columns:minmax(0,1fr) auto;gap:8px 14px}.hm-masthead .hm-menu-actions{justify-content:flex-end}}
@media(max-width:820px){.hm-masthead .hm-quicklinks,.hm-masthead .hm-menu-actions{grid-column:1/-1}.hm-masthead .hm-quicklinks{width:100%;gap:16px}.hm-masthead .hm-quicklinks a{display:inline-flex;align-items:center;min-height:44px}.hm-masthead .hm-menu-actions{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.hm-masthead .hm-menu-panel{max-height:calc(100vh - 185px);max-height:calc(100dvh - 185px);overflow-y:auto}.hm-listen-feature-inner{grid-template-columns:minmax(0,1fr);gap:16px}.hm-listen-feature{padding:22px 0}.hm-listen-primary{min-height:56px}}
@media(max-width:560px){.hm-masthead .hm-masthead-inner{padding:9px 12px;gap:2px 8px}.hm-masthead .hm-brand-subtitle{font-size:10px;letter-spacing:.07em}.hm-masthead .hm-brand-mark{font-size:14px;letter-spacing:.1em}.hm-masthead .hm-menu-toggle{min-height:44px;padding:7px 10px;align-items:center}.hm-masthead .hm-menu-meta{display:none}.hm-masthead .hm-menu-label{font-size:11px;letter-spacing:.05em}.hm-listen-nav{padding:6px 10px;gap:6px}.hm-listen-feature-inner{width:calc(100% - 32px)}.hm-listen-feature h2{font-size:30px}.hm-listen-summary{font-size:14px}.hm-listen-primary{font-size:17px}.hm-dispute-notice{padding:0 16px}}
@media(prefers-reduced-motion:reduce){.hm-listen-nav,.hm-listen-primary{transition:none}}
`;
const restrictedFeature="<section class=\"hm-restricted-feature\" aria-labelledby=\"hm-restricted-title\" id=\"restricted\"><div class=\"hm-restricted-heading\"><p>HEAVY MOOSE / RESTRICTED</p><h2 id=\"hm-restricted-title\">We're doing it anyway.</h2><span>The record. The video. The sound stays ours.</span></div><div class=\"hm-restricted-grid\"><article class=\"hm-restricted-card\"><img src=\"https://listen.heavymoose.com/assets/images/listen/80s-maybe-included.png\" alt=\"Cosmic Moose Sentinel album cover\" width=\"160\" height=\"160\"><div><p>THE ALBUM / 9 TRACKS</p><h3>80s Maybe Included</h3><span>In full. In order. Free to listen.</span><a href=\"https://listen.heavymoose.com/#album/80s-maybe-included\">LISTEN TO THE ALBUM <span aria-hidden=\"true\">↗</span></a></div></article><article class=\"hm-restricted-card hm-restricted-video\"><a class=\"hm-restricted-poster\" href=\"https://www.youtube.com/watch?v=mde4tAc-s9o\" target=\"_blank\" rel=\"noopener noreferrer\" aria-label=\"Watch Bat Attack on YouTube\"><img src=\"https://i.ytimg.com/vi/mde4tAc-s9o/hqdefault.jpg\" alt=\"Bat Attack video\" width=\"240\" height=\"135\"><span aria-hidden=\"true\">▶</span></a><div><p>RESTRICTED / THE VIDEO</p><h3>Bat Attack</h3><span>Track 03. Turn it up.</span><a href=\"https://www.youtube.com/watch?v=mde4tAc-s9o\" target=\"_blank\" rel=\"noopener noreferrer\">WATCH ON YOUTUBE <span aria-hidden=\"true\">↗</span></a></div></article></div></section>";
const restrictedCss=".hm-restricted-feature{background:linear-gradient(135deg,#171120,#08090c);padding:32px max(22px,calc((100% - 1240px)/2)) 38px;color:#f4f0f8;scroll-margin-top:220px;border-bottom:1px solid #392a45}.hm-restricted-heading{margin-bottom:24px}.hm-restricted-heading>p,.hm-restricted-card div>p{font:700 10px/1.4 ui-monospace,monospace;letter-spacing:.14em;color:#c39be9;margin:0 0 9px}.hm-restricted-heading h2{font:800 clamp(28px,3vw,42px)/1.1 system-ui,sans-serif;letter-spacing:-.04em;margin:0 0 10px}.hm-restricted-heading>span,.hm-restricted-card div>span{font:400 13px/1.6 system-ui,sans-serif;color:#b9afc3}.hm-restricted-grid{display:grid;grid-template-columns:1fr 1fr;gap:22px}.hm-restricted-card{display:flex;align-items:center;gap:22px;background:#ffffff04;border:1px solid #45314f;padding:20px}.hm-restricted-card>img{width:135px;height:135px;object-fit:cover}.hm-restricted-card h3{font:700 clamp(20px,2vw,27px)/1.15 system-ui,sans-serif;margin:0 0 8px;letter-spacing:-.03em}.hm-restricted-card div>a{display:table;margin-top:17px;padding:11px 14px;background:#cfa6f3;color:#160e1b;font:800 10px/1.3 system-ui,sans-serif;letter-spacing:.07em;text-decoration:none}.hm-restricted-card a:focus-visible{outline:2px solid #fff;outline-offset:4px}.hm-restricted-poster{position:relative;width:180px;flex-shrink:0}.hm-restricted-poster img{width:100%;aspect-ratio:16/9;object-fit:cover}.hm-restricted-poster>span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#cfa6f3;color:#160e1b;border-radius:50%;width:40px;height:40px;display:grid;place-items:center}@media(max-width:1000px){.hm-restricted-grid{grid-template-columns:1fr}}@media(max-width:560px){.hm-restricted-feature{padding:25px 18px 28px}.hm-restricted-card{padding:15px;gap:15px}.hm-restricted-card>img{width:90px;height:90px}.hm-restricted-poster{width:120px}.hm-restricted-card h3{font-size:20px}.hm-restricted-card div>span{font-size:11px}.hm-restricted-card div>a{font-size:9px;padding:10px}.hm-restricted-heading>span{font-size:12px}}";
const feature = listenFeature + restrictedFeature + notice;
// Marker header: set once the promo has been applied, so a second layer
// (the Pages _worker.js plus this route Worker) never inserts it twice.
export const PROMO_HEADER = 'x-hm-homepage-promo';

export function isHomepagePath(pathname) {
  return pathname === '/' || pathname === '/index.html';
}

// Applies the homepage promo to an HTML response. Query strings are irrelevant:
// callers decide by pathname only. Non-HTML, non-2xx and already-promoted
// responses are returned unchanged.
export function applyHomepagePromo(upstream) {
  const type = upstream.headers.get('content-type') || '';
  if (!upstream.ok || !type.includes('text/html') || upstream.headers.has(PROMO_HEADER)) return upstream;
  const inserted = {done:false, nav:false, menu:false};
  const rewritten = new HTMLRewriter()
    .on('head', {element(e) {e.append('<style id="hm-distribution-alert-css">'+css+restrictedCss+'</style>', {html:true});}})
    .on('nav.hm-masthead .hm-brand', {element(e) {if(!inserted.nav){e.after(mastheadLink,{html:true});inserted.nav=true;}}})
    .on('#hm-site-explore-title', {element(e) {if(!inserted.menu){e.after(menuLink,{html:true});inserted.menu=true;}}})
    .on('nav.hm-masthead', {element(e) {if(!inserted.done){e.after(feature,{html:true});inserted.done=true;}}})
    .on('main', {element(e) {if(!inserted.done){e.before(feature,{html:true});inserted.done=true;}}})
    .transform(upstream);
  const out = new Response(rewritten.body, rewritten);
  out.headers.set(PROMO_HEADER, '1');
  // The body differs from the static asset, so its validators no longer apply.
  out.headers.delete('content-length');
  out.headers.delete('etag');
  return out;
}

// Standalone route Worker (heavymoose-release-notice). The Pages _worker.js now
// applies the same promo for every query-string variant; this Worker passes
// responses that already carry PROMO_HEADER straight through, and still applies
// the promo itself if Pages is rolled back to a build without it.
export default {
  async fetch(req) {
    const u = new URL(req.url);
    const preview = u.pathname === '/hm-notice-preview';
    if (!preview && !isHomepagePath(u.pathname)) return fetch(req);
    if (preview) u.pathname = '/';
    const upstream = await fetch(preview ? new Request(u.toString(), req) : req);
    return applyHomepagePromo(upstream);
  }
};
