#!/usr/bin/env python3
"""Teste de ponta a ponta pela tela: abre a calculadora num navegador sem janela e usa as abas como uma pessoa.

Uso:  python3 dev/teste_tela.py http://localhost:8090 [--motor-real]

Com --motor-real (calculadora oficial de verdade) também confere valores que dependem das regras oficiais,
como o Imposto Seletivo do refrigerante. Requer: pip install playwright && playwright install chromium
"""
import glob
import io
import json
import os
import re
import sys
import zipfile
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8090"
REAL = "--motor-real" in sys.argv
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# XMLs públicos com os grupos novos do IBS e da CBS (bash dev/baixar_xml_publicos.sh); sem eles, essa parte é pulada
XML_PUBLICOS = os.environ.get("XML_PUBLICOS") or os.path.join(RAIZ, "dados", "xml-publicos")
RECEITA = os.path.join(XML_PUBLICOS, "receita", "src", "test", "resources")
falhas = []

# Grupos específicos do leiaute (NT 2025.002) cujos valores o teste muda para provocar divergência
GRUPOS_ESPECIFICOS = r"gDif|gDevTrib|gRed|gTribRegular|gTribCompraGov|gMono\w*|gIBSCredPres|gCBSCredPres|gEstornoCred|gAjusteCompet|gCredPresIBSZFM"


def nota_do_cenario(op, gerado, n):
    """NF-e mínima com os itens de um cenário oficial e os grupos IBSCBS que a própria calculadora gerou (xml/generate)."""
    dh = op.get("dhFatoGerador") or op.get("dataHoraEmissao")
    ibscbs = [re.search(r"<IBSCBS>.*?</IBSCBS>", d, re.S).group(0) for d in re.findall(r"<det nItem=\"\d+\">(.*?)</det>", gerado, re.S)]
    cg = re.search(r"<gCompraGov>.*?</gCompraGov>", gerado, re.S)
    dets, total = [], 0.0
    for k, (it, ib) in enumerate(zip(op["itens"], ibscbs), 1):
        base = float(it["baseCalculo"]); total += base
        dets.append(f"""<det nItem="{k}"><prod><cProd>{k}</cProd><xProd>Item {k} ({it['cClassTrib']})</xProd><NCM>{it.get('ncm', '00000000')}</NCM>
<CFOP>5102</CFOP><uCom>{it.get('unidade', 'UN')}</uCom><qCom>{it.get('quantidade', 1)}</qCom><vProd>{base:.2f}</vProd></prod><imposto>{ib}</imposto></det>""")
    return f"""<?xml version="1.0" encoding="UTF-8"?><NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe4326{n:040d}" versao="4.00">
<ide><cUF>43</cUF><mod>55</mod><serie>1</serie><nNF>{n}</nNF><dhEmi>{dh}</dhEmi>{cg.group(0) if cg else ""}</ide>
<emit><CNPJ>11111111000100</CNPJ><xNome>Emitente de teste</xNome><enderEmit><cMun>{op['municipio']}</cMun><UF>{op['uf']}</UF></enderEmit><CRT>3</CRT></emit>
<dest><CNPJ>22222222000100</CNPJ><xNome>Destinatario de teste</xNome><enderDest><cMun>{op['municipio']}</cMun><UF>{op['uf']}</UF></enderDest></dest>
{"".join(dets)}<total><ICMSTot><vProd>{total:.2f}</vProd><vNF>{total:.2f}</vNF></ICMSTot></total></infNFe></NFe>"""


def mudar_um_valor(xml):
    """Soma 1,00 ao primeiro valor não zerado de um grupo específico; devolve o XML e o nome do campo mudado."""
    for g in re.finditer(r"<(" + GRUPOS_ESPECIFICOS + r")>(.*?)</\1>", xml, re.S):
        for c in re.finditer(r"<([pv]\w+)>([\d.]+)</\1>", g.group(2)):
            if float(c.group(2)) != 0:
                ini = g.start(2) + c.start(2)
                return xml[:ini] + f"{float(c.group(2)) + 1:.2f}" + xml[ini + len(c.group(2)):], f"{g.group(1)}/{c.group(1)}"
    return None, None


def conferir(cond, msg):
    """Registra o resultado de uma verificação; as falhas são contadas no fim e definem o código de saída."""
    print(("  ok   " if cond else "  FALHA ") + msg)
    if not cond:
        falhas.append(msg)


def ponte_canal():
    """Porta e token da Ponte desta calculadora (o arquivo que o Aprendiz lê), ou None."""
    base = os.environ.get("XDG_STATE_HOME") or os.path.join(os.path.expanduser("~"), ".local", "state")
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA", "")
    arq = os.path.join(base, "jano" if os.name != "nt" else "Jano", "ponte", "calculadora-rtc.json")
    try:
        return json.load(open(arq, encoding="utf-8"))
    except (OSError, ValueError):
        return None


def ponte(canal, acao, parametros):
    """Pede uma ação como o Aprendiz pediria (POST /ponte/acao com o token) e devolve o JSON da resposta."""
    import urllib.request, urllib.error
    pedido = urllib.request.Request(f"http://127.0.0.1:{canal['porta']}/ponte/acao", method="POST",
                                    data=json.dumps({"id_pedido": "t", "acao": acao, "parametros": parametros}).encode(),
                                    headers={"Authorization": "Bearer " + canal["token"], "Content-Type": "application/json"})
    abrir = urllib.request.build_opener(urllib.request.ProxyHandler({})).open
    try:
        with abrir(pedido, timeout=90) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        corpo = json.load(e)
        return {"ok": False, "erro": corpo.get("erro", corpo)}


def status(pg, sel):
    """Texto da linha de status de uma aba (vazia ou "Pronto." quando deu certo)."""
    return pg.inner_text(sel).strip()


with sync_playwright() as p:
    nav = p.chromium.launch()
    pg = nav.new_page(viewport={"width": 1300, "height": 900})
    # Sem a oferta de instalar o Aprendiz na primeira abertura (1.12): a janela cobriria a tela do teste.
    pg.add_init_script("try { localStorage.setItem('aprendiz-nao-oferecer', '1') } catch (e) {}")
    erros_js = []
    pg.on("pageerror", lambda e: erros_js.append(str(e)))
    pg.on("dialog", lambda d: d.accept())
    pg.goto(URL + "/?limpar")
    pg.wait_for_url(lambda u: "limpar" not in u)
    pg.wait_for_function("typeof jaIniciouApp !== 'undefined' && jaIniciouApp && document.querySelectorAll('#op-mun option').length > 1", timeout=180_000)
    pg.wait_for_timeout(1500)

    print("Exemplo do dia a dia")
    pg.select_option("#sel-exemplo", "diaadia")
    pg.wait_for_function("estado.itens.length > 5")

    print("Calcular nota em 2026")
    pg.fill("#op-data", "2026-12-01"); pg.dispatch_event("#op-data", "change"); pg.wait_for_timeout(1500)
    pg.click("#btn-calcular"); pg.wait_for_function("!document.querySelector('#btn-calcular').disabled", timeout=60_000)
    r = pg.evaluate("estado.ultimoCalculo?.resultado")
    conferir(status(pg, "#calc-status") == "Pronto.", f"status: {status(pg, '#calc-status')!r}")
    conferir(r and r["comErro"] == 0, "nenhum item com erro em 2026")
    conferir(r and r["tot"]["cbs"] > 0, f"CBS de teste calculada: {r and r['tot']['cbs']}")

    print("Calcular nota em 2027")
    pg.fill("#op-data", "2027-03-01"); pg.dispatch_event("#op-data", "change"); pg.wait_for_timeout(2500)
    conferir(pg.input_value("#aliq-cbs") != "", f"alíquota da CBS preenchida: {pg.input_value('#aliq-cbs')}")
    pg.click("#btn-calcular"); pg.wait_for_function("!document.querySelector('#btn-calcular').disabled", timeout=60_000)
    r = pg.evaluate("estado.ultimoCalculo?.resultado")
    conferir(status(pg, "#calc-status") == "Pronto.", f"status: {status(pg, '#calc-status')!r}")
    conferir(r and r["comErro"] == 0, "nenhum item com erro em 2027")
    conferir(r and r["tot"]["is"] > 0, f"Imposto Seletivo calculado: {r and r['tot']['is']}")

    print("Calcular nota em janeiro de 2027 (antes do início do Imposto Seletivo)")
    pg.fill("#op-data", "2027-01-15"); pg.dispatch_event("#op-data", "change"); pg.wait_for_timeout(2500)
    pg.click("#btn-calcular"); pg.wait_for_function("!document.querySelector('#btn-calcular').disabled", timeout=60_000)
    r = pg.evaluate("estado.ultimoCalculo?.resultado")
    conferir(r and r["comErro"] == 0, "nenhum item com erro em janeiro de 2027")
    conferir(r and r["tot"]["is"] == 0, f"Imposto Seletivo zero antes de 02/02/2027 (MP 1.399/2026): {r and r['tot']['is']}")
    conferir("2 de fevereiro de 2027" in status(pg, "#calc-status"), f"aviso do início do IS: {status(pg, '#calc-status')!r}")
    pg.fill("#op-data", "2027-03-01"); pg.dispatch_event("#op-data", "change"); pg.wait_for_timeout(1500)

    print("Comparar datas")
    pg.click("[data-aba=comparar]")
    pg.fill("#cmp-a", "2026-12-01"); pg.dispatch_event("#cmp-a", "change")
    pg.fill("#cmp-b", "2027-07-15"); pg.dispatch_event("#cmp-b", "change"); pg.wait_for_timeout(2500)
    pg.click("#btn-comparar"); pg.wait_for_function("!document.querySelector('#btn-comparar').disabled", timeout=60_000)
    c = pg.evaluate("estado.ultimaComparacao")
    conferir(status(pg, "#cmp-status") == "", f"status: {status(pg, '#cmp-status')!r}")
    conferir(c and c["ra"]["comErro"] == 0 and c["rb"]["comErro"] == 0, "comparação sem itens com erro")
    with pg.expect_download() as dl:
        pg.click("#btn-cmp-csv")
    csv = open(dl.value.path(), encoding="utf-8-sig", newline="").read().strip().split("\r\n")
    conferir(c and len(csv) == len(c["ra"]["itens"]) + 2 and csv[0].count(";") == 20, f"CSV da comparação: {len(csv)} linhas, {csv[0]}")

    q = c and {x: [c[t][x] for t in ("ta", "tb")] for x in ("pc", "icms", "cbs", "total", "antigos", "novos")}
    conferir(q and q["pc"][0] > 0 and q["pc"][1] == 0 and q["icms"][1] > 0 and q["novos"][0] == 0 and q["novos"][1] > 0, f"tributos antigos e novos nas duas datas: {q}")
    conferir(all(x in pg.inner_text("#cmp-resultado") for x in ("Tributos antigos", "PIS/Cofins", "ICMS", "Todos os tributos")), "quadro de tributos antigos e novos na comparação")
    print("Antes e depois (comércio)")
    pg.click("[data-aba=antesdepois]"); pg.wait_for_timeout(2500)
    pg.click("#btn-antesdepois"); pg.wait_for_function("!document.querySelector('#btn-antesdepois').disabled", timeout=60_000)
    ad = pg.evaluate("(estado.ultimoAntesDepois || []).map(x => ({d: x.it.descricao, erro: x.erro || null, is: x.depois.is, P: x.P, preco: x.preco}))")
    conferir(status(pg, "#ad-status") == "", f"status: {status(pg, '#ad-status')!r}")
    conferir(ad and not any(x["erro"] for x in ad), "antes e depois sem itens com erro")
    with pg.expect_download() as dl:
        pg.click("#btn-ad-csv")
    csv = open(dl.value.path(), encoding="utf-8-sig", newline="").read().strip().split("\r\n")
    conferir(ad and len(csv) == len(ad) + 2 and "Preco estimado depois" in csv[0], f"CSV do antes e depois: {len(csv)} linhas")
    refri = next((x for x in ad if x["d"].startswith("Refrigerante")), None)
    if REAL:
        # comércio: IS = preço de fábrica (60% de R$ 10,00) × 2,6% = R$ 0,156
        conferir(refri and abs(refri["is"] - 0.156) < 0.02, f"IS do refrigerante perto de R$ 0,16: {refri and refri['is']}")
    conferir(all(0.7 < x["preco"] / x["P"] < 1.3 for x in ad if x["P"]), "preços estimados dentro de ±30%")

    print("Conferir NF-e (nota de exemplo de 2027)")
    pg.click("[data-aba=nfe]")
    pg.click("#btn-nfe-exemplo"); pg.wait_for_function("estado.nfe && estado.itens.length === 4", timeout=30_000); pg.wait_for_timeout(2500)
    conferir(pg.input_value("#op-data") == "2027-03-01", f"data da nota levada para a nota: {pg.input_value('#op-data')}")
    pg.click("#btn-conferir"); pg.wait_for_function("!document.querySelector('#btn-conferir').disabled", timeout=60_000)
    sit = pg.evaluate("(estado.nfeConferencia?.linhas || []).map(l => [l.situacao, l.erros.map(e => e.detail || e.title).join(' ')])")
    conferir(status(pg, "#nfe-status") == "", f"status: {status(pg, '#nfe-status')!r}")
    conferir([s for s, _ in sit] == ["confere", "confere", "diverge", "confere"], f"situações esperadas (itens 1, 2 e 4 conferem; 3 diverge): {sit}")

    print("Conferir várias notas (XML solto + .zip com repetida e arquivo inválido)")
    exemplo = open(os.path.join(RAIZ, "web", "exemplos", "nfe-exemplo-2027.xml"), "rb").read()
    outra = exemplo.replace(b"0000012341000012341", b"0000012342000012342").replace(b"<nNF>1234</nNF>", b"<nNF>1235</nNF>")
    zbuf = io.BytesIO()
    with zipfile.ZipFile(zbuf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("notas/nota-1234.xml", exemplo)
        z.writestr("notas/nota-1234-copia.xml", exemplo)
        z.writestr("notas/quebrada.xml", b"<nfeProc><NFe>")
        z.writestr("leia-me.txt", b"ignorado")
    pg.set_input_files("#inp-nfe-lote", [
        {"name": "nota-1235.xml", "mimeType": "text/xml", "buffer": outra},
        {"name": "lote.zip", "mimeType": "application/zip", "buffer": zbuf.getvalue()},
    ])
    pg.wait_for_function("estado.lote && estado.lote.notas.every(x => x.erro || x.res)", timeout=90_000)
    lote = pg.evaluate("estado.lote.notas.map(x => [x.arquivo, x.situacao || null, x.erro || null])")
    conferir(len(lote) == 4, f"4 XMLs no lote (o .txt do zip fica de fora): {lote}")
    conferir([x[1] for x in lote if not x[2]] == ["diverge", "diverge"], f"as duas notas divergem no item 3: {lote}")
    conferir(sum(1 for x in lote if x[2] and "repetida" in x[2]) == 1, f"nota repetida apontada: {lote}")
    conferir(sum(1 for x in lote if x[2] and "não é uma NF-e" in x[2]) == 1, f"XML quebrado apontado: {lote}")
    conferir("2 divergem" in " ".join(pg.inner_text("#nfe-lote").split()), "placar do lote")
    with pg.expect_download() as dl:
        pg.click("#btn-lote-csv")
    csv_itens = open(dl.value.path(), encoding="utf-8-sig", newline="").read().strip().split("\r\n")
    conferir(len(csv_itens) == 1 + 4 + 4 + 2, f"CSV do lote com um item por linha: {len(csv_itens)} linhas")
    with pg.expect_download() as dl:
        pg.click("#btn-lote-csv-notas")
    csv_notas = open(dl.value.path(), encoding="utf-8-sig", newline="").read().strip().split("\r\n")
    conferir(len(csv_notas) == 5 and "Diverge" in csv_notas[1], f"CSV do lote com uma nota por linha: {csv_notas[:2]}")
    pg.click("[data-abrir-lote='0']")
    pg.wait_for_function("estado.nfe && estado.nfe.cab.numero === '1235' && estado.nfeConferencia", timeout=30_000)
    sit = pg.evaluate("estado.nfeConferencia.linhas.map(l => l.situacao)")
    conferir(sit == ["confere", "confere", "diverge", "confere"], f"Ver itens abre a nota já conferida: {sit}")
    pg.click("#btn-lote-fechar")
    conferir(pg.is_hidden("#nfe-lote"), "fechar o lote")

    print("Nota de homologação emitida em 2026 com as regras de 2027 (colada da tela do navegador)")
    sim = open(os.path.join(RAIZ, "dev", "nota-simulada-2027.txt"), encoding="utf-8").read()
    pg.click("[data-aba=nfe]")
    conferir_nota = lambda: (pg.click("#btn-conferir"), pg.wait_for_function("estado.nfeConferencia && !document.querySelector('#btn-conferir').disabled", timeout=60_000))
    def abrir(xml):
        pg.evaluate("estado.nfeRegra = null")
        pg.click("#btn-nfe-colar"); pg.fill("#colar-xml", xml); pg.click("#btn-colar-abrir")
        pg.wait_for_function("!document.querySelector('#dlg-colar').open", timeout=30_000); pg.wait_for_timeout(1500)
    abrir(sim)
    conferir(pg.input_value("#op-data") == "2027-01-04", f"regras do primeiro dia útil de 2027: {pg.input_value('#op-data')}")
    conferir_nota()
    c = pg.evaluate("({ cen: estado.nfeConferencia.cenarios.map(x => [x.data, x.erro || situacaoDaNota(x.linhas)]), pontos: estado.nfeConferencia.pontos.map(p => [p.nivel, p.titulo, p.esperado]), k: estado.nfeConferencia.comparacao })")
    conferir(c["cen"] == [["2027-01-04", "confere"], ["2026-12-10", "diverge"]], f"confere em 2027 e diverge na emissão: {c['cen']}")
    conferir([p[1] for p in c["pontos"] if p[0] == "corrigir"] == ["Total do item (vItem)", "Total da nota com tributos novos (vNFTot)"], f"pontos a corrigir: {c['pontos']}")
    conferir(all(p[2] == 3368.90 for p in c["pontos"] if p[0] == "corrigir"), "total esperado com CBS e IBS: 3.368,90")
    k = c["k"]
    # L = 2.500; 2026: 2.500 / (0,82 × 0,9075) = 3.359,54; 2027: ICMS = 18% × (2.500 + 262,50) / 0,82 = 606,40
    conferir(not k.get("erro") and [k["a"][x] for x in ("pc", "icms", "total", "preco")] == [254.82, 604.72, 859.54, 3359.54], f"tributos de 2026 sobre R$ 2.500 líquidos: {k.get('erro') or k['a']}")
    conferir(not k.get("erro") and [k["b"][x] for x in ("pc", "icms", "cbs", "ibs", "total", "preco")] == [0, 606.4, 260, 2.5, 868.9, 3368.9], f"tributos de 2027: {k.get('erro') or k['b']}")
    pg.fill("#nfe-cmp-pc", "3.65"); pg.dispatch_event("#nfe-cmp-pc", "change"); pg.wait_for_timeout(1500)
    conferir(pg.evaluate("estado.nfeConferencia.comparacao.a.pc") == 94.71, "PIS/Cofins de 2026 ajustado no quadro refaz a comparação")
    pg.check("input[name=nfe-modo][value=emissao]"); pg.wait_for_function("estado.nfeConferencia && estado.nfeConferencia.data === '2026-12-10' && !document.querySelector('#btn-conferir').disabled", timeout=60_000)
    conferir(pg.evaluate("situacaoDaNota(estado.nfeConferencia.linhas)") == "diverge", "pela data de emissão, diverge")
    conferir(pg.evaluate("estado.nfeConferencia.pontos.some(p => p.titulo.startsWith('PIS e Cofins zerados') && p.nivel === 'corrigir')"), "em 2026, PIS/Cofins zerado é apontado")
    # produção: a data nunca muda sozinha
    abrir(sim.replace("<tpAmb>2<", "<tpAmb>1<"))
    conferir(pg.input_value("#op-data") == "2026-12-10" and "Atenção" in pg.inner_text("#nfe-regra-texto"), "nota de produção fica na data de emissão, com aviso")
    abrir(sim); pg.click("[data-aba=calcular]"); pg.click("#btn-calcular")
    pg.wait_for_function("!document.querySelector('#btn-calcular').disabled", timeout=60_000)
    r = pg.evaluate("estado.ultimoCalculo?.resultado")
    conferir(r and r["tot"]["cbs"] == 260 and r["tot"]["valor"] == 2500, f"Calcular nota usa o valor sem ICMS da NF-e: {r and r['tot']}")
    conferir("recolhidos" in pg.evaluate("(() => { try { limparXmlDaTela('+ <ide>'); return ''; } catch (e) { return e.message; } })()"), "grupo recolhido no texto copiado é recusado")
    pg.click("[data-aba=nfe]")
    duas = "<enviNFe xmlns='http://www.portalfiscal.inf.br/nfe'>" + "".join(re.search(r"<NFe.*</NFe>", x.decode(), re.S).group(0) for x in (exemplo, outra)) + "</enviNFe>"
    pg.set_input_files("#inp-nfe-lote", [{"name": "envio.xml", "mimeType": "text/xml", "buffer": duas.encode()}, {"name": "sim.xml", "mimeType": "text/xml", "buffer": sim.encode()}])
    pg.wait_for_function("estado.lote && estado.lote.notas.length === 3 && estado.lote.notas.every(x => x.erro || x.res)", timeout=90_000)
    lote = pg.evaluate("estado.lote.notas.map(x => [x.situacao || x.erro, x.regras?.data, x.regras?.simulada])")
    conferir(lote == [["diverge", "2027-03-01", False], ["diverge", "2027-03-01", False], ["confere", "2027-01-04", True]], f"envio com duas notas separado, e simulação reconhecida no lote: {lote}")
    pg.click("#btn-lote-fechar")

    print("Estado para estado e município para município")
    icms = lambda o, d, cli="revenda", imp=False, data="2026-12-17": pg.evaluate("([o, d, c, i, dt]) => { const x = icmsDaOperacao(dt, { ufO: o, ufD: d, cliente: c, importado: i }); return [x.nominal, Math.round(x.difal * 1e4) / 1e4, Math.round(x.total * 1e4) / 1e4]; }", [o, d, cli, imp, data])
    for args, esp in [(("SP", "BA"), [7, 0, 0.07]), (("SP", "ES"), [7, 0, 0.07]), (("SP", "RJ"), [12, 0, 0.12]), (("ES", "SP"), [12, 0, 0.12]), (("BA", "SP"), [12, 0, 0.12]), (("SP", "BA", "revenda", True), [4, 0, 0.04]),
                      (("SP", "RJ", "final"), [12, 0.1, 0.22]),       # base única: 20% + 2% de fundo − 12%
                      (("SP", "MG", "final"), [12, 0.0732, 0.1932]),  # base dupla: (18% − 12%) ÷ 82%
                      (("MS", "MS", "revenda", False, "2027-03-10"), [17, 0, 0.17]), (("MS", "MS", "revenda", False, "2027-03-11"), [19, 0, 0.19]),
                      (("SP", "BA", "revenda", False, "2030-01-10"), [7, 0, 0.056]), (("SP", "BA", "final", False, "2033-01-10"), [7, 0, 0])]:
        r = icms(*args); conferir(r == esp, f"ICMS {args}: {r} (esperado {esp})")
    # NF-e interestadual a consumidor final: SP → Salvador/BA, com DIFAL em base única (R$ 1.000 × 13,5%)
    det_dif = "<ICMSUFDest><vBCUFDest>1000.00</vBCUFDest><pICMSUFDest>20.5000</pICMSUFDest><pICMSInter>7.00</pICMSInter><pICMSInterPart>100.0000</pICMSInterPart><vICMSUFDest>%s</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet></ICMSUFDest>"
    def interestadual(dif="135.00", p="7.00", extra="", com=True, cbs="6.38", base="708.75"):
        imp = f"""<ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>1000.00</vBC><pICMS>{p}</pICMS><vICMS>{float(p) * 10:.2f}</vICMS></ICMS00></ICMS>
<PIS><PISAliq><CST>01</CST><vBC>795.00</vBC><pPIS>1.65</pPIS><vPIS>13.12</vPIS></PISAliq></PIS><COFINS><COFINSAliq><CST>01</CST><vBC>795.00</vBC><pCOFINS>7.60</pCOFINS><vCOFINS>60.42</vCOFINS></COFINSAliq></COFINS>{det_dif % dif if com else ""}"""
        return f"""<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe35261200000000000000550010000050001000050000" versao="4.00"><ide><cUF>35</cUF><mod>55</mod><serie>1</serie><nNF>5000</nNF><dhEmi>2026-12-17T10:00:00-03:00</dhEmi><tpNF>1</tpNF><idDest>2</idDest><tpAmb>1</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>2</indPres>{extra}</ide>
<emit><CNPJ>11111111000100</CNPJ><xNome>Emitente</xNome><enderEmit><cMun>3550308</cMun><UF>SP</UF></enderEmit><CRT>3</CRT></emit><dest><CPF>00000000000</CPF><xNome>Cliente</xNome><enderDest><cMun>2927408</cMun><UF>BA</UF></enderDest><indIEDest>9</indIEDest></dest>@ENTREGA@
<det nItem="1"><prod><cProd>1</cProd><xProd>Produto</xProd><NCM>39249000</NCM><CFOP>6107</CFOP><uCom>UN</uCom><qCom>1</qCom><vProd>1000.00</vProd><indTot>1</indTot></prod><imposto>{imp}</imposto></det>
<total><ICMSTot><vICMS>{float(p) * 10:.2f}</vICMS><vProd>1000.00</vProd><vNF>1000.00</vNF></ICMSTot></total><transp><modFrete>@FRETE@</modFrete></transp></infNFe></NFe>"""
    fechar = lambda x, ent="", fr="0": x.replace("@ENTREGA@", ent).replace("@FRETE@", fr)
    ler = lambda x: pg.evaluate("(x) => { const n = lerNfe(x); return [n.cab.local.uf, n.cab.local.mun, n.cab.local.de]; }", x)
    conferir(ler(fechar(interestadual())) == ["BA", "2927408", "destinatário"], "IBS vai para o destinatário")
    conferir(ler(fechar(interestadual(), "<entrega><cMun>2611606</cMun><UF>PE</UF></entrega>"))[:2] == ["PE", "2611606"], "com endereço de entrega, IBS vai para ele")
    conferir(ler(fechar(interestadual(), fr="9").replace("<indPres>2<", "<indPres>1<"))[:2] == ["SP", "3550308"], "retirada no balcão: IBS fica no estabelecimento")
    conferir(ler(fechar(interestadual(extra="<cMunFGIBS>3106200</cMunFGIBS>")))[:2] == ["MG", "3106200"], "município do IBS declarado na nota vale primeiro")
    pontos = lambda x: pg.evaluate("(x) => { const n = lerNfe(x); return verificarNota(n, n.cab.dhEmi.slice(0, 10)).map((p) => p.titulo); }", x)
    conferir(not [p for p in pontos(fechar(interestadual())) if "DIFAL" in p or "interestadual" in p], f"DIFAL certo não é apontado: {pontos(fechar(interestadual()))}")
    conferir("DIFAL não destacado" in pontos(fechar(interestadual(com=False))), "falta do DIFAL apontada")
    conferir("Valor do DIFAL" in pontos(fechar(interestadual(dif="99.00"))), "DIFAL errado apontado")
    conferir("Alíquota interestadual do ICMS" in pontos(fechar(interestadual(p="12.00"))), "12% de SP para BA apontado")
    abrir(fechar(interestadual()))
    conferir([pg.input_value(x) for x in ("#op-uf-orig", "#op-mun-orig", "#op-uf", "#op-cliente")] == ["SP", "3550308", "BA", "final"], "a nota leva origem, destino e quem compra para a tela")
    conferir_nota()
    k = pg.evaluate("estado.nfeConferencia.comparacao")
    # valor líquido: 1.000 − 70 (ICMS) − 135 (DIFAL) − 73,54 (PIS/Cofins)
    conferir(not k.get("erro") and k["a"]["L"] == 721.46 and k["a"]["difal"] > 0 and k["b"]["difal"] > 0, f"comparação com DIFAL: {k.get('erro') or [k['a']['L'], k['a']['difal'], k['b']['difal']]}")
    print("Linha do tempo e alíquota própria do local")
    pg.click("[data-aba=calcular]"); pg.evaluate("document.querySelector('.op-proprias').open = true")
    pg.select_option("#op-prop-ano", "2033"); pg.fill("#op-prop-mun", "3"); pg.dispatch_event("#op-prop-mun", "change"); pg.wait_for_timeout(800)
    pg.click("[data-aba=comparar]"); pg.click("#btn-linha-tempo"); pg.wait_for_function("!document.querySelector('#btn-linha-tempo').disabled", timeout=90_000)
    lt = pg.evaluate("(estado.linhaDoTempo || []).map(t => ({ ano: t.ano, pc: t.pc, icms: t.icms, difal: t.difal, cbs: t.cbs, ibs: t.ibs, mun: t.ref && t.ref.ibsMunicipal }))")
    conferir([t["ano"] for t in lt] == list(range(2026, 2034)), f"oito anos calculados: {status(pg, '#cmp-status')}")
    conferir(lt and lt[0]["pc"] > 0 and lt[1]["pc"] == 0 and lt[3]["icms"] < lt[2]["icms"] and lt[7]["icms"] == lt[7]["difal"] == 0 and lt[7]["ibs"] > lt[6]["ibs"], f"transição ano a ano: {lt}")
    conferir(lt and lt[7]["mun"] == 3, "alíquota municipal informada vale em 2033")
    pg.evaluate("localStorage.removeItem('calc-rtc-locais')")
    pg.evaluate("definirOrigem('')"); pg.wait_for_timeout(300)

    if os.path.isdir(RECEITA):
        print("Grupos específicos do IBS e da CBS (XMLs públicos: calculadora oficial e sped-nfe)")
        # 1) leitura: notas completas de exemplo abrem e trazem os grupos novos
        notas = [f for f in sorted(glob.glob(os.path.join(XML_PUBLICOS, "**", "*.xml"), recursive=True))
                 if "<emit>" in open(f, encoding="utf-8", errors="replace").read() and "<det " in open(f, encoding="utf-8", errors="replace").read()]
        lidas = pg.evaluate("""(xs) => xs.map((x) => { try { const n = lerNfe(x);
            return [n.itens.length, n.itens.reduce((a, i) => a + Object.keys(i.ibscbs?.grupos || {}).length, 0), null]; }
            catch (e) { return [0, 0, e.message]; } })""", [open(f, encoding="utf-8", errors="replace").read() for f in notas])
        ruins = [(os.path.basename(f), r[2]) for f, r in zip(notas, lidas) if r[2]]
        conferir(len(notas) >= 5 and not ruins, f"{len(notas)} notas públicas abrem sem erro: {ruins}")
        conferir(sum(1 for r in lidas if r[1] > 0) >= 3, f"grupos específicos lidos: {[os.path.basename(f) + ':' + str(r[1]) for f, r in zip(notas, lidas) if r[1]]}")
        # 2) comparação: o XML que a calculadora oficial gera (entradas/xml/nfe.xml) bate com o JSON de onde ele saiu
        xml_of = open(os.path.join(RECEITA, "entradas", "xml", "nfe.xml"), encoding="utf-8").read()
        json_of = json.load(open(os.path.join(RECEITA, "entradas", "xml", "entrada.json"), encoding="utf-8"))
        r = pg.evaluate("""([x, j]) => {
            const ib = new DOMParser().parseFromString(x, "application/xml").getElementsByTagNameNS("*", "IBSCBS")[0];
            const nota = gruposDoXml(ib), oficial = gruposDoJson(j.objetos[0].tribCalc.IBSCBS);
            const igual = compararGrupos(nota, oficial);
            const chave = Object.keys(nota)[0];
            const mudado = compararGrupos({ ...nota, [chave]: String(Number(nota[chave]) + 1) }, oficial);
            const comDif = { ...oficial, "gIBSCBS/gIBSUF/gDif/pDif": "30.00", "gIBSCBS/gIBSUF/gDif/vDif": "12.34" };
            const semNaNota = compararGrupos(nota, comDif);
            const soNota = compararGrupos({ ...nota, "gIBSCBS/gCBS/gDevTrib/vDevTrib": "5.00" }, oficial);
            return { campos: Object.keys(nota).length, igual, mudado, semNaNota, soNota };
        }""", [xml_of, json_of])
        conferir(r["campos"] > 3 and not r["igual"]["div"] and not r["igual"]["soNota"], f"XML gerado pela calculadora oficial bate com o JSON dela ({r['campos']} campos): {r['igual']}")
        conferir(len(r["mudado"]["div"]) == 1, f"um valor mudado vira uma divergência: {r['mudado']['div']}")
        conferir(any("diferimento" in d and "não traz" in d for d in r["semNaNota"]["div"]), f"grupo calculado e ausente na nota diverge: {r['semNaNota']['div']}")
        conferir(r["soNota"]["soNota"] == ["CBS › devolução de tributo"] and not r["soNota"]["div"], f"grupo só da nota aparece como sem cálculo, sem divergir: {r['soNota']}")
        # 3) pela tela: uma nota pública com os grupos novos é conferida até o fim, sem erro de JavaScript
        com_grupos = [f for f, l in zip(notas, lidas) if l[1] > 0]
        if com_grupos:
            pg.click("[data-aba=nfe]")
            pg.set_input_files("#inp-nfe", com_grupos[0])
            pg.wait_for_function("estado.nfe && !estado.nfeConferencia || document.querySelector('#nfe-status').textContent", timeout=30_000)
            if pg.is_visible("#btn-conferir"):
                pg.click("#btn-conferir")
                pg.wait_for_function("estado.nfeConferencia || document.querySelector('#nfe-status').className.includes('erro')", timeout=90_000)
            conferir(not erros_js, f"nota pública com grupos conferida pela tela sem erro de JavaScript ({os.path.basename(com_grupos[0])}): {erros_js}")

        if REAL:
            print("Grupos específicos com a calculadora oficial: cenários dela, XML gerado por ela, conferência tem de bater")
            pasta = os.path.join(RECEITA, "entradas", "calculoscorretos")
            cenarios = sorted(glob.glob(os.path.join(pasta, "Teste_*.json"))) + sorted(glob.glob(os.path.join(pasta, "compras-governamentais", "testes", "cenario_0[1-6]_*_input.json")))
            com_grupo = 0
            for i, f in enumerate(cenarios, 1):
                op = json.load(open(f, encoding="utf-8"))
                if any(it.get("impostoSeletivo") for it in op["itens"]):
                    continue  # a base com Imposto Seletivo depende de outros campos da nota: fora deste teste
                op["tpDoc"] = 55  # a conferência é de NF-e: o cenário tem de valer para o modelo 55
                nome = os.path.relpath(f, pasta)
                res = pg.evaluate("""async (op) => {
                    const pedir = async (url, corpo, xml) => { const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
                        return { status: r.status, corpo: xml ? await r.text() : await r.json().catch(() => null) }; };
                    const roc = await pedir("/api/calculadora/regime-geral", op);
                    // 404/422: a calculadora desta versão não tem a classificação na data do cenário, não a vincula à
                    // NF-e ou ainda não a implementou. É o cenário que não se aplica, não a conferência que falhou.
                    if (roc.status === 404 || roc.status === 422) return { pulado: roc.status + " " + (roc.corpo?.detail || roc.corpo?.title || "") };
                    if (roc.status !== 200) return { erro: "regime-geral " + roc.status + " " + JSON.stringify(roc.corpo).slice(0, 300) };
                    const x = await pedir("/api/calculadora/xml/generate?tipo=nfe", roc.corpo, true);
                    if (x.status !== 200) return { erro: "xml/generate " + x.status + " " + String(x.corpo).slice(0, 300) };
                    return { xml: x.corpo };
                }""", op)
                if res.get("pulado"):
                    print(f"  --   {nome}: pulado, a calculadora oficial não calcula este cenário para NF-e ({res['pulado'][:160]})")
                    continue
                if res.get("erro"):
                    conferir(False, f"{nome}: {res['erro']}")
                    continue
                if not re.search(r"<(" + GRUPOS_ESPECIFICOS + r")>", res["xml"]):
                    continue
                com_grupo += 1
                nota = nota_do_cenario(op, res["xml"], i)
                aliq = op["itens"][0].get("aliquotasNominais")
                conf = """async ([x, aliq, local]) => { try { const c = await conferenciaRegular(lerNfe(x), aliq, local);
                    return c.linhas.map((l) => [l.situacao, l.div, l.erros.map((e) => e.detail || e.title)]); } catch (e) { return [["erro", [e.message], []]]; } }"""
                local = {"uf": op["uf"], "mun": str(op["municipio"])}
                linhas = pg.evaluate(conf, [nota, aliq, local])
                conferir(all(l[0] == "confere" for l in linhas), f"{nome}: a nota com os grupos gerados pela calculadora oficial confere: {linhas}")
                mudada, campo = mudar_um_valor(nota)
                if mudada:
                    linhas = pg.evaluate(conf, [mudada, aliq, local])
                    conferir(any(l[0] == "diverge" for l in linhas), f"{nome}: com {campo} mudado, a conferência diverge: {[l[1] for l in linhas]}")
            conferir(com_grupo >= 3, f"cenários oficiais com grupos específicos conferidos: {com_grupo}")

    print("Simples Nacional (exemplo: serviço de microempresa, Anexo III, 1ª faixa)")
    pg.click("[data-aba=calcular]")
    pg.select_option("#sel-exemplo", "simples")
    pg.wait_for_function("estado.itens.length === 1 && document.querySelector('#em-regime').value === 'simples'")
    conferir(pg.is_visible("#em-sn"), "painel do Simples visível")

    def calcular_em(data):
        pg.fill("#op-data", data); pg.dispatch_event("#op-data", "change"); pg.wait_for_timeout(1500)
        pg.click("#btn-calcular"); pg.wait_for_function("!document.querySelector('#btn-calcular').disabled", timeout=60_000)
        return pg.evaluate("estado.ultimoCalculo?.resultado")

    r = calcular_em("2026-10-15")
    conferir(r and r["modo"] == "sn-2026" and r["tot"]["cbs"] == 0 and r["tot"]["ibs"] == 0, f"2026: Simples sem CBS e IBS: {r and (r['modo'], r['tot'])}")
    conferir(r and r["regular"] and r["regular"]["cbs"] > 0, "2026: referência do regime regular calculada")
    # DAS de 6%: IRPJ 24,07 + CSLL 21,06 + PIS/Cofins 93,86 + CPP 261,12 + ISS 201,55 = 601,66 (soma das partes, como no PGDAS)
    conferir(r and r["das"]["total"] == 601.66, f"2026: DAS da nota R$ 601,66: {r and r['das']['total']}")
    conferir(pg.is_hidden("#bloco-aliquotas"), "2026: sem quadro de alíquotas")

    r = calcular_em("2027-03-01")
    conferir(pg.is_hidden("#bloco-aliquotas"), "2027 dentro do DAS: sem quadro de alíquotas do regime regular")
    # NFS-e: alíquota com 2 casas (0,9258% → 0,93%); 10.027,50 × 0,93% = 93,26; IBS 0,0102% → 0,01% = 1,00
    conferir(r and r["modo"] == "sn-dentro" and r["tot"]["cbs"] == 93.26 and r["tot"]["ibs"] == 1.0, f"2027: CBS 93,26 e IBS 1,00 dentro do DAS: {r and (r['modo'], r['tot'])}")
    conferir(r and r["itens"][0]["estado"] == "CALCULADO", f"2027: calculado pela calculadora do Simples: {r and r['itens'][0]['estado']}")
    conferir(r and abs(r["das"]["total"] - 601.66) <= 0.01, f"2027: o DAS não muda: {r and r['das']['total']}")
    conferir("DAS desta nota" in pg.inner_text("#cupom"), "cupom mostra o DAS da nota")

    pg.select_option("#em-opcao", "fora"); pg.wait_for_timeout(1500)
    conferir(pg.is_visible("#bloco-aliquotas"), "2027 por fora: quadro de alíquotas do regime regular")
    r = calcular_em("2027-03-01")
    conferir(r and r["modo"] == "sn-fora" and r["tot"]["cbs"] > 900, f"2027 por fora: CBS do regime regular: {r and r['tot']['cbs']}")
    conferir(r and r["das"]["total"] < 520, f"2027 por fora: DAS sem CBS e IBS: {r and r['das']['total']}")
    pg.select_option("#em-opcao", "dentro"); pg.wait_for_timeout(1000)

    print("Simples: comparar 2026 × 2027")
    pg.click("[data-aba=comparar]")
    pg.fill("#cmp-a", "2026-10-15"); pg.dispatch_event("#cmp-a", "change")
    pg.fill("#cmp-b", "2027-03-01"); pg.dispatch_event("#cmp-b", "change"); pg.wait_for_timeout(2000)
    pg.click("#btn-comparar"); pg.wait_for_function("!document.querySelector('#btn-comparar').disabled", timeout=60_000)
    c = pg.evaluate("estado.ultimaComparacao")
    conferir(status(pg, "#cmp-status") == "", f"status: {status(pg, '#cmp-status')!r}")
    conferir(c and abs(c["ra"]["das"]["total"] - c["rb"]["das"]["total"]) < 0.02, "DAS igual nas duas datas")
    conferir("o mesmo nas duas datas" in pg.inner_text("#cmp-resultado"), "explicação do Simples na comparação")

    print("Simples: antes e depois")
    pg.click("[data-aba=antesdepois]"); pg.wait_for_timeout(1500)
    pg.click("#btn-antesdepois"); pg.wait_for_function("!document.querySelector('#btn-antesdepois').disabled", timeout=60_000)
    ad = pg.evaluate("(estado.ultimoAntesDepois || []).map(x => ({erro: x.erro || null, simples: !!x.simples, P: x.P, preco: x.preco, pc: x.antes.pc}))")
    conferir(status(pg, "#ad-status") == "", f"status: {status(pg, '#ad-status')!r}")
    conferir(ad and all(x["simples"] and not x["erro"] for x in ad), f"antes e depois pelo Simples: {ad}")
    # PIS/Cofins de hoje = parte do DAS (6% × 15,6% do Anexo III) + o do fornecedor do lucro real embutido nas compras
    # (padrão: compras de 60% do preço, 9,25%)
    esperado = 10027.5 * 0.06 * 0.156 + 0.0925 * 0.6 * 10027.5
    conferir(ad and abs(ad[0]["pc"] - esperado) < 0.05, f"PIS/Cofins de hoje pela partilha do Anexo III: {ad and ad[0]['pc']} (esperado {esperado:.2f})")

    print("Simples: conferir NF-e de emitente do Simples (CRT 1, 2027)")
    pg.click("[data-aba=nfe]")
    pg.evaluate("""async () => { const t = await (await fetch('exemplos/nfe-exemplo-2027.xml')).text();
        await importarNfe(t.replace('<CRT>3</CRT>', '<CRT>1</CRT>').replace(/<IBSCBS>[\\s\\S]*?<\\/IBSCBS>/g, '')); }""")
    pg.wait_for_function("estado.nfe && estado.nfe.cab.emitente.crt === '1'", timeout=30_000); pg.wait_for_timeout(1500)
    conferir(pg.input_value("#em-regime") == "simples", "CRT 1 leva o painel para o Simples")
    pg.click("#btn-conferir"); pg.wait_for_function("!document.querySelector('#btn-conferir').disabled", timeout=60_000)
    sit = pg.evaluate("(estado.nfeConferencia?.linhas || []).map(l => [l.situacao, l.of.vCBS])")
    conferir(sit and all(s == "evento" and v > 0 for s, v in sit), f"valores do Simples calculados para o evento: {sit}")

    print("Ponte Jano: ações da 2.1 pelo canal do Aprendiz")
    canal = ponte_canal()
    if not canal:
        print("  (pulado: não achei o arquivo da Ponte desta calculadora)")
    else:
        r = ponte(canal, "resumir_conferencia", {})
        conferir(r.get("ok") and "Conferência pelas regras" in r["mensagem"], f"resumo da conferência aberta: {r.get('mensagem', r)[:120]!r}")
        pg.evaluate("() => { const s = document.querySelector('#em-regime'); s.value = 'real'; s.dispatchEvent(new Event('change')); }")
        pg.wait_for_timeout(800)
        r = ponte(canal, "comparar_tributacao", {"item": "22030000", "data_1": "2026-07-01", "data_2": "2027-07-01",
                                                  "origem": "SP", "destino": "BA", "cliente": "consumidor final",
                                                  "quem_vende": "indústria"})
        res = r.get("resultado", {})
        conferir(r.get("ok") and res.get("local", "").startswith("de SP para BA"), f"comparação com origem e destino: {res.get('local')!r}")
        conferir(res and res["todos_2"]["difal"] > 0 and res["todos_2"]["is"] > 0 and res["todos_1"]["pis_cofins"] > 0,
                 f"antigos e novos na resposta: {res and (res['todos_1'], res['todos_2'])}")
        r = ponte(canal, "comparar_tributacao", {"item": "22030000", "data_1": "2026-07-01", "data_2": "2027-07-01",
                                                  "quem_vende": "comércio"})
        res = r.get("resultado", {})
        conferir(r.get("ok") and res["todos_2"]["is"] == 0 and "Imposto Seletivo deste produto" in r["mensagem"],
                 f"no comércio, o IS vem no custo: {res and res['todos_2']}")
        r = ponte(canal, "ver_ano_a_ano", {"item": "22030000", "destino": "SP", "origem": "SP"})
        anos = r.get("resultado", {}).get("anos", [])
        conferir(r.get("ok") and [a["ano"] for a in anos] == list(range(2026, 2034)) and anos[-1]["icms"] == 0
                 and any(a["estimado"] for a in anos), f"ano a ano: {[(a['ano'], a['total'], a['estimado']) for a in anos]}")
        r = ponte(canal, "comparar_tributacao", {"item": "22030000", "data_1": "2026-07-01", "data_2": "2027-07-01", "origem": "XX"})
        conferir(not r.get("ok") and r.get("erro", {}).get("campo") == "origem", f"estado inválido recusado: {r.get('erro')}")

        print("Ponte Jano: consultas da 2.2 (só leem a tela)")
        r = ponte(canal, "mostrar_nfe", {})
        conferir(r.get("ok") and r["resultado"]["numero"] == "1234" and "Emitente" in r["mensagem"], f"dados da NF-e aberta: {r.get('mensagem', r)[:90]!r}")
        r = ponte(canal, "mostrar_comparacao", {})
        conferir(r.get("ok") and r["resultado"].get("comparado") and r["resultado"]["data_2"] == "2027-07-01", f"última comparação: {r.get('resultado')}")
        pg.click("[data-aba=calcular]")
        pg.select_option("#sel-exemplo", "diaadia"); pg.wait_for_function("estado.itens.length > 5")
        pg.fill("#op-data", "2027-03-01"); pg.dispatch_event("#op-data", "change"); pg.wait_for_timeout(2500)
        r = ponte(canal, "calcular_nota", {})
        conferir(r.get("ok"), f"nota do dia a dia calculada: {r.get('mensagem', r)[:60]!r}")
        foto = "JSON.stringify([estado.itens, dataOp(), operacaoDaTela(), $('#aliq-cbs').value, estado.ultimoCalculo.resultado.tot])"
        antes, tot = pg.evaluate(foto), pg.evaluate("estado.ultimoCalculo.resultado.tot")
        r = ponte(canal, "mostrar_resultado", {})
        res = r.get("resultado", {})
        conferir(r.get("ok") and res["em_dia"] and res["tributos"] == tot["tributos"] and res["is"] > 0, f"resultado do último cálculo: {res}")
        r = ponte(canal, "mostrar_resultado", {"item": 2})
        conferir(r.get("ok") and "- 02 " in r["mensagem"] and "- 01 " not in r["mensagem"], f"resultado de um item só: {r.get('mensagem', r)!r}")
        r = ponte(canal, "listar_itens", {})
        conferir(r.get("ok") and len(r["resultado"]["itens"]) == pg.evaluate("estado.itens.length") and "CST" in r["mensagem"], f"itens da nota: {r.get('mensagem', r)[:140]!r}")
        r = ponte(canal, "listar_itens", {"item": 99})
        conferir(not r.get("ok") and r.get("erro", {}).get("campo") == "item", f"item que não existe: {r.get('erro')}")
        r = ponte(canal, "mostrar_aliquotas", {})
        conferir(r.get("ok") and str(r["resultado"]["cbs"]) == str(float(pg.input_value("#aliq-cbs"))) and "Imposto Seletivo" in r["mensagem"],
                 f"alíquotas em uso: {r.get('mensagem', r)[:160]!r}")
        r = ponte(canal, "mostrar_operacao", {})
        conferir(r.get("ok") and r["resultado"]["data"] == "2027-03-01" and "Quem compra" in r["mensagem"], f"operação: {r.get('resultado')}")
        ponte(canal, "resumir_nota", {})
        conferir(pg.evaluate(foto) == antes, "as consultas não mudaram a nota, a data, o local nem as alíquotas")
        pg.evaluate("() => { estado.itens[0].valor = 999; renderizarItens(); $('#aliq-cbs').value = '9'; }")
        r = ponte(canal, "mostrar_resultado", {})
        conferir(r.get("ok") and not r["resultado"]["em_dia"] and "mudou depois" in r["mensagem"], "avisa que a nota mudou depois do cálculo")
        r = ponte(canal, "mostrar_aliquotas", {})
        conferir(r.get("ok") and r["resultado"]["mudadas"] == ["cbs"] and "mudada na tela" in r["mensagem"], f"alíquota mudada à mão: {r.get('resultado')}")
        pg.fill("#op-data", "2026-12-01"); pg.dispatch_event("#op-data", "change"); pg.wait_for_timeout(1500)
        r = ponte(canal, "mostrar_aliquotas", {})
        conferir(r.get("ok") and r["resultado"]["cbs"] == 0.9 and "base oficial" in r["mensagem"], f"alíquotas de 2026: {r.get('mensagem', r)!r}")
        pg.evaluate("() => { estado.itens = []; renderizarItens(); }")
        r = [ponte(canal, a, {}) for a in ("mostrar_resultado", "listar_itens", "resumir_nota")]
        conferir(all(x.get("ok") and "vazia" in x["mensagem"] for x in r), "nota vazia: diz o que fazer, sem erro")

    conferir(not erros_js, f"sem erros de JavaScript: {erros_js}")
    nav.close()

print(f"\n{'Teste de tela OK' if not falhas else f'{len(falhas)} falha(s)'}")
sys.exit(1 if falhas else 0)
