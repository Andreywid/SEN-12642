import { DEFAULT_PARAMS, type BoardParams } from '../model/params.ts'
import type { CaptureMessage, FrameMessage, FromWorklet, MonitorWhat, ProbeMessage, ProbeRequest, ToneParams, ToWorklet } from './messages.ts'
import { loadSounds, type Sound } from './sounds.ts'
import workletUrl from './worklet/board.worklet.ts?worker&url'

export type FrameListener = (frame: FrameMessage) => void
export type CaptureListener = (capture: CaptureMessage) => void
export type ProbeListener = (probe: ProbeMessage) => void

export class AudioEngine {
  private ctx: AudioContext | null = null
  private node: AudioWorkletNode | null = null
  private monitor: GainNode | null = null
  private micStream: MediaStream | null = null
  private micNode: MediaStreamAudioSourceNode | null = null
  private wavNode: AudioBufferSourceNode | null = null
  private readonly soundBuffers = new Map<string, AudioBuffer>()
  private soundGain: GainNode | null = null
  private params: BoardParams = { ...DEFAULT_PARAMS }
  private readonly frameListeners = new Set<FrameListener>()
  private readonly captureListeners = new Set<CaptureListener>()
  private readonly probeListeners = new Set<ProbeListener>()
  private starting: Promise<void> | null = null
  private monitorState: { gain: number; what: MonitorWhat } = { gain: 0, what: 'source' }

  get running(): boolean {
    return this.node !== null
  }

  get sampleRate(): number | null {
    return this.ctx?.sampleRate ?? null
  }

  // call from a click so the context can resume
  start(): Promise<void> {
    if (this.node) return Promise.resolve()
    this.starting ??= this.boot().finally(() => {
      this.starting = null
    })
    return this.starting
  }

  private async boot(): Promise<void> {
    // default sample rate: Firefox refuses a mic at another rate
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    const resumed = ctx.resume()
    try {
      await ctx.audioWorklet.addModule(workletUrl)
    } catch (err) {
      await ctx.close()
      throw err
    }
    const node = new AudioWorkletNode(ctx, 'sen12642', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    })
    node.port.onmessage = (e: MessageEvent<FromWorklet>) => this.onMessage(e.data)
    // muted by default to avoid feedback from the mic
    const monitor = new GainNode(ctx, { gain: 0 })
    node.connect(monitor).connect(ctx.destination)
    this.ctx = ctx
    this.node = node
    this.monitor = monitor
    this.post({ type: 'params', params: this.params })
    this.setMonitor(this.monitorState.gain, this.monitorState.what)
    await resumed
    console.info(`[audio] context running at ${ctx.sampleRate} Hz`)
  }

  async useMic(): Promise<MediaTrackSettings | null> {
    const { ctx, node } = this.requireStarted()
    this.disconnectInputs()
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    })
    this.micStream = stream
    this.micNode = new MediaStreamAudioSourceNode(ctx, { mediaStream: stream })
    this.micNode.connect(node)
    const settings = stream.getAudioTracks()[0]?.getSettings() ?? null
    this.post({ type: 'source', kind: 'input' })
    console.info('[audio] microphone settings', settings)
    return settings
  }

  async useWav(file: File, loop = true): Promise<AudioBuffer> {
    const { ctx, node } = this.requireStarted()
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer())
    this.disconnectInputs()
    const source = new AudioBufferSourceNode(ctx, { buffer, loop })
    source.connect(node)
    source.start()
    this.wavNode = source
    this.post({ type: 'source', kind: 'input' })
    return buffer
  }

  // recordings carry their own calibration in pascal, so L_FS does not apply
  async useSound(id: string, loop = true): Promise<Sound> {
    const { ctx, node } = this.requireStarted()
    const sound = (await loadSounds()).find((x) => x.id === id)
    if (!sound) throw new Error(`unknown sound ${id}`)
    let buffer = this.soundBuffers.get(id)
    if (!buffer) {
      const res = await fetch(`${import.meta.env.BASE_URL}sounds/${sound.file}`)
      if (!res.ok) throw new Error(`${sound.file}: HTTP ${res.status}`)
      buffer = await ctx.decodeAudioData(await res.arrayBuffer())
      this.soundBuffers.set(id, buffer)
    }
    this.disconnectInputs()
    const source = new AudioBufferSourceNode(ctx, { buffer, loop })
    const toPa = new GainNode(ctx, { gain: sound.paFullScale })
    source.connect(toPa).connect(node)
    source.start()
    this.wavNode = source
    this.soundGain = toPa
    this.post({ type: 'source', kind: 'pa' })
    return sound
  }

  useTone(tone: ToneParams): void {
    this.requireStarted()
    this.disconnectInputs()
    this.post({ type: 'tone', ...tone })
    this.post({ type: 'source', kind: 'tone' })
  }

  setParams(p: BoardParams): void {
    this.params = p
    if (this.node) this.post({ type: 'params', params: p })
  }

  capture(): void {
    this.post({ type: 'capture' })
  }

  reset(probe?: ProbeRequest): void {
    this.post({ type: 'reset', probe })
  }

  // gain 0 mutes
  setMonitor(gain: number, what: MonitorWhat): void {
    this.monitorState = { gain, what }
    this.post({ type: 'listen', gain, what })
    if (this.monitor && this.ctx) this.monitor.gain.setTargetAtTime(gain > 0 ? 1 : 0, this.ctx.currentTime, 0.02)
  }

  onFrame(cb: FrameListener): () => void {
    this.frameListeners.add(cb)
    return () => this.frameListeners.delete(cb)
  }

  onProbe(cb: ProbeListener): () => void {
    this.probeListeners.add(cb)
    return () => this.probeListeners.delete(cb)
  }

  onCapture(cb: CaptureListener): () => void {
    this.captureListeners.add(cb)
    return () => this.captureListeners.delete(cb)
  }

  async stop(): Promise<void> {
    this.disconnectInputs()
    const ctx = this.ctx
    this.ctx = null
    this.node = null
    this.monitor = null
    if (ctx) await ctx.close()
  }

  private requireStarted(): { ctx: AudioContext; node: AudioWorkletNode } {
    if (!this.ctx || !this.node) throw new Error('AudioEngine.start() must run first')
    return { ctx: this.ctx, node: this.node }
  }

  private disconnectInputs(): void {
    this.micNode?.disconnect()
    this.micNode = null
    this.micStream?.getTracks().forEach((t) => t.stop())
    this.micStream = null
    if (this.wavNode) {
      this.wavNode.stop()
      this.wavNode.disconnect()
      this.wavNode = null
    }
    this.soundGain?.disconnect()
    this.soundGain = null
  }

  private post(msg: ToWorklet, transfer: Transferable[] = []): void {
    this.node?.port.postMessage(msg, transfer)
  }

  private onMessage(msg: FromWorklet): void {
    if (msg.type === 'frame') {
      // listeners copy synchronously, then the buffer is returned
      for (const cb of this.frameListeners) cb(msg)
      const buffer = msg.audioMin.buffer
      if (buffer instanceof ArrayBuffer) this.post({ type: 'recycle', buffer }, [buffer])
    } else if (msg.type === 'probe') {
      for (const cb of this.probeListeners) cb(msg)
    } else {
      for (const cb of this.captureListeners) cb(msg)
    }
  }
}
