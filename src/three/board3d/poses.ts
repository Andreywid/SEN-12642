import type { PoseName } from '../camera.ts'

// parts each close-up has to frame
export const POSE_PARTS: Record<Exclude<PoseName, 'overview'>, readonly string[]> = {
  mic: ['MIC1', 'R1', 'C2'],
  pre: ['MIC1', 'R1', 'C2', 'R2', 'R3', 'R17', 'R5', 'R6', 'R19', 'C3', 'IC1'],
  rectifier: ['C4', 'R4', 'D1', 'D2', 'R7', 'R8', 'C1', 'R9'],
  follower: ['R10', 'R18', 'IC1', 'C1'],
  comparator: ['R11', 'R12', 'R13', 'R14', 'R15', 'R16', 'D3', 'SJ1'],
  led: ['D3', 'SJ1', 'R16'],
  vcc: ['JP1', 'R1', 'C3', 'R5', 'R11'],
}
