#!/usr/bin/env bash
# Uso: abrir-pr.sh conferir | enviar
# Com "editar" no pedido.json, troca só o texto do pull request EDITAVEL, e não abre nada.
# conferir: valida pedido/ e compara o branch com o original, sem o token pessoal.
# enviar:   confere o token pessoal e, só com "abrir": true, abre o pull request.
# O log é público: nunca imprimir o token, nem usar set -x.
set -euo pipefail

ORIGINAL=zahduk/guia-do-exilado
BASE=main
DONO=marceloavf
FORK=$DONO/guia-do-exilado
PEDIDO=pedido/pedido.json
DESCRICAO=pedido/descricao.md
# O único pull request já aberto que pode ter o texto trocado, e o branch dele no fork.
EDITAVEL=61
EDITAVEL_BRANCH=claude/project-thread-ulj9hr

erro() { echo "::error title=Pedido recusado::$1"; exit 1; }
aviso() { echo "::notice title=$1::$2"; }

editar=$(jq -r '.editar // empty' "$PEDIDO") || erro "pedido.json inválido"
[[ -z $editar || $editar == "$EDITAVEL" ]] || erro "só o texto do pull request $EDITAVEL pode ser trocado"

jq -e '(.abrir|type) == "boolean" and all(.branch, .commit, .titulo; type == "string")' "$PEDIDO" >/dev/null 2>&1 \
  || erro "pedido.json precisa de abrir (true ou false), branch, commit e titulo"
abrir=$(jq -r .abrir "$PEDIDO")
branch=$(jq -r .branch "$PEDIDO")
commit=$(jq -r .commit "$PEDIDO")

[[ $branch =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ && $branch != *..* ]] || erro "nome de branch inválido"
[[ $branch != "$BASE" && $branch != "${GITHUB_REF_NAME:-}" ]] || erro "este branch não pode virar pull request"
[[ $commit =~ ^[0-9a-f]{40}$ ]] || erro "commit precisa ser o SHA completo"
jq -e '.titulo | test("\\S") and length <= 256 and (test("[\\r\\n]") | not)' "$PEDIDO" >/dev/null \
  || erro "o título precisa ter uma linha, com até 256 letras"
grep -q '[^[:space:]]' "$DESCRICAO" 2>/dev/null || erro "falta o texto em descricao.md"

# O pedido de troca de texto: o pull request está aberto, é do Marcelo e está no commit que o texto descreve.
conferir_edicao() {
  local pr
  [[ $branch == "$EDITAVEL_BRANCH" ]] || erro "o pull request $EDITAVEL sai do branch $EDITAVEL_BRANCH"
  pr=$(gh api "repos/$ORIGINAL/pulls/$EDITAVEL" --jq '[.state, .user.login, .head.repo.full_name, .head.ref, .head.sha] | join(" ")') \
    || erro "não deu para ler o pull request $EDITAVEL"
  [[ $pr == "open $DONO $FORK $EDITAVEL_BRANCH $commit" ]] || erro "o pull request $EDITAVEL não é o esperado: $pr"
  aviso "Pull request conferido" "$EDITAVEL aberto, em $commit"
}

conferir() {
  local atual comparacao status na_frente atras arquivos existente
  atual=$(gh api "repos/$FORK/git/ref/heads/$branch" --jq .object.sha) || erro "o branch $branch não existe no fork"
  [[ $atual == "$commit" ]] || erro "o branch $branch está em $atual, e o pedido é para $commit"

  comparacao=$(gh api "repos/$ORIGINAL/compare/$BASE...$DONO:$branch" \
    --jq '[.status, .ahead_by, .behind_by, (.files | length)] | @tsv') || erro "não deu para comparar com o original"
  IFS=$'\t' read -r status na_frente atras arquivos <<<"$comparacao"
  (( na_frente > 0 )) || erro "o branch não tem nada além do que já está no original"

  existente=$(gh api "repos/$ORIGINAL/pulls?state=all&head=$DONO:$branch" \
    --jq 'map("\(.number) (\(.state))") | join(", ")') || erro "não deu para ver os pull requests do original"
  [[ -z $existente ]] || erro "este branch já tem pull request no original: $existente"

  aviso "Branch conferido" "$branch: $status, $na_frente commits à frente e $atras atrás do original, $arquivos arquivos"
}

enviar() {
  local resposta login escopos validade url
  [[ -n ${GH_TOKEN:-} ]] || erro "o segredo UPSTREAM_PR_TOKEN não existe ou está vazio"
  resposta=$(gh api -i user 2>/dev/null | tr -d '\r') || erro "o GitHub recusou o token (vencido, apagado ou copiado errado)"
  login=$(sed '1,/^$/d' <<<"$resposta" | jq -r .login)
  escopos=$(sed -n '/^$/q; s/^x-oauth-scopes: *//Ip' <<<"$resposta")
  validade=$(sed -n '/^$/q; s/^github-authentication-token-expiration: *//Ip' <<<"$resposta")
  [[ $login == "$DONO" ]] || erro "o token é de outra conta"
  [[ $escopos == public_repo ]] || erro "o token precisa só da permissão public_repo, e tem: ${escopos:-nenhuma}"
  aviso "Token conferido" "conta $login, permissão $escopos, vencimento: ${validade:-sem data}"

  if [[ $abrir == true && -n $editar ]]; then
    conferir_edicao
    url=$(jq -n --rawfile corpo "$DESCRICAO" '{body: $corpo}' \
      | gh api -X PATCH "repos/$ORIGINAL/pulls/$EDITAVEL" --input - --jq .html_url) || erro "o GitHub não trocou o texto"
    aviso "Texto trocado" "$url"
    return
  fi
  if [[ $abrir != true ]]; then
    aviso "Nada foi aberto" "o pedido está só para conferir"
    return
  fi
  url=$(jq --rawfile corpo "$DESCRICAO" --arg head "$DONO:$branch" --arg base "$BASE" \
      '{title: .titulo, body: $corpo, head: $head, base: $base, maintainer_can_modify: true}' "$PEDIDO" \
    | gh api -X POST "repos/$ORIGINAL/pulls" --input - --jq .html_url) || erro "o GitHub não abriu o pull request"
  aviso "Pull request aberto" "$url"
}

case ${1:-} in
  conferir) if [[ -n $editar ]]; then conferir_edicao; else conferir; fi ;;
  enviar) enviar ;;
  *) erro "uso: abrir-pr.sh conferir | enviar" ;;
esac
