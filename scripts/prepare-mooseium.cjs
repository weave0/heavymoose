#!/usr/bin/env node
'use strict';
// Stage the owner-approved Mooseium release. Default is a read-only audit.
// node scripts/prepare-mooseium.cjs --source <extracted R3 directory> [--apply]
// Never uploads, transcodes, renames, overwrites or deletes source recordings.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const ROOT = path.resolve(__dirname, '..');
const PLAN = path.join(ROOT, 'listen', 'staging', 'approved-mooseium-release.json');
const CATALOG = path.join(ROOT, 'listen', 'catalog.json');
const PINS = path.join(ROOT, 'listen', 'media-assets.json');
const ALBUM = 'mooseium';
const ARTIST = 'heavy-moose';
const AUDIO_PREFIX = 'assets/audio/listen/heavy-moose/mooseium/';
const COVER_PATH = 'assets/images/listen/mooseium.png';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fileHash = file => sha(fs.readFileSync(file));
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
function fail(message) { throw new Error(message); }
function options(argv) {
  const out = { source: null, apply: false, help: false };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (seen.has(arg)) fail('Repeated option: ' + arg);
    seen.add(arg);
    if (arg === '--source') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) fail('--source requires the extracted album directory');
      out.source = path.resolve(argv[++i]);
    } else if (arg === '--apply') out.apply = true;
    else if (arg === '--help') out.help = true;
    else fail('Unknown option: ' + arg);
  }
  if (!out.help && !out.source) fail('Pass --source <extracted R3 directory>; omit --apply for a read-only audit');
  return out;
}
function unique(items, label, key = x => x) {
  const found = new Set();
  for (const item of items) {
    const value = key(item);
    if (typeof value !== 'string' || !value || found.has(value)) fail('Invalid or duplicate ' + label + ': ' + value);
    found.add(value);
  }
}
function validateAsset(asset, expectedTarget) {
  if (!asset || asset.relativeTarget !== expectedTarget) fail('Unexpected release destination: ' + asset?.relativeTarget);
  if (typeof asset.sourceFile !== 'string' || !asset.sourceFile || /[\\/:*?"<>|\0]/.test(asset.sourceFile) || asset.sourceFile === '.' || asset.sourceFile === '..') fail('Source must be a simple filename');
  if (!Number.isSafeInteger(asset.bytes) || asset.bytes <= 0 || asset.bytes > 25 * 1024 * 1024) fail('Invalid approved size for ' + asset.sourceFile);
  if (typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asset.sha256)) fail('Invalid approved SHA-256 for ' + asset.sourceFile);
}
function validatePlan(plan) {
  if (!plan || plan.schemaVersion !== 1 || plan.artistId !== ARTIST || plan.album?.id !== ALBUM || plan.album.artistId !== ARTIST || plan.album.title !== 'Mooseium') fail('Not the approved Mooseium plan');
  if (plan.album.releaseDate !== '2026-12-02' || plan.album.appExclusive !== true || plan.album.exclusiveReleaseNumber !== 1 || plan.downloadAllowed !== false) fail('Release date, exclusivity or download restrictions changed');
  if (!Array.isArray(plan.tracks) || plan.tracks.length !== 18 || plan.trackCount !== plan.tracks.length || plan.album.expectedTracks !== plan.tracks.length) fail('Mooseium requires its complete approved 18-track sequence');
  if (plan.album.cover !== './' + COVER_PATH) fail('Album artwork destination changed');
  validateAsset(plan.cover, COVER_PATH);
  plan.tracks.forEach((track, index) => {
    const number = index + 1;
    if (track.number !== number || track.id !== `${ARTIST}-${ALBUM}-${number}` || track.downloadAllowed !== false) fail('Track identity, order or permissions changed at ' + number);
    if (typeof track.title !== 'string' || !track.title.trim() || !Number.isFinite(track.durationSeconds) || track.durationSeconds <= 0) fail('Invalid track metadata at ' + number);
    validateAsset(track, AUDIO_PREFIX + String(number).padStart(2, '0') + '.mp3');
  });
  if (plan.tracks[0].title !== 'Poofs For Blazin') fail('The approved opening recording changed');
  if (!isDeepStrictEqual(plan.album.tracks, plan.tracks.map(track => track.id))) fail('Album sequence differs from the approved track sequence');
  unique(plan.tracks, 'track hash', item => item.sha256);
  unique([plan.cover, ...plan.tracks], 'source filename', item => item.sourceFile.toLowerCase());
}
function targetPath(relative) {
  const target = path.resolve(ROOT, relative);
  if (!target.startsWith(ROOT + path.sep)) fail('Destination escapes the repository');
  // Do not follow a destination symlink/junction outside the source checkout.
  const segments = path.relative(ROOT, target).split(path.sep);
  let current = ROOT;
  for (const segment of segments) {
    current = path.join(current, segment);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) fail('Refusing destination symlink: ' + relative);
  }
  return target;
}
function verifyFile(file, expected, label) {
  const info = fs.lstatSync(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size !== expected.bytes || fileHash(file) !== expected.sha256) fail(label + ' differs from approved bytes: ' + expected.sourceFile);
}
function buildCatalog(plan, catalog, pins) {
  if (!catalog || !Array.isArray(catalog.artists) || !Array.isArray(catalog.albums) || !Array.isArray(catalog.tracks) || !Array.isArray(pins)) fail('Invalid existing catalog or media pins');
  unique(catalog.artists, 'artist ID', item => item.id);
  unique(catalog.albums, 'album ID', item => item.id);
  unique(catalog.tracks, 'track ID', item => item.id);
  unique(catalog.tracks, 'track path', item => String(item.src).toLowerCase());
  unique(pins, 'pin path', item => item.path?.toLowerCase());
  if (!catalog.artists.some(artist => artist.id === ARTIST)) fail('Heavy Moose artist is missing from this catalog');
  const tracks = plan.tracks.map(track => ({
    id: track.id, albumId: ALBUM, artistId: ARTIST, title: track.title,
    src: './' + track.relativeTarget, downloadAllowed: false, metadataStatus: 'artist-approved'
  }));
  const album = catalog.albums.find(item => item.id === ALBUM);
  if (catalog.albums.some(item => item.id !== ALBUM && (String(item.id).toLowerCase() === ALBUM || String(item.title).trim().toLowerCase() === 'mooseium'))) fail('Mooseium already exists under a conflicting album identity');
  if (album && !isDeepStrictEqual(album, plan.album)) fail('Existing Mooseium album metadata conflicts with this release');
  const incomingIds = new Set(tracks.map(track => track.id));
  const incomingPaths = new Set(tracks.map(track => track.src.toLowerCase()));
  const existingTracks = catalog.tracks.filter(track => track.albumId === ALBUM || incomingIds.has(track.id) || incomingPaths.has(String(track.src).toLowerCase()));
  if (album) {
    if (existingTracks.length !== tracks.length || !tracks.every(track => existingTracks.some(old => isDeepStrictEqual(old, track)))) fail('Existing Mooseium track identity, metadata or permissions conflict');
  } else if (existingTracks.length) fail('Track IDs or paths are already in use without the approved Mooseium album');
  for (const old of catalog.albums) {
    if (old.id !== ALBUM && Array.isArray(old.tracks) && old.tracks.some(id => incomingIds.has(id))) fail('Another album references a Mooseium track ID');
    if (old.id !== ALBUM && String(old.cover).toLowerCase() === ('./' + COVER_PATH).toLowerCase()) fail('Mooseium cover path is already used by another album');
  }
  const newPins = plan.tracks.map(track => ({ path: track.relativeTarget, bytes: track.bytes, sha256: track.sha256 }));
  const pinsByPath = new Map(pins.map(pin => [pin.path.toLowerCase(), pin]));
  for (const pin of newPins) {
    const old = pinsByPath.get(pin.path.toLowerCase());
    if (old && !isDeepStrictEqual(old, pin)) fail('Existing media pin conflicts: ' + pin.path);
    if (pins.some(other => other.sha256 === pin.sha256 && other.path !== pin.path)) fail('Recording duplicates another pinned source: ' + pin.path);
  }
  return {
    catalog: album ? catalog : { ...catalog, albums: [plan.album, ...catalog.albums], tracks: [...catalog.tracks, ...tracks] },
    pins: [...pins, ...newPins.filter(pin => !pinsByPath.has(pin.path.toLowerCase()))],
    alreadyCatalogued: Boolean(album)
  };
}
function main() {
  const opt = options(process.argv.slice(2));
  if (opt.help) { console.log('node scripts/prepare-mooseium.cjs --source <extracted R3 directory> [--apply]\nDefault: verify the entire release and existing destinations without writing. --apply stages byte-identical copies and metadata; it never publishes.'); return; }
  if (!fs.statSync(opt.source).isDirectory()) fail('Source is not a directory');
  for (const relative of ['listen/catalog.json', 'listen/media-assets.json', 'listen/staging/approved-mooseium-release.json']) targetPath(relative);
  const planBytes = fs.readFileSync(PLAN);
  const plan = JSON.parse(planBytes);
  validatePlan(plan);
  const before = new Map([[CATALOG, fs.readFileSync(CATALOG)], [PINS, fs.readFileSync(PINS)]]);
  const catalog = JSON.parse(before.get(CATALOG));
  const pins = JSON.parse(before.get(PINS));
  const next = buildCatalog(plan, catalog, pins);
  const assets = [...plan.tracks, plan.cover].map(asset => ({ ...asset, source: path.join(opt.source, asset.sourceFile), target: targetPath(asset.relativeTarget) }));
  // Verify every source and every existing destination before creating any file or directory.
  for (const asset of assets) {
    verifyFile(asset.source, asset, 'Source');
    if (fs.existsSync(asset.target)) verifyFile(asset.target, asset, 'Existing destination');
  }
  const cover = fs.readFileSync(path.join(opt.source, plan.cover.sourceFile));
  if (cover.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') fail('Approved cover is not PNG');
  const summary = { mode: opt.apply ? 'apply' : 'audit', album: plan.album.title, approvedTracks: plan.tracks.length,
    sourceAudioBytes: plan.tracks.reduce((sum, track) => sum + track.bytes, 0), tracksBefore: catalog.tracks.length,
    tracksAfter: next.catalog.tracks.length, pinsBefore: pins.length, pinsAfter: next.pins.length,
    alreadyCatalogued: next.alreadyCatalogued, filesToCopy: assets.filter(asset => !fs.existsSync(asset.target)).length,
    sourcesVerified: assets.length, originalsModified: false, published: false };
  if (!opt.apply) { console.log(JSON.stringify(summary, null, 2)); return; }
  const writes = new Map();
  if (!isDeepStrictEqual(next.catalog, catalog)) writes.set(CATALOG, jsonBytes(next.catalog));
  if (!isDeepStrictEqual(next.pins, pins)) writes.set(PINS, jsonBytes(next.pins));
  // A repeated complete release is a genuine no-op, including metadata file modification times.
  if (summary.filesToCopy === 0 && writes.size === 0) { console.log(JSON.stringify({ ...summary, changed: false }, null, 2)); return; }
  const lockPath = path.join(ROOT, 'listen', '.mooseium-import.lock');
  const lock = fs.openSync(lockPath, 'wx');
  let stage = null;
  const copied = [], replaced = [], createdDirs = [], temporaryMetadata = [];
  function ensureParent(dir) {
    const missing = []; let current = dir;
    while (!fs.existsSync(current)) { missing.push(current); current = path.dirname(current); }
    for (const item of missing.reverse()) { fs.mkdirSync(item); createdDirs.push(item); }
  }
  try {
    stage = fs.mkdtempSync(path.join(os.tmpdir(), 'hm-mooseium-stage-'));
    for (let i = 0; i < assets.length; i++) {
      const asset = assets[i]; asset.staged = path.join(stage, String(i));
      fs.copyFileSync(asset.source, asset.staged, fs.constants.COPYFILE_EXCL);
      verifyFile(asset.staged, asset, 'Staged copy');
    }
    // Detect concurrent source/metadata edits before installing anything in the release tree.
    if (!fs.readFileSync(PLAN).equals(planBytes)) fail('The release plan changed during preparation');
    for (const [file, bytes] of before) if (!fs.readFileSync(file).equals(bytes)) fail('Catalog metadata changed during preparation; retry from the current checkout');
    for (const asset of assets) {
      targetPath(asset.relativeTarget);
      if (fs.existsSync(asset.target)) { verifyFile(asset.target, asset, 'Existing destination'); continue; }
      ensureParent(path.dirname(asset.target));
      fs.copyFileSync(asset.staged, asset.target, fs.constants.COPYFILE_EXCL);
      copied.push(asset.target);
      verifyFile(asset.target, asset, 'Installed destination');
    }
    for (const [file, bytes] of writes) {
      const temp = file + '.mooseium-' + crypto.randomBytes(8).toString('hex') + '.tmp';
      fs.writeFileSync(temp, bytes, { flag: 'wx' }); temporaryMetadata.push(temp);
    }
    let index = 0;
    for (const [file] of writes) { fs.renameSync(temporaryMetadata[index++], file); replaced.push(file); }
    console.log(JSON.stringify({ ...summary, filesCopied: copied.length, metadataFilesWritten: replaced.length, changed: true }, null, 2));
  } catch (error) {
    const rollbackErrors = [];
    for (const file of replaced.reverse()) {
      try { fs.writeFileSync(file, before.get(file)); } catch (restore) { rollbackErrors.push(restore.message); }
    }
    for (const file of copied.reverse()) { try { fs.unlinkSync(file); } catch (restore) { rollbackErrors.push(restore.message); } }
    for (const dir of createdDirs.reverse()) { try { fs.rmdirSync(dir); } catch {} }
    if (rollbackErrors.length) error.message += '; local rollback needs attention: ' + rollbackErrors.join('; ');
    throw error;
  } finally {
    for (const file of temporaryMetadata) if (fs.existsSync(file)) fs.unlinkSync(file);
    if (stage) fs.rmSync(stage, { recursive: true, force: true });
    fs.closeSync(lock); fs.unlinkSync(lockPath);
  }
}
try { main(); } catch (error) { console.error('MOOSEIUM PREPARATION BLOCKED: ' + error.message); process.exitCode = 1; }
