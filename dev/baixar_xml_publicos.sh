#!/usr/bin/env bash
# Baixa XMLs públicos de NF-e/NFC-e com os grupos novos do IBS e da CBS (diferimento, devolução de tributo,
# redução, tributação regular, compra governamental, crédito presumido, monofasia...) para o teste de tela.
#
#   - calculadora oficial (ReceitaFederal/calculadora-rtc-regime-regular, MIT): XMLs de teste, as entradas que
#     geram o XML a partir do cálculo e os cenários de cálculo (src/test/resources);
#   - sped-nfe (nfephp-org/sped-nfe): notas de exemplo do leiaute com todos os grupos preenchidos.
#
# Nada disso entra no repositório: fica em dados/xml-publicos/ (ignorado pelo git). O teste de tela usa a pasta
# se ela existir (ou a da variável XML_PUBLICOS).
#
#   bash dev/baixar_xml_publicos.sh
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
DESTINO="${XML_PUBLICOS:-$RAIZ/dados/xml-publicos}"

baixar() { # nome repositório padrões...
    local nome="$1" repo="$2"; shift 2
    if [[ -f "$DESTINO/$nome/.completo" ]]; then echo "✓ $nome já baixado"; return; fi
    rm -rf "${DESTINO:?}/$nome"
    mkdir -p "$DESTINO"
    git clone -q --depth 1 --filter=blob:none --sparse "$repo" "$DESTINO/$nome"
    git -C "$DESTINO/$nome" sparse-checkout set --no-cone "$@"
    rm -rf "$DESTINO/$nome/.git"
    touch "$DESTINO/$nome/.completo"
    echo "✓ $nome: $(find "$DESTINO/$nome" -name '*.xml' | wc -l) XMLs, $(find "$DESTINO/$nome" -name '*.json' | wc -l) JSONs"
}

baixar receita https://github.com/ReceitaFederal/calculadora-rtc-regime-regular.git \
    '/src/test/resources/xml/nfe/**' '/src/test/resources/xml/nfce/**' \
    '/src/test/resources/entradas/xml/**' '/src/test/resources/entradas/calculoscorretos/**' '/LICENSE'
baixar sped-nfe https://github.com/nfephp-org/sped-nfe.git '/examples/*.xml' '/examples/fixtures/*.xml' '/LICENSE*'
