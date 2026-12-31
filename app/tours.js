// The guided tours (engine: tour.js). One list per tour; the steps are shown in order.
//
// A step: { sel, text, app, place, button }
//   sel    CSS selector of the element to point at (the first visible match). A list of selectors is tried in order:
//          ['#a', '#b'] = #a if shown, else #b.
//   to     optional second selector: the box then goes from `sel` to this element (both pointed at).
//   text   key of the step's text in strings.js (tour… keys, one entry per language).
//   app    look for `sel` in that app's page (its tab); omit it for the top bar and the footer.
//   tracker  the target is in the practice tracker panel: the tour opens it, on the tracker (true) or on 'playlists',
//           and puts it back afterwards.
//   button  key of the text of the button of a single-bubble tour (default: "Got it").
//   place  'above' or 'below' forces the side of the bubble (default: below, above when there is no room).
// A step whose element is missing or hidden is skipped, so one list works on every screen size.
//
// `intro` (one bubble pointing at Help) is shown once, at the first launch. The footer's Help link asks which tour to
// run: the app overview (`shell`), the practice modes (`practice`) or the open tab (the tour named like the app).
// `trackerNews` tells those who had the intro at an earlier launch that the practice tracker is there, once.
// To change a text: edit it in strings.js. To add a step: add a line here and its text in strings.js (all languages).
// To remove or reorder steps: edit the lines.
const TOURS = {
  intro: [
    { sel: '#helpBtn', text: 'tourIntro', place: 'above' },
  ],
  trackerNews: [
    { sel: ['#trackerOpen', '#trackBtn'], text: 'tourTrackerNews', button: 'tourDismiss' },
  ],
  // the app overview: how to get around
  shell: [
    { sel: '.bar', text: 'tourTabs' },
    { sel: '.slot:not([hidden]) .play', text: 'tourPlay' },
    { sel: '.slot:not([hidden]) .vol', text: 'tourVol' },
    // the side panel: its way in (the side rail on large screens, else the footer), then its two views
    { sel: ['#trackerOpen', '#trackBtn'], text: 'tourTracker' },
    { sel: '.l2l-scroll', text: 'tourTrackerCards', tracker: true },
    { sel: '.playlist-body', text: 'tourPlaylists', tracker: 'playlists' },
    // practice mode, with one example (the Drone tab is hidden while ear training is open: its twin then)
    { sel: ['#tab-drone', '#tab-ear'], text: 'tourPracticeMode' },
    { sel: '.copyright', text: 'tourFooter', place: 'above' },
  ],
  // every tab's exercise (the open exercise's tab replaces its app's one)
  practice: [
    { sel: ['#tab-metronome', '#tab-rhythm'], text: 'tourPracticeRhythm' },
    { sel: ['#tab-drone', '#tab-ear'], text: 'tourPracticeEar' },
    { sel: ['#tab-player', '#tab-patterns'], text: 'tourPracticePatterns' },
    { sel: ['.slot[data-app="metronome"] .twin', '.slot[data-app="rhythm"] .twin'], text: 'tourTwinBtn' },   // large displays only
  ],
  metronome: [
    { app: 'metronome', sel: '#measures', text: 'tourBeats' },
    { app: 'metronome', sel: '#measures', text: 'tourParts' },
    { app: 'metronome', sel: '.stepper:has(#tempo)', text: 'tourTempo' },
    { app: 'metronome', sel: '#tempoMult', text: 'tourMult' },
    { app: 'metronome', sel: '#tap', text: 'tourTap' },
    { app: 'metronome', sel: '#editSeq', text: 'tourSeq' },
    { app: 'metronome', sel: '#structBtn', text: 'tourStruct' },
    { app: 'metronome', sel: '.mode-toggle', text: 'tourSound' },
    { app: 'metronome', sel: '.mode-toggle', text: 'tourSoundSettings' },
    { app: 'metronome', sel: '#presetsBtn', text: 'tourPresets' },
  ],
  rhythm: [
    { app: 'rhythm', sel: '#pad', text: 'tourPad' },
    { app: 'rhythm', sel: '#mic', text: 'tourRhythmMic' },
    { app: 'rhythm', sel: '#calibBtn', text: 'tourCalib' },
  ],
  drone: [
    { app: 'drone', sel: '#note', text: 'tourNote' },
    { app: 'drone', sel: '#harmWrap', text: 'tourHarm' },
    { app: 'drone', sel: '#tunerToggle', text: 'tourTuner' },
  ],
  // the steps of the open exercise only (the others' controls are hidden, so skipped)
  ear: [
    { app: 'ear', sel: ['[role="tablist"]', '.tab-select'], text: 'tourExercise' },   // small screens: the list
    { app: 'ear', sel: '#settings', text: 'tourEarSettings' },
    { app: 'ear', sel: '#dynMeter', text: 'tourDynMeter' },   // Dynamics
    { app: 'ear', sel: '#replay', text: 'tourReplay' },
    { app: 'ear', sel: '.dlg-panel:not(.off) .answers', text: 'tourAnswers' },
    { app: 'ear', sel: '#drone', text: 'tourEarDrone' },
    { app: 'ear', sel: '#dirBtn', text: 'tourEarRandom' },   // Modes
    { app: 'ear', sel: '#mic', text: 'tourEarMic' },
    { app: 'ear', sel: '#dynMic', text: 'tourDynMic' },   // Dynamics
    { app: 'ear', sel: '#calibBtn', text: 'tourDynCalib' },
  ],
  patterns: [
    { app: 'patterns', sel: ['#scaleRow', '#settingsSum'], text: 'tourPatScale' },   // short screens: its line
    { app: 'patterns', sel: ['#genRow', '#genSum'], text: 'tourPatGen' },
    { app: 'patterns', sel: '#tempoRow', text: 'tourPatTempo' },
    { app: 'patterns', sel: '#patternNotes', text: 'tourPatNotes' },
    { app: 'patterns', sel: '#dirBtn', text: 'tourPatDir' },
    { app: 'patterns', sel: '.transport > .play', text: 'tourPatPlay' },
    // Seyir (only the open tab's steps are shown)
    { app: 'patterns', sel: '#seyirRow', text: 'tourSeyirRow' },
    { app: 'patterns', sel: '#seyirChart', text: 'tourSeyirChart' },
    { app: 'patterns', sel: '#drone', text: 'tourSeyirDrone' },
    { app: 'patterns', sel: '#mic', text: 'tourSeyirMic' },
  ],
  player: [
    { app: 'player', sel: '.open', text: 'tourOpen' },
    { app: 'player', sel: '#rec', text: 'tourRec' },
    { app: 'player', sel: '.wave', text: 'tourWave' },
    { app: 'player', sel: ['.zoom-bar', '#zoomQuick'], text: 'tourZoom' },   // small screens: beside the title
    { app: 'player', sel: '.edit-bar', text: 'tourCut' },   // large screens only
    { app: 'player', sel: '#loopIntro', text: 'tourPlayerIntro' },
    { app: 'player', sel: '#addMarker', text: 'tourMarker' },
    { app: 'player', sel: '#transposePanel', text: 'tourTranspose' },
    { app: 'player', sel: '#speedPanel', text: 'tourSpeed' },
    { app: 'player', sel: ['#setA', '#armLoop'], to: '#setB', text: 'tourLoopPoints' },
    { app: 'player', sel: ['.loop-switch', '#loopOn'], text: 'tourLoopSwitch' },
    { app: 'player', sel: '#loopSpeedUp', text: 'tourLoopSpeed' },
    { app: 'player', sel: '#metroLink', text: 'tourMetroLink' },
  ],
};
