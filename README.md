# One Practice Room

A small, installable web app for music practice: a **metronome**, a **tuner**, a harmonic **drone** and an audio **player**, side by side. They can run at the same time, and the app works offline.

It is completely free and its source code is available (non-commercial license, see below): you can use it online or install it on your device. No ads, no tracking, no cookies. Settings are stored locally on your device.

<p align="center">
  <br>
  <a href="https://mpascucci.github.io/practice-room/app"><img src="https://img.shields.io/badge/-Open_the_app-2b6cb0?style=for-the-badge" alt="Open the app"></a>
  <br><br>
</p>

<p align="center">
  <a href="screenshots/zoom/metronome.svg"><picture>
    <source media="(prefers-color-scheme: light)" srcset="screenshots/light/metronome.png">
    <img src="screenshots/metronome.png" alt="Metronome" width="150">
  </picture></a>
  &nbsp;&nbsp;
  <a href="screenshots/zoom/drone.svg"><picture>
    <source media="(prefers-color-scheme: light)" srcset="screenshots/light/drone.png">
    <img src="screenshots/drone.png" alt="Drone" width="150">
  </picture></a>
  &nbsp;&nbsp;
  <a href="screenshots/zoom/tuner.svg"><picture>
    <source media="(prefers-color-scheme: light)" srcset="screenshots/light/tuner.png">
    <img src="screenshots/tuner.png" alt="Tuner" width="150">
  </picture></a>
  &nbsp;&nbsp;
  <a href="screenshots/zoom/player.svg"><picture>
    <source media="(prefers-color-scheme: light)" srcset="screenshots/light/player.png">
    <img src="screenshots/player.png" alt="Player" width="150">
  </picture></a>
</p>

<p align="center">
  <a href="screenshots/zoom/rhythm.svg"><picture>
    <source media="(prefers-color-scheme: light)" srcset="screenshots/light/rhythm.png">
    <img src="screenshots/rhythm.png" alt="Rhythm practice: random accent" width="150">
  </picture></a>
  &nbsp;&nbsp;
  <a href="screenshots/zoom/ear-grades.svg"><picture>
    <source media="(prefers-color-scheme: light)" srcset="screenshots/light/ear-grades.png">
    <img src="screenshots/ear-grades.png" alt="Ear training: tonal grades" width="150">
  </picture></a>
  &nbsp;&nbsp;
  <a href="screenshots/zoom/ear-chords.svg"><picture>
    <source media="(prefers-color-scheme: light)" srcset="screenshots/light/ear-chords.png">
    <img src="screenshots/ear-chords.png" alt="Ear training: chords" width="150">
  </picture></a>
  &nbsp;&nbsp;
  <a href="screenshots/zoom/seyir.svg"><picture>
    <source media="(prefers-color-scheme: light)" srcset="screenshots/light/seyir.png">
    <img src="screenshots/seyir.png" alt="Patterns: seyir of maqam Rast" width="150">
  </picture></a>
</p>


## Features

- **Metronome**: an adjustable click with:
  - Tap tempo
  - Enter a custom beat sequence (e.g. `2 2 3`)
  - Click/Instrument/Percussion sounds
  - Play a chord structure
  - Split a beat into 2–6 parts (long press a beat) and choose the sound of each part
- **Drone**: a sustained pedal note with
  - Selectable note and octave
  - Instrument presets, and your own saved presets
  - Spectrometer to visualize the sound harmonics.
- **Tuner** (in the Drone tab)
  - Western temperaments (just, Pythagorean, meantone, Werckmeister, Kirnberger, Vallotti)
  - Ottoman (Holdrian 53-komma) and Arabic quarter-tone systems.
  - Reference note per temperament, or record it from a note you play
- **Player**: open or record an audio file.
  - Waveform you can zoom (pinch or mouse wheel)
  - Change speed without changing the pitch
  - Transpose up or down by up to an octave without changing the speed
  - A–B loop
  - Speed-up: raise the speed by a few percent every N loops, from a start speed up to a target
  - Record a take with the microphone
  - Files stay on your device
- **Tabs with transport**: each app has its own play/stop button in the top bar, so you can start and stop either one without switching tabs.
- **Per-app volume**: a volume button on each tab sets the level of the metronome, drone and player independently.
- **Languages**: English, Italian, French, Spanish, German, Portuguese and Turkish; follows the browser language, or pick one in the footer.
- **Responsive design**: works on phones, tablets and desktops.
- **Installable app**: Install and use offline on PC or mobile device.

## Exercise Mode
Double-click the metronome or Tuner buttons on the top of the app to practice **rhythm** or **ear training**.


## Install
1. Open the app: <https://mpascucci.github.io/practice-room/app>
2. Click the install button in the footer of the application, or add it to your home screen from the browser menu.

Once installed, One Practice Room will work offline and you can use it without an internet connection.

## Credits

Some of the percussion sounds are taken from [Freesound](https://freesound.org/), and each has its own license; see [CREDITS.md](app/CREDITS.md).

## AI disclaimer

This project was built with the help of AI coding tools (Claude Code). The code has been tested by the author, but it comes with no warranty; see the license below.

## License

Copyright &copy; 2026 Marco Pascucci.

This software is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE): you are free to use, modify and share it for any non-commercial purpose. Commercial use requires a separate license from the author. The sound samples are under their own licenses; see [CREDITS.md](app/CREDITS.md).
