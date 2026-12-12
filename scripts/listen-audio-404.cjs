'use strict';
// Missing files under /assets/audio/ must answer 404 (Pages serves the nearest 404.html with
// Cache-Control: no-store), never the SPA index.html fallback that a CDN could cache as "audio".
// There is deliberately no top-level 404.html, so every other unknown route keeps the SPA fallback.
const fs=require('node:fs'),path=require('node:path');
const AUDIO_404_PATH='assets/audio/404.html';
const AUDIO_404_HTML='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Audio not found</title></head><body><p>Audio file not found.</p></body></html>\n';
function writeAudioNotFound(outDir){const target=path.join(outDir,...AUDIO_404_PATH.split('/'));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,AUDIO_404_HTML);return target;}
module.exports={AUDIO_404_PATH,AUDIO_404_HTML,writeAudioNotFound};
