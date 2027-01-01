<!-- claude-projects-attribution: {"github_login":"marceloavf"} -->
_Requested by **Marcelo Augusto** · [project thread](https://claude.ai/code/project/chan_01Ki99iALYecmRYYWAcAXbiG?thread=cmsg_01Ki99iALYecmRYYWAcAXbiGB54VqdenTjUmSSFEsTHLnn)_

Oi, @zahduk! Obrigado pela revisão. Juntei a sua `main` de 31/12, tirei o que você não quis e refiz esta descrição, agora com tudo o que muda ou some do que já existe. Os conflitos estão resolvidos, e onde nós dois mexemos ficou o seu. Só acrescentei commits, sem reescrever os antigos. Os próximos pedidos serão pequenos, um assunto em cada.

## Saiu depois da sua revisão
- **O que você citou:** unção com Suffering e DPS pré-marcados, filtro de cultivado, preço máximo em qualquer moeda, "Peso mínimo", filtros rolando junto, "Ordem do site", moeda sem cotação, cartão do craft rolando sozinho, as mudanças no andamento da campanha e nas notas da HUD, nível 20 do Maxroll, grupo do esqueleto e da Tame Beast, rodapé dos itens, guia de equipamentos, nomes, ouro e volume do flip, Exalted no baú, 10 segundos no Ctrl+V, textos das macros, aviso do "Não quero" e, em Serviços, média abaixo de 4 e 180 anúncios.
- **O que era do mesmo tipo:** seções novas da Ajuda, textos novos de Serviços e das Configurações, tecla da Lousa nas Configurações, cor do nível acima da área, conta do "melhor alvo" dos castelos, ordem do "Ligar todas", botão de pausa no card da busca ao vivo, texto do guia do filtro e a retirada das Vision Runes.
- **Mods em que menos é melhor:** saíram, para você testar com calma. Ficam guardados para um pedido à parte.
- **Vaal Orb em joia:** saiu também, e o craft volta a ser igual ao Craft of Exile. Tirei de guias, não do jogo nem de nota oficial: [maxroll](https://maxroll.gg/poe2/resources/corruption-outcomes), [conquestcapped](https://conquestcapped.com/guides/path-of-exile-2/corruption/) (17/12/2026) e [u4n](https://www.u4n.com/news/poe-2-vaal-orb-jewel-corruption-outcomes-unique-nonunique-jewel-effects-explained.html) dão quatro resultados para joia mágica ou rara: nada, trocar de 1 a 3 mods, encantamento, e pôr ou tirar um mod. Só o u4n escreve 25% para cada. Não conferi no jogo.

## Muda ou remove algo que já existe
🔸 = pode ser questão de gosto. Se não quiser algum, é só dizer o nome e eu tiro.

| Onde | Antes | Agora | Por quê |
|---|---|---|---|
| **Janela do app** | abre sempre em 1320×820, no meio | 🔸 abre no tamanho e no lugar em que ficou | não precisar ajustar toda vez |
| Bandeja | o clique esconde o Guia mesmo atrás de outra janela | 🔸 traz para a frente | quem clica quer ver o app |
| HUD, alarme e nota nunca movidos | abrem no monitor principal | abrem no monitor do jogo | com dois monitores, apareciam fora do jogo |
| Atualização | instala ao abrir sem conferir; os instaladores ficam na pasta temporária; o atalho apagado volta | com uma versão já baixada, espera até 3 s para ver se você a tirou do ar; apaga os instaladores antigos e as cópias mortas do portátil; não recria o atalho | não instalar versão retirada nem encher o disco |
| Rodapé | "pronta" por extenso; nada depois de atualizar | 🔸 "Instala a X ao sair"; depois, um link para as novidades | o texto passava por cima do nome do personagem |
| Nomes do jogo | vão para português ao copiar um item | também quando o registro mostra o jogo em português | não depender de copiar |
| Arquivo do registro | a linha só aparece com ele achado e aceita qualquer arquivo | aparece também sem ele e recusa o arquivo errado | quem não tinha o registro ficava sem saída |
| debug.log | sem dados da tela | diz a versão do Windows, os monitores e a escala | ajudar no suporte |
| Ajuda e Configurações | a busca pede a palavra exata | a busca entende perguntas ("trocar tecla") | achar mais |
| **Preço** | trocar Exata, Amplo ou qualidade apaga o que foi digitado | fica o que foi digitado | perda de filtro |
| Estimativa | mostra confiança normal sem nenhum mod marcado | diz "confiança baixa" | é o preço de qualquer item do tipo |
| Ir ao hideout | o preço mudou: viaja assim mesmo | mostra o preço novo e pede outro clique | evitar viagem à toa |
| **Busca ao vivo** | anúncio com mais de 5 min vira "Expirou" e perde o botão | o botão continua | o anúncio ainda está à venda |
| "Ligar todas" | tenta todas | pula as de liga que acabou | ocupavam lugar à toa |
| Som desligado | o aviso do Windows ainda toca | fica mudo também | faltava |
| Site que limita a conta | continua tentando | para todas e avisa no card ou no Windows | insistir piora o bloqueio |
| Link colado sem nome | fica sem nome e sem preço máximo | usa o item e o preço do próprio link | saber o que cada busca procura |
| **Mapas** | a waystone diz "Bom" mesmo sem nenhum mod marcado para evitar | 🔸 diz "Sem avaliação ainda", e o card lista todos os mods | "Bom" enganava |
| Waystone com o card do item desligado | não abre | abre | são duas opções separadas |
| Modelos de regex de mapas | o nome cita mods que a busca não marca | o nome diz só o que ela marca | erro de texto |
| Sessões | o tempo parado entra na média, e mapa de mais de 1 h some do histórico | não entra, e o mapa fica | a média ficava errada |
| **Upgrader** | opção "Buscar só este único" | 🔸 escolha Raros, Únicos ou Só este único | é onde entra a busca de únicos |
| Resultado misto | item que ganha de um lado e perde do outro sai como "equivalente" | diz que é uma troca | escondia a perda |
| Nota mínima digitada | o app baixa sozinho; sem login, não faz nada | fica a sua; sem login, o campo fica apagado | valia outra coisa |
| Corrompidos desmarcados | aparecem nos resultados | não aparecem | erro |
| Janela pequena | os detalhes abrem fora da vista | abrem embaixo do item | o clique parecia não fazer nada |
| **Builds** | só o poe.ninja tem Atualizar, e guia de site não fica nas salvas | 🔸 Maxroll, Mobalytics e PoE Vault também | o guia muda com o tempo |
| Etapas do Maxroll | nível errado e etapa vazia | o nível que o autor marcou, sem a vazia | abria no endgame |
| Marca "você" | aparece na 1ª etapa mesmo antes de chegar nela | só quando você chega | enganava |
| Etapa opcional do endgame | vira a sua no primeiro mapa | não vira | não é para todo mundo |
| Pontos da árvore no Alt+B e em Meu personagem | contam missão e ascendência | contam só os da árvore, como no PoB | os números não batiam |
| Árvore repetida | aparece como já feita | diz que é a mesma em várias etapas | idem |
| **Campanha** | 33 passos com caminho, item ou chefe incompleto | 🔸 textos corrigidos, com mais notas (conferidos no [maxroll](https://maxroll.gg/poe2/getting-started/path-of-exile-2-campaign-guide) e no [poe2db](https://poe2db.tw/us/Act_2)) | mandavam para onde não há saída |
| Recompensas | 5 aparecem no passo errado | no passo em que o NPC entrega | erro |
| **Economia** | o flip pede quantidade quebrada | 🔸 só inteiras, com "Comece com pelo menos" | o jogo não troca meia moeda |
| Item parado há mais de 12 h | mostra o preço velho como atual | diz quando foi a última troca | o preço não é de agora |
| Gamble | inclui base que não cai branca e único que só cai de chefe | tira esses (dados do PoB2) | nunca saíam |
| poe.ninja | até 22 páginas de uma vez | no máximo 4, e para se ele recusar | não sobrecarregar |
| **Stash Tracker** | mostra perda quando faltou preço ou item na leitura | não mostra a mudança nessa leitura | a perda era falsa |
| Gráfico | só a linha | 🔸 máximo, mínimo e o valor de cada leitura com o mouse | dar para ler |
| **Ritual** | orbs e ídolos sem nome, como você deixou | 🔸 com nome e preço, e uma conferência mais rígida | Divine aparecia sem nome |
| Remnant | recompensa desconhecida some, e a marca diz "melhor" | aparece "?" e a marca diz "vale mais" | falta um preço na conta |
| **Filtro de loot** | "Mostrar" em regra que só destaca, e desmarcar não faz nada | "Usar este destaque", e desmarcar tira do jogo | erro |
| Item que saiu do jogo | vai para o filtro | não vai, e o app avisa | o jogo recusava o filtro inteiro |
| Textos do F6 e do Ctrl+D | falam sempre dessas teclas | dizem a tecla que você escolheu | quem trocou a tecla lia errado |
| **Regex** | as prontas ficam no idioma em que foram salvas | acompanham o idioma do jogo | não achavam nada |
| Nível máximo do vendedor | item sem nível exigido não acende | acende | qualquer um pode usar |
| **Craft** | a chance da Chaos conta só a saída do mod de menor nível | conta a de qualquer um ([texto da moeda](https://poe2db.tw/us/Chaos_Orb)) | chance errada |
| Alchemy com presságio | mostra só um lado | mostra os dois ([texto do presságio](https://poe2db.tw/us/Omen_of_Sinistral_Alchemy)) | idem |
| Presságio de outra moeda | impede usar a que está na mão | espera a dele | travava |
| Item corrompido | encaixe vazio não aceita runa | aceita | a Vaal Orb pode dar um encaixe, que só serve assim |
| Legenda "E" e "P" das essências | explicada no texto | sai | essas letras não aparecem na tela |
| **Instill em português** | nome e busca em inglês | em português, da lista oficial do trade | o jogo em português não achava |
| **Vaal Temple** | aceita até três salas em sequência | a sala só entra ao lado de outra se uma das duas ganhar algo; muda a página de regras e um modelo pronto ([fonte](https://github.com/HonorCodes/a-temple-solver/commit/4f2e075)) | três templos de jogadores acendem exatamente esses espaços |
| **Castelos** | lê a cada 5 min e continua na bandeja | lê logo depois que a GGG publica e para com o app escondido, se não houver aviso ligado | notícia mais nova com menos pedidos |
| Aviso de guerra perto | toca quando qualquer facção toma o vizinho | 🔸 só quando é um inimigo | a sua facção tomar é boa notícia |
| **Serviços** | anúncio vencido fica na lista aberta | sai, e a lista é lida de novo depois de 5 min | ninguém respondia |
| Só nota ruim | aparece como "Novo" | diz quantas avaliações tem | enganava |
| Criar anúncio | começa no primeiro personagem | começa no da liga da tela | saía na liga errada |
| Sussurro de Serviços | não abre o card de pedidos | 🔸 abre | tem os mesmos botões |
| **Menu do F3** | a primeira linha já vem marcada | 🔸 nenhuma; mostra quem recebe, e fica cinza sem ninguém | não mandar para a pessoa errada |
| **Meu personagem** | gema de nível menor aparece como faltando | "você tem X" | erro |

**Sai do código, sem mudar o app:** 23 funções da ponte com o PoB2 que nada chamava, uma configuração de preço sem uso, 18 textos por idioma e estilos soltos.

## Novo
- **Upgrader procura únicos:** o PoB2 testa no personagem todos os que cabem na peça, e o app busca os melhores no trade.
- **Ctrl+D não faz mais o personagem andar** e fechar a loja no WASD. Usa um gancho de teclado do Windows, só com o PoE2 na frente ou enquanto você digita na janela de preço. Não guarda nem envia nada, e está no `SEGURANCA.md`. Um antivírus desconfiado pode reparar.
- **Botões:** "Buscar parecidos" quando a busca exata não acha nada, trazer as mudanças ao trocar de filtro de loot, "Só os que melhoram" no Upgrader, desfazer em Meu templo, editar tarefa da nota e recomeçar o alarme.
- **Serviços:** "Fora do ar" guarda no PC os seus últimos anúncios para publicar de novo.
- **Avisos:** tecla que o jogo já usa, outro filtro no jogo, árvore de outra versão, preços da liga pública em liga privada e busca ao vivo que o site parou.
- **Nomes e imagens:** 59 gemas, 46 chefes e quatro únicos da 1.0.1 em português.

## Correções e manutenção
São muitas para listar aqui. A [lista completa](https://github.com/marceloavf/guia-do-exilado/pull/7) está separada por função, e o título de cada commit diz o que muda. Na manutenção, os seis cartões sobre o jogo usam o mesmo código, e o CI ganha `npm run check:js`, que acha nome errado no processo principal.

## Precisa de você
- **Publicar o `worker.js`** para quem só tem nota ruim deixar de aparecer como novo.
- **Copiar `dataParser/status-economy/economy-math.mjs`** para o repositório de status: é ele que diz a última troca, conserta a variação de 30 dias e põe as marcas da forja na categoria certa.
- **Testar uma vez com o jogo aberto:** no WASD com a loja aberta, segure Ctrl+D por um segundo e solte o Ctrl antes do D. O personagem não pode andar.
- **Guia de equipamentos:** não mexi. Só para conferir: a tabela dá 61 para o Artillery Bow (39–72), e os dados do app dizem 31–57, que dá 51.
- **Página de privacidade:** não mexi. Ela não fala dos anúncios guardados no PC.

## Como conferi
Os testes passam no Windows do GitHub Actions, e os que precisam do PoB2 passam no Linux com o de verdade. Junta sem conflito com os pedidos 62 a 65.

**Não testado:** Windows com o jogo aberto, Discord real e o site de trade com login.

Ficou grande, e sei que isso atrapalha. Se preferir em partes, eu começaria separando a manutenção, que não muda nada para quem joga.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01LdB6huGJMqfm9FTHNoFxAo
