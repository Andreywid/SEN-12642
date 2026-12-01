# Simulador do Sound Detector SEN-12642

Simulador da placa SparkFun Sound Detector (SEN-12642) que roda no navegador, feito para o seminário de Eletrônica (CIN0022, CIn/UFPE) do Grupo 3: Andreywid Souza, Artur Vinicius e Luiz Gustavo.

O modelo segue o esquemático da placa real e foi validado contra o ngspice: com a mesma entrada, as saídas AUDIO, ENVELOPE e GATE calculadas no navegador ficam dentro de 3 % do pico do envelope da simulação de circuito. A placa aparece em 3D, gerada a partir do arquivo Eagle da SparkFun, com as trilhas acendendo conforme o sinal passa e o LED D3 ligado pelo GATE simulado.

Versão online: <https://andreywid.github.io/SEN-12642/>

## Como rodar

Precisa de Node 22.12 ou mais novo.

```bash
npm install
npm run dev                        # http://localhost:5173
npm test                           # modelo contra os vetores do ngspice
npm run build && npm run preview   # versão da apresentação, funciona sem internet
```

O navegador só libera o microfone em contexto seguro, e `localhost` conta como seguro.

Para gerar de novo os dados de referência é preciso Python 3 com numpy e o ngspice 42:

```bash
python3 sim/golden.py                                     # public/golden
python3 sim/brd2json.py caminho/para/sound-detector.brd   # public/board.json
```

O `.brd` está em <https://github.com/sparkfun/Sound_Detector>.

## Na apresentação

As cenas ficam na barra de cima e nas teclas 1 a 6. Cada uma configura a placa e a fonte de som, reinicia o circuito do repouso (como nas simulações do ngspice) e mede ao vivo o que a plateia precisa ver. As cenas 2 a 5 terminam sozinhas e congelam a tela. A cena 1 continua ouvindo até trocar de cena.

| Cena | O que mostra |
| --- | --- |
| 1 Palma | uma palma ao vivo passando por AUDIO, ENVELOPE e GATE |
| 2 Ganho | rampa de 70 a 120 dB SPL: ganho de 31,25, GATE liga perto de 92 dB SPL e AUDIO satura em 113 dB SPL |
| 3 Ripple | ripple de 120 Hz na alimentação, sem som nenhum: chega a AUDIO 15,1 vezes maior |
| 4 C4 | rajada de 1 V em AUDIO: envelope de 0,80 V com C4 e 1,95 V sem ele |
| 5 Histerese | 0,15 V e 0,20 V em AUDIO, abaixo e acima do nível que mantém o GATE ligado |
| 6 Validação | modelo contra o ngspice |

| Tecla | Ação |
| --- | --- |
| 0 | sai da cena |
| 1 a 6 | cenas (apertar de novo recomeça) |
| C | C4 real ou ideal; na cena 4, repete a rajada |
| G | palmas gravadas na cena 1, caso a palma ao vivo falhe |
| T | na cena 6, tabela completa e exportação em PNG e CSV |
| D | placa 3D ou diagrama de blocos |
| F | palco em tela cheia |
| E | camadas da placa separadas |
| L | valores ao vivo sobre a placa |
| Q | modo leve, sem brilho e sem sombras |
| P | quadros por segundo |

Fora das cenas, a fonte pode ser o microfone, um tom de teste, um arquivo WAV ou uma das oito gravações de `public/sounds`, todas em domínio público ou CC0 (créditos em `public/sounds/CREDITS.md`). Cada gravação tem um nível calibrado na cápsula, em pascal. O microfone não toca no alto-falante, para não microfonar.

## Modelo

Fica em `src/model`, com os valores do esquemático em `params.ts`. Cada amostra é calculada em quatro subpassos, com a entrada variando em rampa entre as amostras, como a fonte PWL do ngspice.

- Pré-amplificador (IC1G1, inversor): ganho efetivo R3/(R1 + R2) = 31,25, porque R1 é a carga do JFET da cápsula. C2 dá o passa-altas em 4,97 Hz e o GBW do LMV324 limita a banda em 31 kHz.
- Retificador de precisão (IC1G3): ganho −R7/R4 = −2,2 no semiciclo negativo, com os diodos D1 e D2 e a saturação do amp-op.
- Envelope: C1 carrega por R8 (1 ms) e descarrega por R9 (100 ms). IC1G4 é o seguidor de saída.
- Comparador (IC1G2): Vref = 159,7 mV. Com a histerese de R13 e R14, liga em 161,3 mV e desliga em 111,8 mV.
- C4 bloqueia o nível DC: N$6 sobe e o envelope fica abaixo do caso sem C4.
- O ripple da fonte chega inteiro em N$1 e pela metade na entrada não inversora, e aparece em AUDIO multiplicado por (1 − G)/2 = −15,1.

## Validação

`npm test` e a cena 6 comparam o modelo com o ngspice em 17 cenários. Um cenário passa quando o erro máximo do ENVELOPE fica em até 3 % do pico (mínimo de 5 mV) e o GATE difere em até 0,5 % das amostras. Na palma sintética o limite é 5 % e 1 %.

| Cenário | Erro máximo | % do pico | RMS | GATE diferente |
| --- | --- | --- | --- | --- |
| silence | 0,00 mV | 0,00 % | 0,000 mV | 0,000 % |
| burst_1k_0p1 | 2,16 mV | 1,55 % | 0,474 mV | 0,000 % |
| burst_1k_0p2 | 1,69 mV | 0,60 % | 0,609 mV | 0,046 % |
| burst_1k_0p5 | 3,94 mV | 0,56 % | 1,005 mV | 0,029 % |
| burst_1k_1p0 | 7,69 mV | 0,54 % | 1,694 mV | 0,023 % |
| burst_1k_2p0 | 34,89 mV | 1,23 % | 3,504 mV | 0,019 % |
| burst_100_0p5 | 2,68 mV | 0,29 % | 0,334 mV | 0,008 % |
| burst_5k_0p5 | 11,08 mV | 1,69 % | 4,095 mV | 0,156 % |
| noc4_1k_1p0 | 8,62 mV | 0,44 % | 5,237 mV | 0,021 % |
| ripple_120_10mv | 1,04 mV | 0,93 % | 0,166 mV | 0,000 % |
| ripple_120_16mv | 0,77 mV | 0,43 % | 0,201 mV | 0,031 % |
| ripple_120_30mv | 1,25 mV | 0,37 % | 0,267 mV | 0,007 % |
| clap | 9,76 mV | 3,22 % | 2,572 mV | 0,583 % |
| gain1m_1k_80db | 4,47 mV | 0,60 % | 1,500 mV | 0,042 % |
| real_palmas | 3,74 mV | 0,90 % | 0,546 mV | 0,107 % |
| real_voz | 3,16 mV | 1,12 % | 0,844 mV | 0,032 % |
| real_musica | 2,34 mV | 0,87 % | 0,532 mV | 0,129 % |

Os cenários `real_*` passam as gravações de `public/sounds` pelo ngspice com a mesma calibração do app, então a demonstração com som real também está validada. A palma sintética é onde o modelo mais erra: perto do limite de banda, o amp-op real leva cerca de 1 µs para sair do trilho a cada troca, e o modelo troca na hora.

## Estrutura

```text
sim/              netlist (board.cir), vetores do ngspice (golden.py), geometria da placa (brd2json.py)
public/           golden/, sounds/, board.json
src/main.ts       ponto de entrada, liga os módulos
src/app/          sessão de áudio, palco, layout, teclas e a ponte entre cenas e tela
src/model/        modelo do circuito em TypeScript puro
src/audio/        motor de áudio; worklet/ roda o modelo na thread de áudio
src/scenes/       uma cena por arquivo, mais controlador, cartão e fórmulas
src/validation/   comparação com o ngspice: dados, métricas, gráfico e CSV
src/ui/           controles, osciloscópios, diagrama de blocos e paleta
src/three/        placa 3D: texturas, componentes, trilhas, sinais e câmera
src/shared/       formatação e utilitários de DOM
src/styles/       um CSS por área da tela
test/             testes do Vitest contra os vetores do ngspice
```

`model` e `shared` não dependem do resto do projeto, e as cenas só falam com a aplicação pela interface `SceneHost`. Como `src/model` não usa DOM nem Web Audio, o mesmo código roda no AudioWorklet, na tela de validação e nos testes.

## Limitações

- O microfone do notebook não é calibrado em dB SPL. O ajuste L_FS define o nível de um seno em fundo de escala e é feito de ouvido.
- O LMV324 é um modelo comportamental com os valores típicos do datasheet (TI SLOS263Y): GBW de 1 MHz, 1 V/µs, 40 mA de curto e entrada até VCC − 0,8 V.
- O datasheet da cápsula não informa a polaridade. O netlist assume que pressão positiva aumenta AUDIO: para tons isso não muda nada, para palmas decide qual semiciclo carrega C1.

## Créditos

Esquemático e layout da placa: SparkFun Electronics, repositório [Sound_Detector](https://github.com/sparkfun/Sound_Detector). Gravações: ver `public/sounds/CREDITS.md`.
