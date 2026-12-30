# VHS Blacky

Drop a video in, get a worn VHS tape out. One Windows file, no install, no upload: everything runs on your own graphics card.

**[Download vhs-blacky.exe](https://github.com/mrblacky67/vhs-blacky-exe/releases/latest/download/vhs-blacky.exe)** (1.4 MB)

The teaser, with sound. **It flashes hard.**

https://github.com/user-attachments/assets/465e54d5-4059-4ec4-bf22-af270766305f

![VHS Blacky with a video open](docs/app.png)

## What it does

- **Tears, rainbows and screen colours measured from a real clip.** Every one of its 821 frames was read line by line: how far each line slid, what colour it took, how the screen was lit. The app plays those states back on your video instead of inventing its own.
- **Follows your edit.** It finds the cuts and gives every shot another passage of tape. A 12 fps edit inside a 24 fps file is recognised too, so the tape only changes when your drawing changes.
- **Live preview.** Move a slider and see it at once: screen colour, rainbow, tearing, shake, brightness.
- **Shot by shot.** Click a shot to break it differently, make it fast, or leave it clean.
- **Same file, only broken.** Resolution, frame rate and length stay the same, and the sound is copied bit for bit.
- **Quick.** A 25 second 1080p edit saves in about 2 seconds on an RTX 5060 laptop.

## Use it

1. Open the exe and drop in an MP4 or MOV, or drop the video on the exe's icon.
2. Play with the sliders, or press **Shuffle** for another take.
3. **Save.**

Space plays and pauses, the arrow keys step through the drawings, hold **B** to see the original. English and Indonesian.

Needs Windows 10 or 11 with WebView2, which is normally there already. The exe is not signed, so Windows may ask first: *More info*, then *Run anyway*.

The result flashes hard. Add a warning for people with photosensitive epilepsy when you post it.

## Build it

```
cargo build --release
```

The exe lands in `target/release`. `ui/` holds the page and the engine: `tape-gl.js` draws the tape in WebGL, `mp4.js` reads and writes MP4 without a library, `plan.js` finds cuts and picks passages, `tape-data.js` is the measured tape. `src/main.rs` is the window around it.

## Credits

The look comes from a clip by **endomura** on Instagram. Only measurements of it are in here, no pictures and no sound.

---

### Bahasa Indonesia

Masukin video, keluar jadi pita VHS rusak. Satu file .exe, nggak perlu install, videonya nggak dikirim ke mana-mana. Buka aplikasinya, taruh MP4 atau MOV, atur, lalu **Simpan**. Bahasanya bisa diganti di pojok kanan atas.
