# Estúdio DJ (nome provisório)

App de DJ para mixar músicas, fazer transições e aprender os termos, com explicações técnicas e exemplos sonoros.
Funciona no navegador e pode ser **instalado no Windows** como um programa.

## Versão 1: modo DJ

- **2 decks** com forma de onda colorida (graves em laranja, agudos em azul) e grade de batidas
- **BPM, "1" do compasso e tom (Camelot)** detectados automaticamente, com ajuste manual (◀ ▶, ×2, ÷2, TAP)
- **SYNC**, tempo (±8/16/50%) e nudge
- **CUE, 4 hot cues, loops** de 1/4 a 16 batidas e pulo de batidas
- **Mixer**: ganho, EQ de 3 bandas com KILL, filtro, faders, VU, crossfader (curva suave ou corte), master com limitador
- **Efeitos** por deck: eco, reverb e flanger, no tempo da música
- **Transição automática** em 5 estilos (mistura suave, troca de graves, filtro, eco de saída, corte), em 4 a 32 batidas
- Pontos de **entrada e saída** de cada música, automáticos ou marcados por você
- **Auto DJ** com fila e sugestões por BPM e tom
- **Gravação** do mix
- **Modo aprender**: um "?" em cada controle, explicação simples e técnica, exemplo sonoro de antes e depois, 9 aulas e glossário
- **Biblioteca** que fica guardada no app (arquivos ou uma pasta do PC) e músicas de demonstração

## Como instalar no Windows

1. Abra o link do app no **Microsoft Edge** ou no **Google Chrome**.
2. Clique em **"⬇ Instalar app"** no topo, ou no ícone de instalar na barra de endereço.
3. O Estúdio DJ aparece no menu Iniciar e abre em janela própria.

Para usar suas músicas, vá em 📚 Biblioteca → **📁 Abrir pasta** e escolha a pasta com seus MP3. O app lembra da pasta.

## Rodar no computador para testar

Qualquer servidor de arquivos estáticos serve. Por exemplo:

```bash
ruby -run -e httpd . -p 8765
```

Depois abra http://localhost:8765

## Próximas versões (planejado)

- Editor de arranjo: cortar partes, repetir o refrão, efeitos em trechos
- Remix: separar voz e instrumentos no próprio PC e trocar a batida por outro estilo (trap, rock, piseiro...)
- Criador de beat
- Seções por gênero dos seus remixes e recomendações personalizadas
- Ligação com o Spotify: ler suas playlists e criar playlist com as músicas originais usadas
- Pré-escuta no fone (precisa de 2 saídas de áudio)
