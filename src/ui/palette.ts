// colours of the slide deck, on white for the projector
export const PALETTE = {
  audio: '#8e8889',
  envelope: '#db1e2f',
  envelopeIdeal: '#8e8889',
  gate: '#231f20',
  n6: '#231f20',
  n6Negative: '#ee7f89',
  vcc: '#6d45b8',
  sound: '#231f20',
  background: '#ffffff',
} as const

// light versions of the signal colours, visible on the red board
export const BOARD = {
  sound: '#ffffff',
  audio: '#e4dfe0',
  envelope: '#ff6a75',
  gate: '#ffffff',
  n6: '#f6d5d8',
  vcc: '#c9a8ff',
  ring: '#231f20',
} as const

// neutral interface tones, matching the variables in src/styles/base.css
export const UI = {
  panel: '#f6f4f5',
  panelEdge: '#d6d1d2',
  grid: '#e7e3e4',
  gridStrong: '#b5afb0',
  text: '#231f20',
  textDim: '#5a5556',
  threshold: '#231f20',
  bad: '#c4111f',
  plate: 'rgba(255, 255, 255, 0.92)',
} as const
