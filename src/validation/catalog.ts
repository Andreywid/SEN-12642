export const GROUPS: { title: string; names: string[] }[] = [
  { title: 'Repouso', names: ['silence'] },
  { title: 'Tons de 1 kHz em rajada', names: ['burst_1k_0p1', 'burst_1k_0p2', 'burst_1k_0p5', 'burst_1k_1p0', 'burst_1k_2p0'] },
  { title: 'Frequência', names: ['burst_100_0p5', 'burst_5k_0p5'] },
  { title: 'Sem C4', names: ['noc4_1k_1p0'] },
  { title: 'Ripple de VCC', names: ['ripple_120_10mv', 'ripple_120_16mv', 'ripple_120_30mv'] },
  { title: 'Ganho', names: ['gain1m_1k_80db'] },
  { title: 'Palma sintética', names: ['clap'] },
  { title: 'Sons reais', names: ['real_palmas', 'real_voz', 'real_musica'] },
]

const TITLES: Record<string, string> = {
  silence: 'Silêncio',
  burst_1k_0p1: '1 kHz · 0,1 V em AUDIO',
  burst_1k_0p2: '1 kHz · 0,2 V em AUDIO',
  burst_1k_0p5: '1 kHz · 0,5 V em AUDIO',
  burst_1k_1p0: '1 kHz · 1 V em AUDIO',
  burst_1k_2p0: '1 kHz · 2 V em AUDIO',
  burst_100_0p5: '100 Hz · 0,5 V em AUDIO',
  burst_5k_0p5: '5 kHz · 0,5 V em AUDIO',
  noc4_1k_1p0: 'Seno de 1 V direto em N$6',
  ripple_120_10mv: 'Ripple 120 Hz · 10 mVpp',
  ripple_120_16mv: 'Ripple 120 Hz · 16 mVpp',
  ripple_120_30mv: 'Ripple 120 Hz · 30 mVpp',
  gain1m_1k_80db: 'R17 = 1M sem R3 · 80 dB SPL',
  clap: 'Palma sintética',
  real_palmas: 'Palmas reais (flamenco)',
  real_voz: 'Voz: Dom Casmurro',
  real_musica: 'Jingle Bells (Força Aérea dos EUA)',
}

export const titleOf = (name: string): string => TITLES[name] ?? name
