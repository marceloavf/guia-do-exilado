# Abrir pull requests no original

Este branch não tem o código do app e nunca vira pull request. Ele só guarda o workflow que abre, em nome do Marcelo, um pull request deste fork em zahduk/guia-do-exilado.

1. Em `pedido/pedido.json`, coloque o `branch`, o `commit` em que ele está (SHA completo) e o `titulo`. Em `pedido/descricao.md`, o texto.
2. Com `"abrir": false`, o push só confere tudo e não abre nada.
3. Com `"abrir": true`, o push abre o pull request. Só depois do OK do Marcelo.

4. Para trocar só o texto do pull request 61, já aberto, acrescente `"editar": 61`. Nenhum outro pull request pode ser editado por aqui, e nada além do texto muda.

O resultado aparece nos avisos da execução, na aba Actions. O workflow recusa um branch que mudou depois do pedido ou que já teve pull request no original.

O token fica no segredo `UPSTREAM_PR_TOKEN` (token clássico, só com `public_repo`). Quando vencer, crie outro e troque o valor do segredo.
