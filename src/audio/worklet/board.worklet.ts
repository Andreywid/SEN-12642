import { BoardChain, createChainOut, type ChainOut } from '../../model/chain.ts'
import { DEFAULT_PARAMS, audioBias, fullScalePa, type BoardParams } from '../../model/params.ts'
import type { FromWorklet, MonitorWhat, SourceKind, ToWorklet } from '../messages.ts'
import { FrameBuilder } from './frame-builder.ts'
import { GateCapture } from './gate-capture.ts'
import { ToneGenerator } from './tone-generator.ts'
import { ToneProbe } from './tone-probe.ts'

// speakers play pressure through a soft limit: 4 Pa is near full scale
const MONITOR_PA = 4

class BoardProcessor extends AudioWorkletProcessor {
  private params: BoardParams = { ...DEFAULT_PARAMS }
  private readonly chain = new BoardChain(sampleRate, this.params)
  private readonly tone = new ToneGenerator(sampleRate)
  private readonly frames = new FrameBuilder(sampleRate)
  private readonly capture = new GateCapture(sampleRate)
  private probe: ToneProbe | null = null
  private capacity = 0
  private out: ChainOut = createChainOut(0)
  private toneBuffer = new Float32Array(0)
  private inputBuffer = new Float32Array(0)
  private source: SourceKind = 'input'
  private toneStart = 0
  private monitorGain = 0
  private monitorWhat: MonitorWhat = 'source'
  private sampleIndex = 0
  private epoch = 0
  private gateOn = false

  constructor() {
    super()
    this.grow(128)
    this.applyParams(this.params)
    this.port.onmessage = (e: MessageEvent<ToWorklet>) => this.onMessage(e.data)
  }

  private grow(n: number): void {
    this.capacity = n
    this.out = createChainOut(n)
    this.toneBuffer = new Float32Array(n)
    this.inputBuffer = new Float32Array(n)
  }

  private applyParams(p: BoardParams): void {
    this.params = p
    this.chain.setParams(p)
  }

  private onMessage(msg: ToWorklet): void {
    switch (msg.type) {
      case 'params':
        this.applyParams(msg.params)
        break
      case 'source':
        this.source = msg.kind
        break
      case 'tone': {
        const { type: _, ...tone } = msg
        this.tone.set(tone)
        this.toneStart = this.sampleIndex
        break
      }
      case 'capture':
        this.capture.arm()
        break
      case 'reset':
        // a scene starts: board at rest and tone from its first sample
        this.frames.reset()
        this.chain.reset()
        this.tone.restart()
        this.toneStart = this.sampleIndex
        this.epoch += 1
        // the board restarts at rest: no edge for the jump back to GATE low
        this.gateOn = false
        this.probe = msg.probe ? new ToneProbe(sampleRate, msg.probe) : null
        break
      case 'listen':
        this.monitorGain = msg.gain
        this.monitorWhat = msg.what
        break
      case 'recycle':
        this.frames.recycle(msg.buffer)
        break
    }
  }

  private post(msg: FromWorklet, transfer: Transferable[]): void {
    this.port.postMessage(msg, transfer)
  }

  // pressure in Pa for each sample of the block, whatever the source
  private pressure(input: Float32Array | undefined, n: number): Float32Array {
    if (this.source === 'tone') {
      this.tone.render(this.toneBuffer, n)
      return this.toneBuffer
    }
    const scale = this.source === 'pa' ? 1 : fullScalePa(this.params)
    for (let i = 0; i < n; i++) this.inputBuffer[i] = input && i < input.length ? input[i] * scale : 0
    return this.inputBuffer
  }

  private monitor(output: Float32Array, pressure: Float32Array, n: number): void {
    const g = this.monitorGain
    if (g === 0) output.fill(0)
    else if (this.monitorWhat === 'audio') {
      const bias = audioBias(this.params)
      for (let i = 0; i < n; i++) output[i] = (this.out.audio[i] - bias) * 0.4 * g
    } else for (let i = 0; i < n; i++) output[i] = Math.tanh(pressure[i] / MONITOR_PA) * g
  }

  private runProbe(n: number): void {
    if (!this.probe || this.source !== 'tone') return
    // the tone was already rendered, so its counter points past this block
    const reading = this.probe.feed(this.out, this.tone.sample - n, n)
    if (!reading) return
    this.probe = null
    this.post(reading, [reading.wave.buffer])
  }

  // GATE edges at sample precision, and the capture that starts on a rising one
  private scanGate(n: number): void {
    const threshold = (this.params.gateHigh + this.params.gateLow) / 2
    for (let i = 0; i < n; i++) {
      const on = this.out.gate[i] > threshold
      if (on !== this.gateOn) {
        this.frames.addEdge(this.sampleIndex + i, on)
        if (on) this.capture.rising(this.sampleIndex + i)
        this.gateOn = on
      }
      const record = this.capture.write(this.out, i)
      if (record) this.post(record, [record.audio.buffer, record.env.buffer, record.gate.buffer])
    }
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0]?.[0]
    const input = inputs[0]?.[0]
    const n = output?.length ?? input?.length ?? 128
    if (n > this.capacity) this.grow(n)
    this.frames.open(this.sampleIndex)

    const pressure = this.pressure(input, n)
    let pPeak = 0
    for (let i = 0; i < n; i++) pPeak = Math.max(pPeak, Math.abs(pressure[i]))
    this.chain.processBlock(pressure, 'pressure', n, this.out, this.sampleIndex / sampleRate)

    if (output) this.monitor(output, pressure, n)
    this.runProbe(n)
    this.scanGate(n)
    const frame = this.frames.write(this.out, n, pPeak, {
      toneT0: this.toneStart / sampleRate,
      toneLevel: this.source === 'tone' ? this.tone.level() : -Infinity,
      epoch: this.epoch,
    })
    if (frame) this.post(frame, [frame.audioMin.buffer])
    this.sampleIndex += n
    return true
  }
}

registerProcessor('sen12642', BoardProcessor)
