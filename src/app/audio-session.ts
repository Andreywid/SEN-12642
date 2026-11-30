import type { AudioEngine } from '../audio/engine.ts'
import { setPressed } from '../shared/dom.ts'
import { num } from '../shared/format.ts'
import type { Controls } from '../ui/controls/controls.ts'
import type { SourceState } from '../ui/controls/types.ts'
import { elements } from './elements.ts'

const MONITOR_GAIN = 0.7

function describeMic(s: MediaTrackSettings | null): string {
  if (!s) return ''
  // echoCancellation may be a string such as "remote-only"
  const flag = (v: boolean | string | undefined): string => (v === undefined ? '?' : v === true ? 'on' : v === false ? 'off' : v)
  return ` · eco ${flag(s.echoCancellation)} · ruído ${flag(s.noiseSuppression)} · AGC ${flag(s.autoGainControl)}`
}

// start and stop, source connection, speakers and status line
export class AudioSession {
  private readonly engine: AudioEngine
  private readonly controls: () => Controls
  private wavFile: File | null = null
  private soundOn = false
  // recordings loop unless a scene asks for a single run
  private loopRecordings = true
  // resolves when the latest source change is connected
  connected: Promise<void> = Promise.resolve()
  // runs before the engine stops and after it is gone
  onStop: { before: () => Promise<void>; after: () => void } = { before: async () => {}, after: () => {} }

  constructor(engine: AudioEngine, controls: () => Controls) {
    this.engine = engine
    this.controls = controls
    elements.start.addEventListener('click', () => {
      ;(engine.running ? this.stop() : this.start()).catch(this.report)
    })
    elements.sound.addEventListener('click', () => {
      this.soundOn = !this.soundOn
      this.applyMonitor()
    })
    elements.wavInput.addEventListener('change', () => this.fileChosen())
  }

  readonly report = (err: unknown): void => {
    console.error(err)
    this.setStatus(`erro: ${err instanceof Error ? err.message : String(err)}`, true)
  }

  async boot(): Promise<void> {
    if (this.engine.running) return
    await this.engine.start()
    this.engine.setParams(this.controls().current.params)
    this.showRunning(true)
    console.info(`[audio] sampleRate ${this.engine.sampleRate} Hz`)
  }

  sourceChanged(source: SourceState): void {
    // the microphone stays off the speakers by default: feedback
    this.soundOn = source.kind !== 'mic'
    if (this.engine.running) this.reconnect()
    else this.applyMonitor()
  }

  reconnect(): void {
    if (this.engine.running) this.connected = this.connect().catch(this.report)
  }

  playRecording(id: string, loop: boolean): void {
    this.loopRecordings = loop
    this.controls().change({ source: { kind: 'preset', preset: id } })
    this.loopRecordings = true
  }

  pickFile(): void {
    if (!this.engine.running) this.boot().catch(this.report)
    elements.wavInput.click()
  }

  applyMonitor(): void {
    setPressed(elements.sound, this.soundOn)
    this.engine.setMonitor(this.soundOn ? MONITOR_GAIN : 0, this.controls().current.monitor)
  }

  private async start(): Promise<void> {
    await this.boot()
    await this.connect()
  }

  private async stop(): Promise<void> {
    await this.onStop.before()
    await this.engine.stop()
    this.onStop.after()
    this.showRunning(false)
    this.setStatus('')
  }

  private async connect(): Promise<void> {
    const engine = this.engine
    const s = this.controls().current.source
    const rate = engine.sampleRate ? `${num(engine.sampleRate / 1000, 1)} kHz` : ''
    const status = (text: string): void => this.setStatus(`${rate} · ${text}`)
    if (s.kind === 'mic') {
      status('pedindo o microfone…')
      status(`microfone${describeMic(await engine.useMic())}`)
    } else if (s.kind === 'preset') {
      status((await engine.useSound(s.preset, this.loopRecordings)).label)
    } else if (s.kind === 'tone') {
      engine.useTone(this.controls().current.tone)
      status('tom de teste')
    } else if (this.wavFile) {
      const buffer = await engine.useWav(this.wavFile)
      status(`${this.wavFile.name} · ${num(buffer.duration, 1)} s`)
    } else {
      status('escolha um arquivo')
    }
    this.applyMonitor()
  }

  private fileChosen(): void {
    const input = elements.wavInput
    const file = input.files?.[0]
    if (!file) return
    this.wavFile = file
    input.value = ''
    this.controls().change({ source: { kind: 'file', fileName: file.name } })
    if (!this.engine.running) this.start().catch(this.report)
  }

  private showRunning(running: boolean): void {
    elements.start.classList.toggle('running', running)
    const label = elements.start.querySelector('span')
    if (label) label.textContent = running ? 'Parar' : 'Iniciar'
    elements.capture.disabled = !running
  }

  private setStatus(text: string, error = false): void {
    elements.status.textContent = text
    elements.status.title = text
    elements.status.classList.toggle('error', error)
  }
}
