import type { PoseName } from '../three/camera.ts'

export type CircuitStage = 'pre' | 'rectifier' | 'follower' | 'comparator'

// which stage each camera pose highlights
export const POSE_STAGE: Partial<Record<PoseName, CircuitStage>> = {
  mic: 'pre',
  pre: 'pre',
  rectifier: 'rectifier',
  follower: 'follower',
  comparator: 'comparator',
  led: 'comparator',
}
