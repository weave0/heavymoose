# Heavy Moose Listening Room — After Dark

Design-only draft on top of PR #20 (`5d3287e34220be21f055ecc06c29eee6aed12e21`). The owner requested near-black and purple, neon pink, cyan and magenta rather than the inherited lime/green palette. This is a shared visual foundation for music and the future Watch/Cinema area. No new dependencies, artwork recoloring, playback behavior, track metadata or saved-data changes.

- Obsidian #09060F, midnight violet #181025, deep purple #30154B, pink #FF55CD, cyan #52F5EC, ultraviolet #A66CFF.
- Pink identifies primary play and favorites; cyan identifies focus and playback progress. Text contrast is tested; all breakpoint dimensions remain unchanged. Reduced-motion users receive no artwork-hover scaling.
- The PWA theme/splash colors, vector and both indexed PNG icons match. PNG changes alter only the palette and its CRC, preserving the existing icon artwork and image data. Apple home-screen metadata points to the local themed 192px icon, without changing the artist site's shared icon.
- The CSS revision and shell cache advance independently of the station-6 playback code. Existing shell cache assertions move to v11. The catalog, media pins, storage key, player modules and release scripts remain untouched.
- Song Song currently exists as Heavy Moose / Mooseium track `heavy-moose-mooseium-18`. Foxyana artist credit/release needs separate editorial approval and verified artwork/metadata; do not change an existing stable track ID or duplicate/re-upload media as part of this visual change.

## Gate

Do not merge or publish. Run the validate-only CI, mobile/desktop visual acceptance (including a physical phone, full-player dialog, collections, focus and installation), and independent candidate verification. Rebase on the accepted audio repair before packaging a real hydrated 196-track preview. Test the returning-user cache and playback on a physical device. Retain production unchanged and use the existing protected preview/publish entry point.
