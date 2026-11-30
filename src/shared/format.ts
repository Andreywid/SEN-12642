// pt-BR number formatting used by every readout

export const num = (v: number, digits: number): string =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })

export const upTo = (v: number, digits: number): string => v.toLocaleString('pt-BR', { maximumFractionDigits: digits })

export const volts = (v: number): string => (Math.abs(v) < 1 ? `${num(v * 1e3, 0)} mV` : `${num(v, 2)} V`)

export const EMPTY = '…'
