export interface SceneInfo {
  n: number
  short: string
  // where the scene sits in the slide deck
  chip: string
}

export const SCENES: SceneInfo[] = [
  { n: 1, short: 'Palma', chip: 'Produto' },
  { n: 2, short: 'Ganho', chip: 'Circuito 1 · Desempenho' },
  { n: 3, short: 'Ripple', chip: 'Circuito 1 · Desempenho' },
  { n: 4, short: 'C4', chip: 'Circuito 2 · Desempenho' },
  { n: 5, short: 'Histerese', chip: 'Circuito 2 · Desempenho' },
  { n: 6, short: 'Validação', chip: '' },
]
