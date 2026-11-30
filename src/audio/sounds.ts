// recordings in public/sounds, credited in public/sounds/CREDITS.md

export interface SoundCredit {
  title: string
  author: string
  license: string
  url: string
}

export interface Sound {
  id: string
  label: string
  short: string
  file: string
  seconds: number
  // pascal at the capsule for a full-scale sample
  paFullScale: number
  peakPa: number
  rmsDbSpl: number
  note: string
  credit: SoundCredit
}

let manifest: Promise<Sound[]> | null = null

export function loadSounds(): Promise<Sound[]> {
  manifest ??= fetch(`${import.meta.env.BASE_URL}sounds/index.json`).then((r) => {
    if (!r.ok) throw new Error(`sounds/index.json: HTTP ${r.status}`)
    return r.json() as Promise<Sound[]>
  })
  return manifest
}
