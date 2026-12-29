# Privacidade / Privacy

O Guia do Exilado não coleta nem envia dados pessoais. Não tem telemetria nem anúncios. O login no site de trade é opcional e serve apenas para o price-check e comparador do POB: o app não vê sua senha, a sessão fica só no seu computador e só é usada com o site oficial de trade.

## Com quem o app conversa

- **Site oficial do Path of Exile:** trade, preços, imagens dos itens e o placar público da guerra dos castelos (aba Castelos). O placar é consultado uma vez ao abrir o app (para mostrar ou esconder o botão),
  com a aba aberta e, se os avisos estiverem ligados e houver uma conta, a cada 5 minutos; nada é enviado além do nome da liga.
- **Suas abas públicas do baú:** se você escreveu o nome da sua conta, o app consulta o site oficial de trade ao abrir o jogo, a cada 30 minutos com ele aberto e ao fechar, para calcular o ganho da sessão. Só o nome da conta é enviado,
  e só aparece o que você deixou público. O resultado fica só no seu computador. O Stash Tracker lê as mesmas abas quando você clica em Atualizar ou termina de configurar os baús. Para desligar a leitura sozinha: Mapas e sessões → três pontinhos → Ler o baú sozinho.
- **Site público de preços da comunidade:** preços da aba Economia e do price check.
- **Sites de builds:** só quando você importa ou segue uma build, ou usa o Preencher ao criar uma.
- **GitHub:** procurar e baixar atualizações (dá para desligar em Configurações → Versão); ler o histórico da guerra dos castelos, só com o Relatório da guerra aberto; e, ao abrir Guias ou Builds, baixar o que os criadores publicaram. Nada é enviado além do nome da liga.
- **Status da live:** a cada 5 minutos o app lê no GitHub um arquivo que diz se o canal está ao vivo. O pedido não leva nenhum dado seu.
- **Serviços do Discord (só se você usar a aba Serviços):** veja a seção abaixo.

## Aba Serviços (opcional)

Só acontece se você usar a aba Serviços. Ela fala com um servidor do projeto (na Cloudflare) e com o Discord.

- **Entrar com o Discord:** a página de login é do próprio Discord, aberta numa janela do app. Pedimos só o nome e a identificação da sua conta (permissão "identify"). O app não vê sua senha do Discord, e o servidor descarta o token do Discord logo depois de entrar.
- **O que vai para o servidor:** seu nome e identificação do Discord; os personagens e a conta do jogo (`Nome#1234`) que você declarar; seus anúncios, pedidos e avaliações. Quem só olha a lista não envia nada além da liga.
- **O que aparece para os outros:** seus anúncios (com o personagem e seu nome do Discord) e as avaliações que você faz, com o comentário, ficam na lista do app e também em canais do nosso Discord.
- **Por quê:** mostrar a lista, ligar os anúncios à sua conta, anotar os pedidos e evitar avaliações falsas.
- **O que fica guardado:** esses dados e uma versão embaralhada (hash) da chave de acesso do app, que vale 30 dias. A chave em si fica só no seu computador, num cookie criptografado do app. Ao entrar, uma versão embaralhada do endereço da sua internet (IP) fica guardada por dois dias, só para limitar tentativas em massa. O app também guarda no seu computador uma cópia dos seus últimos anúncios, para você publicar de novo.
- **O que nunca sai do seu PC:** dados da sua conta do Path of Exile (senha, POESESSID, cookies do site de trade), o log do jogo e arquivos do jogo.
- **Como apagar:** no servidor do Discord, use `/desligar` (apaga personagens, anúncios, pedidos, as avaliações que você fez e o login). As avaliações que outras pessoas deram para você ficam guardadas, para que sair e voltar não apague o histórico. As mensagens de avaliação que já saíram no canal do Discord continuam lá: peça à equipe para tirar. Para sair no app, use Sair em Meus anúncios, na aba Serviços (isso apaga a chave do seu computador e tira seus anúncios do ar).

## Enviar guias e builds (opcional)

Só para criadores que enviam conteúdo pelo app. Usa o mesmo login e o mesmo servidor da aba Serviços.

- **O que vai para o servidor:** o texto, as imagens e os links que você enviar, e o recado para quem aprova. O rascunho fica só no seu computador até você enviar.
- **O que fica público:** depois de aprovado, o conteúdo, o nome de criador e os links do seu canal.
- **Como apagar:** o que ainda não foi publicado, você apaga em Meus envios. O que já foi publicado fica no app: só o autor do app tira. `/desligar` no Discord apaga os envios não publicados e desliga a sua conta do Discord do que está no ar; o conteúdo, o nome de criador e os links do canal continuam.

---

Guia do Exilado does not collect or send personal data. No telemetry or ads. Signing in to the trade site is optional and is only used for the price check and the PoB comparator: the app never sees your password, and the session stays on your computer and is only used with the official trade site.

## Who the app talks to

- **Official Path of Exile site:** trade, prices, item images and the public castle war scoreboard (Castles tab).
- **Your public stash tabs:** if you typed your account name, the app checks the official trade site when the game opens, every 30 minutes while it is open and when it closes, to work out the gain of the session. Only the account name is sent,
  and only what you made public shows up. The result stays only on your computer. The Stash Tracker reads the same tabs when you click Update or finish setting up the stashes. To turn off the automatic reading: Maps and sessions → three dots → Read the stash on its own.
- **Public community price site:** prices for the Economy tab and the price check.
- **Build sites:** only when you import or follow a build, or use Fill in when creating one.
- **GitHub:** checking for and downloading updates (can be turned off in Settings → Version); reading the castle war history, only while the War report is open; and, when you open Guides or Builds, downloading what creators published. Nothing is sent beyond the league name.
- **Live status:** every 5 minutes the app reads a file on GitHub that says whether the channel is live. The request carries none of your data.
- **Services sign-in with Discord (only if you use the Services tab):** see the section below.

## Services tab (optional)

This only happens if you use the Services tab. It talks to a server run by the project (on Cloudflare) and to Discord.

- **Signing in with Discord:** the login page is Discord's own, opened in an app window. We only ask for your account name and ID (the "identify" permission). The app never sees your Discord password, and the server discards the Discord token right after sign-in.
- **What goes to the server:** your Discord name and ID; the game characters and game account (`Name#1234`) you declare; your listings, requests and ratings. Someone who only looks at the list sends nothing beyond the league.
- **What others see:** your listings (with the character and your Discord name) and the ratings you give, with the comment, show in the app's list and also in channels of our Discord.
- **Why:** to show the list, to link listings to your account, to record requests and to prevent fake ratings.
- **What is stored:** that data, and a scrambled version (hash) of the app's access key, valid for 30 days. The key itself stays only on your computer, in an encrypted app cookie. At sign-in, a scrambled version of your internet address (IP) is kept for two days, only to limit mass attempts. The app also keeps a copy of your latest listings on your computer, so you can post them again.
- **What never leaves your PC:** your Path of Exile account data (password, POESESSID, trade site cookies), the game log and game files.
- **How to delete:** on the Discord server, use `/desligar` (deletes your characters, listings, requests, the ratings you gave and your login). Ratings other people gave you are kept, so leaving and coming back does not erase your history. Rating messages already posted in the Discord channel stay there: ask the team to remove them. To sign out in the app, use Sign out under My listings, in the Services tab (this deletes the key from your computer and takes your listings down).

## Sending guides and builds (optional)

Only for creators who send content through the app. It uses the same sign-in and the same server as the Services tab.

- **What goes to the server:** the text, images and links you send, and your note to whoever approves it. The draft stays only on your computer until you send it.
- **What becomes public:** once approved, the content, your creator name and the links to your channel.
- **How to delete:** what was not published yet, you delete in My submissions. What was published stays in the app: only the author of the app takes it down. `/desligar` on Discord deletes the unpublished submissions and unlinks your Discord account from what is up; the content, your creator name and your channel links stay.
