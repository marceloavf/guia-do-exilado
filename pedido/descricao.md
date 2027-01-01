<!-- claude-projects-attribution: {"github_login":"marceloavf"} -->
_Requested by **Marcelo Augusto** · [project thread](https://claude.ai/code/project/chan_01Ki99iALYecmRYYWAcAXbiG?thread=cmsg_01Ki99iALYecmRYYWAcAXbiGAjfpGDjM4MJonQk3fhozZN)_

Rodar `dataParser/import-map-mods.mjs` de novo apagava os 17 modificadores de abismo (301 a 317) de `map-mods.json`: de 83 ficavam 66, sem nenhum erro. Eles foram escritos à mão e nunca existiram no arquivo do Exile-UI, de onde o script monta a lista.

Agora eles ficam como estão no arquivo. Rodei com o Exile-UI de 26/12 e os 83 continuam lá.

### Muda ou remove algo que já existe

Nada no app, e `map-mods.json` não muda neste PR. Só muda o script: antes ele apagava os 17, agora mantém. Se a fonte vier vazia, ele continua parando sem salvar.

### Testes

`test:map-regex` ganhou três conferências. Duas falham com o script antigo: rodar de novo mantém os 17, e eles ficam iguais. A terceira confere que uma fonte vazia continua sem mudar nada. Também passaram `item-parser`, `guide-content`, `regex-library`, `map-trade-screen`, `check:ipc` e `check:i18n`. Não abri o app, porque nada dele mudou.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01LdB6htLdHqcaXbqZF6gt9L
