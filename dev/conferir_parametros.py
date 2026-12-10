#!/usr/bin/env python3
"""Confere os parâmetros legais de web/parametros.js: o que venceu e o que ficou incoerente.

Uso:
    python3 dev/conferir_parametros.py              # mostra tudo; sai com erro só por incoerência
    python3 dev/conferir_parametros.py --estrito    # também sai com erro se algo venceu (teste diário)
    python3 dev/conferir_parametros.py --hoje 2027-12-20   # simula outra data

VENCIDO (aviso; erro com --estrito):
  - passou o prazo do Senado (15/12) e a CBS do ano seguinte não está em cbsReferencia;
  - passou o "revisar_ate" de algum parâmetro.
INCOERENTE (sempre erro):
  - parâmetro sem "fonte" ou com data inválida;
  - expressão regular de NCM inválida;
  - o cálculo de teste do motor (app/CalculadoraRTC.java) usa outra CBS;
  - README, ajuda da tela ou documentação não citam a CBS cobrada no último ano fixado
    (sinal de que um texto ficou com o valor antigo).
No GitHub Actions, cada achado vira uma anotação (::warning:: ou ::error::) na página da execução.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ARQUIVO = RAIZ / "web" / "parametros.js"
# Textos que explicam a CBS de 2027 para quem usa: todos têm de citar o valor em vigor.
TEXTOS_CBS = ["README.md", "web/index.html", "docs/pontos-de-atencao.md", "docs/perguntas-frequentes.md",
              "docs/entenda-a-reforma.md", "docs/guia-de-uso.md", "docs/como-funciona.md"]
NO_GITHUB = os.environ.get("GITHUB_ACTIONS") == "true"


def ler_parametros(texto: str) -> dict:
    """O JSON entre /* PARAMETROS-INICIO */ e /* PARAMETROS-FIM */."""
    m = re.search(r"/\*\s*PARAMETROS-INICIO\s*\*/(.*)/\*\s*PARAMETROS-FIM\s*\*/", texto, re.S)
    if not m:
        raise ValueError("marcadores PARAMETROS-INICIO / PARAMETROS-FIM não encontrados")
    return json.loads(m.group(1))


def data(valor: str, onde: str, achados: list) -> dt.date | None:
    try:
        return dt.date.fromisoformat(valor)
    except (TypeError, ValueError):
        achados.append(("erro", f"{onde}: data inválida {valor!r} (use AAAA-MM-DD)"))
        return None


def pct_br(v: float) -> str:
    """10.4 → "10,4%" (como os textos escrevem)."""
    return f"{v:g}".replace(".", ",") + "%"


def conferir(p: dict, hoje: dt.date, raiz: Path = RAIZ) -> list[tuple[str, str]]:
    achados: list[tuple[str, str]] = []

    # --- cada parâmetro: fonte, datas e revisão
    for nome, item in p.items():
        blocos = [(f"cbsReferencia.anos.{a}", v) for a, v in item.get("anos", {}).items()] if nome == "cbsReferencia" \
            else [(nome, item)]
        for onde, b in blocos:
            if not b.get("fonte") and not all(r.get("fonte") for r in b.get("regras", [{}])):
                achados.append(("erro", f"{onde}: falta a fonte"))
            if "conferido_em" in b:
                data(b["conferido_em"], f"{onde}.conferido_em", achados)
            elif nome != "cbsReferencia":
                achados.append(("erro", f"{onde}: falta conferido_em"))
            if "revisar_ate" in b:
                limite = data(b["revisar_ate"], f"{onde}.revisar_ate", achados)
                if limite and hoje > limite:
                    achados.append(("vencido", f"{onde}: revisar até {limite:%d/%m/%Y} — {b.get('motivo', 'confira na fonte')}"))
        for regra in item.get("sugestoes", []) + item.get("regras", []):
            try:
                re.compile(regra["ncm"])
            except re.error as e:
                achados.append(("erro", f"{nome}: expressão de NCM inválida {regra['ncm']!r} ({e})"))

    # --- CBS: o Senado fixa a do ano seguinte até 15/12
    cbs = p["cbsReferencia"]
    anos = sorted(int(a) for a in cbs["anos"])
    mes, dia = (int(x) for x in cbs.get("prazo_senado", "12-15").split("-"))
    if hoje > dt.date(hoje.year, mes, dia) and hoje.year + 1 not in anos:
        achados.append(("vencido", f"cbsReferencia: passou {dia:02d}/{mes:02d}/{hoje.year} e não há a referência de "
                                   f"{hoje.year + 1}. Confira a resolução do Senado e acrescente o ano."))
    if anos:
        ultimo = anos[-1]
        cobrada = round(cbs["anos"][str(ultimo)]["valor"]
                        - (p["reducaoCbs20272028"]["valor"] if ultimo <= 2028 else 0), 2)
        # O cálculo de teste do motor (Java) manda as alíquotas de 2027.
        java = (raiz / "app" / "CalculadoraRTC.java").read_text(encoding="utf-8")
        m = re.search(r'\\"cbs\\":([\d.]+)', java)
        primeiro = anos[0]
        esperada_java = round(cbs["anos"][str(primeiro)]["valor"] - p["reducaoCbs20272028"]["valor"], 2)
        if not m or float(m.group(1)) != esperada_java:
            achados.append(("erro", f"app/CalculadoraRTC.java: o cálculo de teste usa CBS {m and m.group(1)}, "
                                    f"esperado {esperada_java} ({primeiro})"))
        for rel in TEXTOS_CBS:
            texto = (raiz / rel).read_text(encoding="utf-8")
            if pct_br(cobrada) not in texto:
                achados.append(("erro", f"{rel}: não cita a CBS de {pct_br(cobrada)} ({ultimo}); "
                                        "o texto pode ter ficado com o valor antigo"))
    return achados


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--estrito", action="store_true", help="sai com erro também se algo venceu")
    ap.add_argument("--hoje", help="data a usar no lugar de hoje (AAAA-MM-DD)")
    args = ap.parse_args()
    hoje = dt.date.fromisoformat(args.hoje) if args.hoje else dt.date.today()
    try:
        p = ler_parametros(ARQUIVO.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        print(f"{'::error::' if NO_GITHUB else 'ERRO '}web/parametros.js: {e}")
        return 1
    achados = conferir(p, hoje)
    for tipo, msg in achados:
        if NO_GITHUB:
            print(f"::{'error' if tipo == 'erro' or args.estrito else 'warning'} title=Parâmetros legais::{msg}")
        else:
            print(f"  {'ERRO   ' if tipo == 'erro' else 'VENCIDO'}  {msg}")
    erros = sum(1 for t, _ in achados if t == "erro")
    vencidos = len(achados) - erros
    print(f"Parâmetros legais em {hoje:%d/%m/%Y}: {erros} incoerência(s), {vencidos} vencido(s).")
    return 1 if erros or (args.estrito and vencidos) else 0


if __name__ == "__main__":
    sys.exit(main())
