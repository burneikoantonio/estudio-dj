#!/bin/bash
# Envia o Estúdio DJ para o GitHub num único commit, sem precisar do Git instalado.
# Uso: ./publicar.sh "o que mudou"
set -euo pipefail
cd "$(dirname "$0")"
GH=./.ferramentas/gh
REPO=${REPO:-burneikoantonio/estudio-dj}
MSG=${1:-"Atualiza o Estúdio DJ"}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# muda a versão do cache para o app instalado baixar a versão nova
V=$(date +%s)
sed -i "" -E "s#(src=\"js/[a-z0-9-]+\.js)(\?v=[0-9]+)?\"#\1?v=$V\"#g; s#(href=\"css/[a-z]+\.css)(\?v=[0-9]+)?\"#\1?v=$V\"#g" index.html
sed -i '' -E "s/const CACHE = 'estudio-dj-[^']*'/const CACHE = 'estudio-dj-$(date +%s)'/" sw.js

base=$($GH api "repos/$REPO/git/ref/heads/main" --jq .object.sha)
base_tree=$($GH api "repos/$REPO/git/commits/$base" --jq .tree.sha)

find . -type f -not -path './.git/*' -not -path './.ferramentas/*' -not -path './.claude/*' -not -name '.DS_Store' \
  | sed 's|^\./||' | sort > "$TMP/arquivos.txt"

echo '[]' > "$TMP/tree.json"
while IFS= read -r f; do
  jq -n --rawfile c <(base64 -i "$f") '{content: $c, encoding: "base64"}' > "$TMP/blob.json"
  sha=$($GH api "repos/$REPO/git/blobs" --input "$TMP/blob.json" --jq .sha)
  modo=100644; [ -x "$f" ] && modo=100755
  jq --arg p "$f" --arg s "$sha" --arg m "$modo" '. + [{path: $p, mode: $m, type: "blob", sha: $s}]' "$TMP/tree.json" > "$TMP/t2.json" && mv "$TMP/t2.json" "$TMP/tree.json"
done < "$TMP/arquivos.txt"

# árvore completa (sem base_tree): arquivos apagados aqui também somem do GitHub
jq -n --slurpfile t "$TMP/tree.json" '{tree: $t[0]}' > "$TMP/tree-body.json"
tree=$($GH api "repos/$REPO/git/trees" --input "$TMP/tree-body.json" --jq .sha)
jq -n --arg m "$MSG" --arg t "$tree" --arg p "$base" '{message: $m, tree: $t, parents: [$p]}' > "$TMP/commit.json"
commit=$($GH api "repos/$REPO/git/commits" --input "$TMP/commit.json" --jq .sha)
$GH api -X PATCH "repos/$REPO/git/refs/heads/main" -f sha="$commit" --silent
echo "Enviado: $(wc -l < "$TMP/arquivos.txt" | tr -d ' ') arquivos, commit ${commit:0:7}"
echo "App: https://burneikoantonio.github.io/estudio-dj/"
