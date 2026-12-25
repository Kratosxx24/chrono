# Chrono

![Chrono screenshot](.github/screenshot.png)

A timer, stopwatch, clock and life countdown that are nice to look at. Plain HTML, CSS and JS. No build step and no dependencies.

**Live:** https://kratosxx24.github.io/chrono/

## Modes

- **Timer**: counts down, or up to a target. Set it with spinners (scroll, arrow keys or type) or one-tap presets. Add a minute while it runs. When it hits zero it plays a bell chime and keeps counting overtime (`+00:12`) until you stop it. The last 10 seconds turn red.
- **Intervals**: Pomodoro (4 × 25/5 with a 15 minute long break) and Tabata (8 × 20 s/10 s), next to the timer presets. A strip shows every step, a short cue marks each change, and you can pause, skip or go back.
- **Stopwatch**: centisecond precision and laps, each with a bar graph. The fastest lap is marked green and the slowest red.
- **Clock**: 12 or 24 hour, seconds on or off (the colon blinks when they're off), and world clocks for up to 12 cities showing the day and time offset.
- **Life**: seconds left until a chosen age (80 by default), counting down live. Below it are one square per year of your life (lived, current, ahead) and real-world numbers: summers, full moons, weekends, sunrises, hours and seconds left. It asks for your birthday the first time (kept on your device); change it or the lifespan in Settings. Not morbid, just perspective.

## Faces

Each mode remembers its own face.

| Face | Look |
|---|---|
| **Halo** | Glowing progress ring with 60 tick marks and thin type |
| **Flip** | Split-flap cards that flip in 3D |
| **Segment** | Seven-segment LCD with ghost segments (a Casio-style LCD in the Paper theme) |
| **Nixie** | Glowing orange cathode tubes behind glass mesh |
| **Analog** | Real clock hands. The timer shows a shrinking wedge; the stopwatch has chronograph subdials |
| **Roll** | Huge thin digits that roll like an odometer, with a progress hairline |

## Themes

Aurora · Ember · Glacier · Verdant · Mono · Paper (light)

## Keyboard

| Key | Action |
|---|---|
| `Space` | Start / pause (stops the alarm too, from any mode) |
| `L` | Lap |
| `B` `N` | Back / next step of an interval |
| `R` | Reset (pause the stopwatch first) |
| `1` `2` `3` `4` | Timer / Stopwatch / Clock / Life |
| `←` `→` | Previous / next face |
| `T` | Next theme |
| `F` | Fullscreen (controls fade out after 3 s of no movement) |
| `S` | Settings |

## More

- Running timers and stopwatches survive a page refresh (saved in `localStorage`), and open tabs stay in sync, with only one of them sounding the alarm.
- The tab title shows the live time, and the alarm rings on time in a background tab. Desktop notifications are optional (Settings).
- Installable as an app, and works offline. Use Install in Settings, or Share → Add to Home Screen on iPhone and iPad. When you push a change, installed copies fetch it next time they open and offer a refresh.
- The screen stays awake while a timer is running (Wake Lock API).
- Respects `prefers-reduced-motion`.

## Run locally

Open `index.html`, or serve the folder:

```bash
python -m http.server 5173
```

Offline mode is off on `localhost` so your edits always show; open `http://localhost:5173/?sw` to try it. If you add a file the app needs, list it in `sw.js`.

The timer engine (`runs.js`) has tests that need nothing installed: `node --test`.

The bundled fonts are under the SIL Open Font License (`fonts/LICENSE.txt`).
