# VOID

App para Windows que mostra a tela e o som do PC para os amigos, com conexão direta de um computador para o outro. Também tem chat de voz e grupos.

- Compartilhar a tela inteira ou uma janela, com som e sem o áudio do Discord
- Chat de voz que começa junto com a sala, com escolha do microfone e do fone nos próprios botões de silenciar, redução de ruído e de eco, volume de 0% a 200% por pessoa e atalho para silenciar
- Grupos com chat, várias salas, foto e banner (parado, GIF ou vídeo curto), sem servidor: ficam guardados no PC de cada participante
- Fotos e arquivos de até 500 MB no chat do grupo, de um PC para o outro, com limite de armazenamento opcional: perto dele, o app pergunta se pode apagar os mais antigos
- Som de entrada à escolha de cada um, na call e nos grupos
- Spotify na call: quem está na voz ouve o som do Spotify aberto no seu PC, com volume próprio, e pode adicionar músicas para tocar a seguir
- YouTube na call: todos veem e ouvem o mesmo vídeo no mesmo ponto, com fila
- Respostas, reações e @ no chat, e conversa particular com um amigo, que espera os dois estarem com o app aberto
- Várias telas ao mesmo tempo, com uma grande e as outras pequenas, e emojis que flutuam por cima da transmissão
- Mesa de sons na call
- Clipe dos últimos 30 segundos com uma tecla, guardado só no seu PC
- Lista de amigos, com quem está online e o que está jogando
- Status disponível, ocupado ou invisível, e as horas jogadas na semana só para quem você deixar ver
- Perfil com foto e banner (parados, GIF ou vídeo curto), cores, moldura e recado
- Ajuste do tamanho e da posição de cada foto e banner, e busca de GIFs dentro do app pela [KLIPY](https://klipy.com)
- Sala visível para os amigos, sem precisar de código (opcional)
- Você aprova quem entra na sala, e pode criar convites com prazo e limite de pessoas
- Cada PC prova quem é por uma chave própria, e dois amigos podem comparar um número para ter certeza
- Animação de fundo opcional, com luz, água ou neve que reagem às mensagens e às bordas
- Iluminação cinematográfica em volta da tela e intensidade do desfoque, que dá para ajustar ou desligar
- Cor, fundo e tamanho do app à sua escolha, com controle da reprodução automática
- Envio de arquivos direto para um amigo, conferidos por SHA-256 na chegada
- Teste da conexão direta e pedido de caminho ao roteador (UPnP), que dá para desligar em Ajustes
- Relatório de desempenho e conexão para pedir ajuda, sem nomes, códigos nem endereços
- Letra da música que toca na call, linha por linha, ao lado de **Sair da voz** (vem do [LRCLIB](https://lrclib.net), que recebe só o nome, o artista e a duração da música)
- Continua rodando perto do relógio quando a janela é fechada; para sair de vez, botão direito no ícone e **Fechar**
- Atualização automática

## Baixar

**[Baixar o VOID para Windows](https://github.com/KARUMABRI/VOID/releases/latest/download/VOID-Instalador.exe)**

Abra o arquivo e pronto. Como o instalador não tem assinatura paga, o Windows pode mostrar um aviso azul: clique em **Mais informações** e em **Executar assim mesmo**. Depois disso o app se atualiza sozinho.

## Rodar e gerar o instalador

Precisa do Windows 10 ou 11 e do [Node.js](https://nodejs.org).

```powershell
npm install
npm run native   # compila os auxiliares em C# para a pasta bin
npm start        # abre o app
npm test         # abre várias cópias do app e testa tudo
npm run dist     # gera dist\VOID-Instalador.exe
```

## Publicar uma versão nova

Troque o número em `package.json`, faça o commit e mande uma tag com o mesmo número:

```powershell
npm version 2.3.1 -m "VOID %s"
git push --follow-tags
```

O GitHub monta o instalador, faz uma busca real de GIFs (se houver a chave), testa a instalação por cima da versão anterior e publica. Quem tem o VOID recebe a versão nova em até dez minutos com o app aberto, com um som e um sinal verde no botão de atualizar e no ícone da barra de tarefas, e ela entra quando a janela é fechada fora de uma sala. O botão no topo do app procura na hora.

### Busca de GIFs

Usa a KLIPY, que pede uma chave gratuita: crie uma conta em [partner.klipy.com](https://partner.klipy.com), abra **API Keys** e crie uma plataforma. Salve a chave sozinha em um arquivo `gifs.key` nesta pasta (o Git o ignora) e, para as versões publicadas, no segredo `KLIPY_KEY` do repositório. A chave vai dentro do instalador. Sem ela, o app abre direto a escolha de arquivos do PC. Quem vê um GIF escolhido na busca o carrega direto da KLIPY.

## Onde está cada coisa

| Pasta | O que tem |
| --- | --- |
| `src/main` | Janela, captura de tela, som, jogos e arquivos (processo principal do Electron) |
| `src/ui/net` | Conexões, salas, transmissão, voz, música, amigos, grupos e envio de arquivos |
| `src/ui/views` | As telas do app |
| `native` | Auxiliares em C#: som do PC sem o Discord, música que está tocando, detecção de jogos, fps com o app minimizado e uso da placa de vídeo |
| `test` | Testes automáticos |

O app se chamava Telinha. O nome antigo continua na pasta de dados, no `appId` e nos endereços de rede de propósito: trocar faria todo mundo perder o perfil e os amigos.

A função do Spotify só captura o som do programa e abre nele as músicas da fila, sem usar a conta nem a API dele. No YouTube, cada PC usa o player oficial e carrega o vídeo direto de lá, sem repassar o som. O nome de cada música ou vídeo da fila vem do endereço público do próprio site. O VOID não tem ligação com o Spotify, e o uso segue os termos de cada conta.

A fonte Inter usa a licença SIL Open Font License, em `src/ui/fonts/LICENSE.txt`. A redução de ruído forte usa a rede [GTCRN](https://github.com/Xiaobin-Rong/gtcrn), pelo pacote [web-noise-suppressor](https://github.com/sapphi-red/web-noise-suppressor), os dois com licença MIT.
