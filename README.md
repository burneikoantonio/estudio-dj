# Estúdio DJ (nome provisório)

App para mixar como DJ, fazer remixes, criar batidas e aprender pelo caminho. Cada controle tem um **?** com uma explicação curta, técnica e, quando faz sentido, com exemplo em som.
Funciona no navegador e pode ser **instalado no Windows** como um programa.

**Link:** https://burneikoantonio.github.io/estudio-dj/

## O que tem

### 🎛️ Mixar (modo DJ)
- 2 decks com forma de onda colorida, grade de batidas e detecção automática de BPM, "1" do compasso e tom (Camelot)
- SYNC, tempo, nudge, CUE, 4 hot cues, loops, pulo de batidas, ajuste manual da grade (◀ ▶ ×2 ÷2 TAP)
- Mixer com ganho, EQ de 3 bandas com KILL, filtro, crossfader e limitador
- Efeitos (eco, reverb, flanger) e efeitos sonoros ao vivo (buzina, sirene, apito...)
- Transição automática em 5 estilos, Auto DJ com fila e sugestões, gravação do mix

### 📚 Biblioteca
- Arquivos guardados no app ou uma pasta do PC que o app lembra
- **Spotify:** lê suas playlists, mostra quais músicas você tem no PC e sugere remixes

### 🔎 Descobrir
- Digite o nome de uma música: o app acha a prévia de 30 s (iTunes), mede BPM e tom e recomenda músicas **parecidas** e que **combinam para transição**, explicando o porquê
- Analisa as músicas das suas **playlists do Spotify** do mesmo jeito (cerca de 3 s por música, uma vez só)
- Monta uma **sequência (set)** em que cada música combina com a anterior; manda para a fila do Auto DJ ou vira playlist no Spotify

### 🎤 Remix
- **Voz + nova batida:** separa a voz com IA na placa de vídeo, recomenda estilos (com prévia em som e explicação técnica) e monta o remix já com arranjo (intro, verso, refrão...)
- **Mashup:** voz de uma música + instrumental de outra, ajustado para o mesmo BPM e tom
- **Editar uma música:** repetir o refrão, tirar partes, mudar a ordem, efeito só num trecho, separar instrumentos em faixas
- Linha do tempo com faixas, cortar/mover/duplicar blocos, gravar voz, efeitos sonoros, partes de outras músicas e batidas
- Tratamento de voz: limpeza, autotune (leve, forte e robótico), voz grave/aguda, eco e reverb

### 🥁 Criar beat
- 11 estilos: funk carioca, brega funk, piseiro, forró, pagode, sertanejo, trap, hip hop, reggaeton, drill e R&B
- Grade de quadradinhos (bateria, baixo, acordes) e editor de melodia que só usa notas da escala
- "Ideia nova", "Parecida com uma música" (pega o BPM e o tom dela), pads ao vivo com gravação na grade
- Vocal chops (pedaços de voz de uma música) e gravação da sua voz

### 🏷️ Meus remixes
- Músicas prontas separadas em seções por gênero (e seções suas)
- Tocador no app, 👍/👎 (o app aprende seu gosto), "Usar no DJ"
- **Ouvir no Spotify:** o app salva os MP3 numa pasta; no Spotify do PC, ative *Configurações → Arquivos locais* e adicione essa pasta
- Cria no Spotify playlists com as músicas originais usadas

## Como instalar no Windows

1. Abra o link no **Microsoft Edge** ou no **Google Chrome**.
2. Clique em **"⬇ Instalar app"** no topo, ou no ícone de instalar na barra de endereço.
3. O Estúdio DJ aparece no menu Iniciar e abre em janela própria.

## Para quem mexe no código

- HTML/CSS/JS puro, sem etapa de build. Para testar no Mac: `ruby -run -e httpd . -p 8765` e abra http://localhost:8765
- Publicar: `./publicar.sh "o que mudou"` (usa a ferramenta do GitHub em `.ferramentas/`)
- Separação por IA: [demucs-web](https://github.com/timcsy/demucs-web) (MIT) + modelo HTDemucs fp16 (MIT, Meta AI), via onnxruntime-web com WebGPU
- MP3: lamejs (LGPL), carregado sob demanda

## Créditos dos sons e serviços

- Instrumentos gravados: FluidR3 GM (Frank Wen), licença Creative Commons BY 3.0, via [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts)
- Bateria acústica gravada: [Tone.js audio](https://github.com/Tonejs/audio) (de web-audio-samples / Chromium)
- Letras sincronizadas do karaokê: buscadas na hora em [LRCLIB](https://lrclib.net) e mostradas só para você
- Prévias e capas: iTunes Search API e Spotify; músicas grátis: Jamendo (Creative Commons)
