# Notification sound for pi

A local [pi](https://pi.dev/) extension that plays **Tap** from Raphael Salaja's [Minimal](https://audio.raphaelsalaja.com/library/minimal) sound palette whenever the agent has fully finished working.

The extension listens for pi's `agent_settled` event, so it plays once after retries, automatic compaction, and queued follow-up work have all finished—not between intermediate agent runs.

## Install

```bash
pi install ~/Documents/pi-notification-sound
```

Then restart pi. If pi is already open, run `/reload`.

Test playback inside pi:

```text
/notification-sound
```

`/notification-sound test` works too.

## Audio-player support

The extension starts the first available player without blocking pi:

- **macOS:** built-in `afplay`
- **Windows:** Windows PowerShell or PowerShell, using `System.Media.SoundPlayer`
- **Linux / other Unix:** `paplay`, `pw-play`, `aplay`, `canberra-gtk-play`, `termux-media-player`, `ffplay`, `mpv`, or SoX `play`

The 16-bit mono WAV is bundled, so playback does not require network access or an npm runtime dependency.

## Try without installing

```bash
pi -e ~/Documents/pi-notification-sound
```

## Uninstall

```bash
pi remove ~/Documents/pi-notification-sound
```

Restart pi after removal, or run `/reload` in an open session.

## Sound attribution

`assets/notification.wav` was rendered from the `tap` definition in **Minimal v1.0.0**, created by Raphael Salaja and distributed under the MIT License. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Test

```bash
cd ~/Documents/pi-notification-sound
npm test
```
