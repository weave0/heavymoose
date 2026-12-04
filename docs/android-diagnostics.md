# Native app playback diagnostics

Optional, bounded, local-only. **On by default in the 0.1.0 test build** so the first real-world tests are
captured; switch off with ⋮ → *Playback diagnostics*.

- Storage: ring buffer of the latest 3,000 events in memory, mirrored to `files/diagnostics.jsonl` in the
  app's private storage and compacted when it doubles (≈1 MB maximum). Cleared with ⋮ → *Clear diagnostics*
  or by uninstalling.
- Export: ⋮ → *Export diagnostics* writes a `.txt` file where you choose (Drive, Downloads, email it yourself).
  Nothing is ever sent automatically — the diagnostics code has no network access.
- No personal data: no account, location, contacts, Bluetooth device names or addresses. Events contain
  catalog track IDs, reason codes, audio output/transport *types*, and controller package names. The export
  header adds app version, Android version and phone make/model so a report can be matched to a device.

## Events

| Area | Events (`e`) and key fields |
|---|---|
| Commands + source | `command` (`cmd`: play, pause, next, previous, seek, shuffle, set_queue…; `source`: controller package, e.g. `com.google.android.projection.gearhead` = Android Auto, `com.android.bluetooth`, `com.android.systemui`, `android`), `media_button` (`key`, `source`, `repeat`), `play_request` (browse ID chosen in car/app), `controller_connected/disconnected`, `browse_root`, `browse`, `search` |
| Track and queue | `transition` (`to`, `reason`: auto/seek/repeat/playlist_changed, `index`, `size`, `shuffle`), `queue_restored`, `shuffle_cycle_start/complete`, `continued_into_library`, `catalog_*` |
| Playback state and failures | `playback_state` (`buffering/ready/ended/idle`, `bufferedMs`), `is_playing`, `player_error` (`code`, `http`, `transient`), `skipped_unplayable`, `current_track_withdrawn` |
| Audio focus | `playback_suppressed` (`transient_audio_focus_loss` = call, alarm, assistant), `audio_focus_restored`, `automatic_pause` (`audio_focus_loss` = another media app) |
| User vs automatic | `user_pause` (explicit, with the `command` that caused it) vs `automatic_pause` (`audio_focus_loss`, `audio_becoming_noisy`, `suppressed_too_long`) |
| Lifecycle | `process_start`, `service_create/destroy`, `service_start_command` (incl. media-button starts), `task_removed`, `foreground_start_not_allowed`, `app_foreground/background`, `screen_off/on`, `device_unlocked`, `playback_resumption` |
| Bluetooth / outputs | `audio_outputs_initial`, `audio_output_connected/disconnected` (`types`: bluetooth_a2dp, ble_headset, usb, wired…), plus `automatic_pause reason=audio_becoming_noisy` on disconnect |
| Network | `network_transport` (wifi/cellular), `network_lost`, `network_available`, `network_retry` (`resume`), `network_recovered` |

## Reading a report after a car test

1. Find `screen_off`, then the `transition` events: `reason":"auto"` means the song ended and the next began
   on its own.
2. A steering-wheel press shows as `media_button` with the key and source, followed by a `command`. If a
   press made another app play, you will instead see `automatic_pause reason=audio_focus_loss` with no
   `media_button` before it — Android routed the key elsewhere.
3. Calls and navigation show as `playback_suppressed` → `audio_focus_restored`.
