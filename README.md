# VOID

App para Windows que mostra a tela e o som do PC para os amigos, com conexão direta de um computador para o outro. A conversa continua no Discord.

- Compartilhar a tela inteira ou uma janela, com som e sem o áudio do Discord
- Lista de amigos, com quem está online e o que está jogando
- Perfil com foto, banner, cor e recado
- Envio de arquivos direto para um amigo

## Rodar e gerar o instalador

Precisa do Windows 10 ou 11 e do [Node.js](https://nodejs.org).

```powershell
npm install
npm run native   # compila os dois auxiliares em C# para a pasta bin
npm start        # abre o app
npm test         # abre várias cópias do app e testa tudo
npm run dist     # gera dist\VOID-Instalador.exe
```

## Onde está cada coisa

| Pasta | O que tem |
| --- | --- |
| `src/main` | Janela, captura de tela, som, jogos e arquivos (processo principal do Electron) |
| `src/ui/net` | Conexões, salas, transmissão, amigos e envio de arquivos |
| `src/ui/views` | As telas do app |
| `native` | Auxiliares em C#: som do PC sem o Discord e detecção de jogos |
| `test` | Testes automáticos |

O app se chamava Telinha. O nome antigo continua na pasta de dados, no `appId` e nos endereços de rede de propósito: trocar faria todo mundo perder o perfil e os amigos.

A fonte Inter usa a licença SIL Open Font License, em `src/ui/fonts/LICENSE.txt`.
