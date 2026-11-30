// LaTeX in the notation of the slides, results in the deck's red
const result = (tex: string): string => `\\textcolor{#c4111f}{${tex}}`

export const GAIN = String.raw`A_\text{ef} = -\dfrac{R_3}{R_1+R_2} = ` + result('-31{,}25')

export const RECTIFIER =
  String.raw`v_\text{N9} = -\dfrac{R_7}{R_4}\,v_\text{N6} = ` + result(String.raw`2{,}2\,|v_\text{N6}|`) + String.raw`\quad (v_\text{N6}<0)`

export const ATTACK = String.raw`\tau_\text{ataque} = R_8C_1 = ` + result(String.raw`1\,\text{ms}`)

export const RELEASE = String.raw`\tau_\text{queda} = R_9C_1 = ` + result(String.raw`100\,\text{ms}`)

export const AUDIO_PEAK =
  String.raw`\hat v_\text{AUDIO} = |A_\text{ef}|\,S\,\hat p = ` + result(String.raw`197\,\tfrac{\text{mV}}{\text{Pa}}`) + String.raw`\cdot\hat p`

export const RIPPLE =
  String.raw`\begin{aligned} v_\text{AUDIO} &= v_\text{rip}\left[\frac12\left(1+\frac{R_3}{R_1{+}R_2}\right)-\frac{R_3}{R_1{+}R_2}\right] \\ &= ` +
  result(String.raw`-15{,}1\,v_\text{rip}`) +
  String.raw` \end{aligned}`

export const c4Charge = (ideal: boolean): string =>
  String.raw`\langle i_\text{C4}\rangle = 0 \;\Rightarrow\; \langle v_\text{N6}\rangle = ` + result(ideal ? '0' : String.raw`0{,}58\,\text{V}`)

export const THRESHOLDS = [
  String.raw`V_\text{ref} = V_\text{CC}\,\dfrac{R_{12}}{R_{11}+R_{12}} = ` + result(String.raw`159{,}7\,\text{mV}`),
  String.raw`V_\text{TH} = V_\text{ref}\left(1+\dfrac{R_{13}}{R_{14}}\right) = ` + result(String.raw`161{,}3\,\text{mV}`),
  String.raw`V_\text{TL} = V_\text{TH} - V_\text{OH}\,\dfrac{R_{13}}{R_{14}} = ` + result(String.raw`111{,}8\,\text{mV}`),
]
