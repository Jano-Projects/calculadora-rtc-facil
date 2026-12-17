/* Calculadora RTC Fácil — importação e conferência de NF-e / NFC-e (XML).
 * Lê o XML no próprio navegador (nada é enviado para fora), leva os itens para a nota e
 * confere CBS, IBS e Imposto Seletivo destacados contra a calculadora oficial.
 * Usa as funções de app.js ($, api, num, brl, pct, esc, novoItem...). */
"use strict";

/* ====================================================================== leitura do XML */
// filhos diretos pelo nome local (o XML da NF-e usa namespace)
const filho = (el, nome) => (el ? [...el.children].find((c) => c.localName === nome) || null : null);
// caminho(el, "a", "b") = neto <b> dentro do filho <a>; texto() e valorXml() leem o conteúdo como texto ou número
const caminho = (el, ...nomes) => nomes.reduce((e, n) => filho(e, n), el);
const texto = (el, ...nomes) => { const e = caminho(el, ...nomes); return e ? e.textContent.trim() : ""; };
const valorXml = (el, ...nomes) => { const t = texto(el, ...nomes); return t === "" ? null : Number(t); };
// Ex.: <ICMS><ICMS00>...</ICMS00></ICMS> — o grupo de dentro muda conforme o CST, então pegamos o primeiro
const primeiroFilho = (el) => (el && el.children.length ? el.children[0] : null);

/** Local do IBS (LC 214/2025, art. 11, I: onde o bem é entregue ou fica disponível), na ordem: o município que a própria
 *  nota declara (cMunFGIBS); o endereço de entrega; o estabelecimento, se o cliente retirou no balcão; o destinatário. */
function localDoIbs(inf, cab) {
  const fg = texto(filho(inf, "ide"), "cMunFGIBS"), ent = filho(inf, "entrega");
  const uf = fg && estado.ufs.find((u) => String(u.codigo) === fg.slice(0, 2));
  if (uf) return { uf: uf.sigla, mun: fg, de: "município do fato gerador do IBS" };
  if (texto(ent, "cMun") && texto(ent, "UF") && texto(ent, "UF") !== "EX") return { uf: texto(ent, "UF"), mun: texto(ent, "cMun"), de: "endereço de entrega" };
  if (cab.indPres === "1" && texto(filho(inf, "transp"), "modFrete") === "9") return { uf: cab.emitente.uf, mun: cab.emitente.mun, de: "retirada no estabelecimento" };
  return cab.destino ? { uf: cab.destino.uf, mun: cab.destino.mun, de: "destinatário" } : { uf: cab.emitente.uf, mun: cab.emitente.mun, de: "emitente" };
}

/** Limpa um XML copiado da tela do navegador: tira o "-" que ele põe antes de cada grupo e os espaços das linhas.
 *  Um "+" antes de uma tag indica grupo recolhido: o conteúdo não foi copiado, e a nota ficaria incompleta. */
function limparXmlDaTela(t) {
  const linhas = String(t).replace(/^\uFEFF/, "").split(/\r?\n/);
  if (linhas.some((l) => /^\s*[+▶]\s*</.test(l))) throw new Error("há grupos recolhidos (com + ou ▶) no texto copiado. Expanda todos no navegador, ou salve o arquivo com Ctrl+S, e tente de novo.");
  return linhas.map((l) => l.replace(/^\s*[-▼]?\s*(?=<)/, "")).join("\n").replace(/^[\s\S]*?(?=<)/, "").trim();
}

/** Lê o texto de um XML de NF-e (modelo 55) ou NFC-e (modelo 65), com ou sem o protocolo de autorização. */
function lerNfe(xmlTexto) {
  let doc = new DOMParser().parseFromString(xmlTexto, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) doc = new DOMParser().parseFromString(limparXmlDaTela(xmlTexto), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("o arquivo não é um XML válido.");
  const inf = doc.getElementsByTagNameNS("*", "infNFe")[0];
  if (!inf) throw new Error("não encontrei uma NF-e ou NFC-e neste XML (falta o grupo infNFe).");
  const ide = filho(inf, "ide"), emit = filho(inf, "emit"), dest = filho(inf, "dest");
  const endEmit = filho(emit, "enderEmit"), endDest = filho(dest, "enderDest");
  const tot = filho(inf, "total");
  const dh = texto(ide, "dhEmi") || texto(ide, "dEmi");
  if (!dh) throw new Error("a nota não tem data de emissão.");
  const cab = {
    chave: (inf.getAttribute("Id") || "").replace(/^NFe/, ""),
    modelo: Number(texto(ide, "mod")) || 55,
    numero: texto(ide, "nNF"), serie: texto(ide, "serie"),
    natOp: texto(ide, "natOp"), tpAmb: texto(ide, "tpAmb"), finNFe: texto(ide, "finNFe"), tpNF: texto(ide, "tpNF"), dPrevEntrega: texto(ide, "dPrevEntrega"),
    idDest: texto(ide, "idDest"), indFinal: texto(ide, "indFinal"), indPres: texto(ide, "indPres"), indIEDest: texto(dest, "indIEDest"),
    dhEmi: dh.length === 10 ? `${dh}T12:00:00-03:00` : dh,
    emitente: { nome: texto(emit, "xFant") || texto(emit, "xNome"), doc: texto(emit, "CNPJ") || texto(emit, "CPF"), crt: texto(emit, "CRT"),
      uf: texto(endEmit, "UF"), mun: texto(endEmit, "cMun") },
    destino: endDest && texto(endDest, "UF") && texto(endDest, "UF") !== "EX"
      ? { nome: texto(dest, "xNome"), uf: texto(endDest, "UF"), mun: texto(endDest, "cMun") } : null,
    totais: {
      vNFTot: valorXml(tot, "vNFTot"), vProdLiqTot: valorXml(tot, "vProdLiqTot"), vICMS: valorXml(tot, "ICMSTot", "vICMS"),
      vPag: (() => { const p = [...(filho(inf, "pag")?.children || [])].filter((c) => c.localName === "detPag" && texto(c, "tPag") !== "90");
        return p.length ? arred2(p.reduce((a, c) => a + (valorXml(c, "vPag") || 0), 0)) : null; })(),
      vNF: valorXml(tot, "ICMSTot", "vNF"), vProd: valorXml(tot, "ICMSTot", "vProd"),
      vBC: valorXml(tot, "IBSCBSTot", "vBCIBSCBS"), vCBS: valorXml(tot, "IBSCBSTot", "gCBS", "vCBS"),
      vIBS: valorXml(tot, "IBSCBSTot", "gIBS", "vIBS"), vIS: valorXml(tot, "ISTot", "vIS"),
    },
  };
  // compra governamental (NT 2025.002, grupo B31): muda o cálculo da CBS e do IBS de todos os itens
  const cg = filho(ide, "gCompraGov");
  if (cg) cab.compraGov = { tpEnteGov: texto(cg, "tpEnteGov"), pRedutor: valorXml(cg, "pRedutor"), tpOperGov: texto(cg, "tpOperGov") };
  cab.local = localDoIbs(inf, cab);

  const itens = [...inf.children].filter((c) => c.localName === "det").map((det) => {
    const prod = filho(det, "prod"), imp = filho(det, "imposto");
    const icms = primeiroFilho(filho(imp, "ICMS"));
    const pis = primeiroFilho(filho(imp, "PIS")), cofins = primeiroFilho(filho(imp, "COFINS"));
    const ipiTrib = caminho(imp, "IPI", "IPITrib");
    const ufDest = filho(imp, "ICMSUFDest");
    const ib = filho(imp, "IBSCBS"), g = filho(ib, "gIBSCBS");
    const is = filho(imp, "IS");
    const v = (el, n) => valorXml(el, n);
    return {
      nItem: det.getAttribute("nItem"),
      cProd: texto(prod, "cProd"), xProd: texto(prod, "xProd"), ncm: texto(prod, "NCM"), cfop: texto(prod, "CFOP"),
      uCom: texto(prod, "uCom"), qCom: v(prod, "qCom"),
      comp: {
        vProd: v(prod, "vProd"), vFrete: v(prod, "vFrete"), vSeg: v(prod, "vSeg"), vOutro: v(prod, "vOutro"), vDesc: v(prod, "vDesc"),
        vII: valorXml(imp, "II", "vII"),
        vPIS: v(pis, "vPIS"), vCOFINS: v(cofins, "vCOFINS"),
        vICMS: v(icms, "vICMS"), vICMSUFDest: v(ufDest, "vICMSUFDest"), vFCP: v(icms, "vFCP"), vFCPUFDest: v(ufDest, "vFCPUFDest"),
        vICMSMono: v(icms, "vICMSMono"), vISSQN: valorXml(imp, "ISSQN", "vISSQN"), vIS: v(is, "vIS"),
      },
      icms: { grupo: icms?.localName || "", cst: texto(icms, "CST"), csosn: texto(icms, "CSOSN"),
        vBC: v(icms, "vBC"), pRed: v(icms, "pRedBC"), p: v(icms, "pICMS"), pST: v(icms, "pICMSST") ?? v(icms, "pST"), pFCP: v(icms, "pFCP"), orig: texto(icms, "orig"),
        vDest: { vBC: v(ufDest, "vBCUFDest"), p: v(ufDest, "pICMSUFDest"), pInter: v(ufDest, "pICMSInter"), pFCP: v(ufDest, "pFCPUFDest") } },
      pis: { cst: texto(pis, "CST"), vBC: v(pis, "vBC"), p: v(pis, "pPIS") }, cofins: { cst: texto(cofins, "CST"), vBC: v(cofins, "vBC"), p: v(cofins, "pCOFINS") },
      ipi: { vBC: v(ipiTrib, "vBC"), p: v(ipiTrib, "pIPI"), v: v(ipiTrib, "vIPI") },
      // componentes dos totais (NT 2025.002 e NT 2026.008), para as conferências de web/tributos.js
      extra: {
        vUnComLiq: v(prod, "vUnComLiq"), vProdLiq: v(prod, "vProdLiq"), indTot: texto(prod, "indTot"), vItem: v(det, "vItem"),
        vICMSDeson: v(icms, "vICMSDeson"), indDeduzDeson: texto(icms, "indDeduzDeson"), vST: v(icms, "vICMSST"), vFCPST: v(icms, "vFCPST"),
        vICMSMonoReten: v(icms, "vICMSMonoReten"), vIPIDevol: valorXml(det, "impostoDevol", "IPI", "vIPIDevol"),
        vPISST: texto(imp, "PISST", "indSomaPISST") === "1" ? valorXml(imp, "PISST", "vPIS") : null,
        vCOFINSST: texto(imp, "COFINSST", "indSomaCOFINSST") === "1" ? valorXml(imp, "COFINSST", "vCOFINS") : null,
        vMono: (valorXml(ib, "gIBSCBSMono", "vTotIBSMonoItem") || 0) + (valorXml(ib, "gIBSCBSMono", "vTotCBSMonoItem") || 0),
      },
      ibscbs: ib ? {
        cst: texto(ib, "CST"), cClassTrib: texto(ib, "cClassTrib"), vBC: v(g, "vBC"),
        pCBS: valorXml(g, "gCBS", "pCBS"), vCBS: valorXml(g, "gCBS", "vCBS"),
        pIBSUF: valorXml(g, "gIBSUF", "pIBSUF"), pIBSMun: valorXml(g, "gIBSMun", "pIBSMun"),
        vIBS: v(g, "vIBS") ?? ((valorXml(g, "gIBSUF", "vIBSUF") || 0) + (valorXml(g, "gIBSMun", "vIBSMun") || 0)),
        // grupos específicos (diferimento, redução, tributação regular, compra governamental, crédito presumido...)
        grupos: gruposDoXml(ib),
        tribRegular: filho(g, "gTribRegular")
          ? { cst: texto(filho(g, "gTribRegular"), "CSTReg"), cClassTrib: texto(filho(g, "gTribRegular"), "cClassTribReg") } : null,
      } : null,
      is: is ? { cst: texto(is, "CSTIS"), cClassTrib: texto(is, "cClassTribIS"), vBC: v(is, "vBCIS"), p: v(is, "pIS"),
        pEspec: v(is, "pISEspec"), uTrib: texto(is, "uTrib"), qTrib: v(is, "qTrib"), vIS: v(is, "vIS") } : null,
    };
  });
  if (!itens.length) throw new Error("a nota não tem itens.");
  return { v: 3, cab, itens };
}

// CRT (Código de Regime Tributário do emitente) que indicam Simples Nacional
const SIMPLES = new Set(["1", "2", "4"]); // CRT: 1 Simples Nacional, 2 excesso de sublimite, 4 MEI
const ehSimples = (cab) => SIMPLES.has(cab.emitente.crt);
// CST (regime normal) e CSOSN (Simples) do ICMS que indicam substituição tributária
const ICMS_ST = /^(10|30|60|70)$|^(201|202|203|500)$/;

/** Converte um item da NF-e em item da nota, já com os tributos de hoje para a aba "Antes e depois".
 *  semPisCofins: a nota usa regras de 2027 em diante. O PIS/Cofins zerado dela não é o de hoje: fica o padrão do regime. */
function itemDaNfe(x, cab, semPisCofins = false) {
  const c = x.comp;
  const valor = (c.vProd || 0) + (c.vFrete || 0) + (c.vSeg || 0) + (c.vOutro || 0) - (c.vDesc || 0);
  const ad = {};
  if (!ehSimples(cab)) {
    const monofasico = x.pis.cst === "04" || x.cofins.cst === "04";
    const pcZero = /^0[6-9]$/.test(x.pis.cst);
    if (!semPisCofins) {
      if (x.pis.p !== null || x.cofins.p !== null || pcZero) ad.ad_pc = String(pcZero ? 0 : arred2((x.pis.p || 0) + (x.cofins.p || 0)));
      ad.ad_mono = monofasico ? "1" : "0";
    }
    // base de CBS e IBS: o valor sem os tributos embutidos. Vale enquanto o valor do item não for mudado na tela.
    ad.liq = valorLiquido(x); ad.liqDe = arred2(valor); ad.dataNota = regrasDaNota({ cab, itens: [x] }).data;
    if (x.extra.vST) ad.ad_stv = String(x.extra.vST);
  }
  const st = ICMS_ST.test(x.icms.cst || x.icms.csosn);
  ad.ad_st = st ? "1" : "0";
  // base reduzida: a alíquota que de fato pesa no preço (a nominal esconderia o benefício)
  const pIcms = (x.icms.pRed && x.comp.vICMS && valor > 0 ? arred2(x.comp.vICMS / valor * 100) : null) ?? x.icms.p ?? (st ? x.icms.pST : null) ?? (/^(40|41|50)$/.test(x.icms.cst) ? 0 : null);
  if (pIcms !== null) ad.ad_icms = String(pIcms);
  ad.ad_fcp = String(x.icms.pFCP ?? 0); // o que a nota traz; sem FCP nela, zero (e não o padrão do estado)
  if (x.ipi.p !== null && !(semPisCofins && !x.ipi.p)) ad.ad_ipi = String(x.ipi.p);
  return novoItem({
    descricao: x.xProd.slice(0, 80), tipo: "ncm", codigo: x.ncm, cClassTrib: x.ibscbs?.cClassTrib || "",
    valor: arred2(valor), quantidade: x.qCom ?? "", unidade: (x.uCom || "UN").slice(0, 6).toUpperCase(),
    aliqIS: x.is?.p ?? "", ...ad,
  });
}

/** Abre o XML: guarda a nota para a conferência e leva os itens, a data e o local para as outras abas. */
async function importarNfe(xmlTexto) {
  const nfe = lerNfe(xmlTexto);
  const regras = regrasDaNota(nfe), noAno = notaNaData(nfe, regras.data);
  if (estado.itens.length && !confirm(`Substituir os ${estado.itens.length} itens atuais pelos ${nfe.itens.length} itens da nota fiscal?`)) return false;
  estado.nfe = nfe;
  estado.nfeConferencia = null;
  estado.nfeCmp = "";
  const deDepois = anoDe(regras.data) >= ANO_ALIQ_OBRIGATORIA;
  estado.itens = nfe.itens.map((x) => itemDaNfe(x, nfe.cab, deDepois && !(x.comp.vPIS || x.comp.vCOFINS)));
  const uf = estado.ufs.find((u) => u.sigla === nfe.cab.local.uf);
  if (uf) { $("#op-uf").value = uf.sigla; await carregarMunicipios(uf.sigla, Number(nfe.cab.local.mun)); }
  // origem, quem compra e mercadoria: mudam o ICMS, não o IBS
  const c = nfe.cab, mesma = c.emitente.uf === c.local.uf && c.emitente.mun === c.local.mun;
  await definirOrigem(mesma ? "" : c.emitente.uf, Number(c.emitente.mun));
  $("#op-cliente").value = c.indIEDest === "9" ? "final" : c.indFinal === "1" ? "uso" : "revenda";
  $("#op-mercadoria").value = nfe.itens.every((x) => ["1", "2", "3", "8"].includes(x.icms.orig)) ? "importada" : "nacional";
  $("#op-data").value = regras.data;
  aplicarEmitente(emitenteDaNfe(noAno)); // o regime de quem emitiu passa a valer em todas as abas
  // CBS e IBS na base do ICMS: vale o que a própria nota fez; sem pista nela, o padrão da UF
  padroesDaUf();
  if (deDepois) { const b = nfe.itens.map((x) => baseDoIcms(x).tipo); if (b.includes("dentro")) $("#ad-icms-base").value = "dentro"; }
  await aoMudarData();
  await renderizarNfe();
  return true;
}

/** Quem emitiu a nota, para o painel "Quem emite a nota":
 *  - CRT 1, 2 ou 4: Simples Nacional. CRT 2 (excesso de sublimite) leva a receita para acima de R$ 3,6 milhões se a
 *    do painel estiver abaixo. Nota do Simples de 2027 em diante com CBS destacada no grupo IBSCBS: o emitente optou
 *    por recolher CBS e IBS por fora (regime regular).
 *  - CRT 3: regime regular; PIS de 0,65% indica lucro presumido (cumulativo), e o resto, lucro real. */
function emitenteDaNfe(n) {
  const crt = n.cab.emitente.crt;
  if (SIMPLES.has(crt)) {
    const porFora = crt === "1" && anoDe(n.cab.dhEmi) >= ANO_ALIQ_OBRIGATORIA && n.itens.some((x) => (x.ibscbs?.pCBS || 0) > 0);
    const em = { regime: "simples", opcao: porFora ? "fora" : "dentro" };
    if (crt === "2" && faixaSN(emitente().rbt12) < 6) em.rbt12 = 4000000;
    if (crt !== "2" && faixaSN(emitente().rbt12) >= 6) em.rbt12 = 180000;
    return em;
  }
  return { regime: n.itens.some((x) => x.pis.p === 0.65) ? "presumido" : "real" };
}

/* ====================================================================== aba Conferir NF-e */
// Nomes dos códigos de regime tributário (CRT) mostrados no resumo da nota
const nomeCrt = { 1: "Simples Nacional", 2: "Simples Nacional (excesso de sublimite)", 3: "Regime normal", 4: "MEI" };
let refAliqNfe = null;

/** Mostra o resumo da nota aberta (número, emitente, local, totais) e o quadro de alíquotas para a conferência. */
async function renderizarNfe() {
  const n = estado.nfe;
  $("#nfe-vazio").hidden = !!n;
  $("#nfe-conteudo").hidden = !n;
  if (!n) return;
  const R = regrasDaNota(n), c = n.cab, d = R.data;
  const munNome = $("#op-mun").selectedOptions[0]?.textContent || c.local.mun;
  const comGrupo = n.itens.filter((x) => x.ibscbs).length;
  $("#nfe-resumo").innerHTML = `
    <dl class="nfe-cab">
      <div><dt>${c.modelo === 65 ? "NFC-e" : "NF-e"}</dt><dd>nº ${esc(c.numero)}, série ${esc(c.serie)}</dd></div>
      <div><dt>Emissão</dt><dd>${fmtData(R.emissao)}${c.dPrevEntrega ? ` <small>entrega prevista ${fmtData(c.dPrevEntrega)}</small>` : ""}</dd></div>
      <div><dt>Emitente</dt><dd>${esc(c.emitente.nome)} · ${esc(nomeCrt[c.emitente.crt] || "regime " + c.emitente.crt)}</dd></div>
      <div><dt>Local da operação</dt><dd>${esc(munNome)} / ${esc(c.local.uf)} <small>IBS: ${esc(c.local.de || "destino")}</small></dd></div>
      <div><dt>Trajeto</dt><dd>${c.destino ? `${esc(c.emitente.uf)} → ${esc(c.destino.uf)}` : esc(c.emitente.uf)} <small>${c.idDest === "2" ? "interestadual" : c.idDest === "3" ? "exterior" : "interna"}, ${{ final: "consumidor final", uso: "uso ou consumo", revenda: "revenda ou indústria" }[$("#op-cliente").value]}</small></dd></div>
      <div><dt>Itens</dt><dd>${n.itens.length}, ${comGrupo === n.itens.length ? "todos com" : comGrupo ? `${comGrupo} com` : "nenhum com"} CBS e IBS destacados</dd></div>
      <div><dt>Valor da nota</dt><dd>${brl(c.totais.vNF)}${c.totais.vNFTot !== null ? ` <small>com tributos novos: ${brl(c.totais.vNFTot)}</small>` : ""}</dd></div>
      <div><dt>Operação</dt><dd>${esc(c.natOp || "—")}${c.finNFe && c.finNFe !== "1" ? ` · ${NOME_FINALIDADE[c.finNFe] || "finalidade " + esc(c.finNFe)}` : ""}${c.tpNF === "0" ? " · entrada" : ""}</dd></div>
      <div><dt>Ambiente</dt><dd>${c.tpAmb === "2" ? "Homologação (sem valor fiscal)" : c.tpAmb === "1" ? "Produção" : "não informado"}</dd></div>
    </dl>
    ${c.chave ? `<p class="nota">Chave de acesso: <code>${esc(c.chave)}</code></p>` : ""}
    ${ehSimples(c) ? `<p class="aviso-nfe">${avisoSimplesNfe(c, d)}</p>` : ""}
    ${!comGrupo && !ehSimples(c) ? `<p class="aviso-nfe">Esta nota não traz o grupo de CBS e IBS (IBSCBS). A conferência mostra o que a calculadora oficial calcularia para ela.</p>` : ""}`;

  renderizarRegras(n, R);

  // alíquotas: a partir de 2027 são obrigatórias; preenchidas com a referência para a data das regras
  const box = $("#nfe-aliq");
  if (anoDe(d) < ANO_ALIQ_OBRIGATORIA) {
    box.innerHTML = `<p class="cmp-sem-aliq">Regras de ${anoDe(d)}: as alíquotas vêm da base oficial. Não há nada a informar.</p>`;
    refAliqNfe = null;
  } else if (ehSimples(c) && (c.emitente.crt === "4" || !precisaAliquotas(d))) {
    box.innerHTML = `<p class="cmp-sem-aliq">${c.emitente.crt === "4" ? "MEI: não há CBS e IBS por nota." : "Simples Nacional, CBS e IBS dentro do DAS: valem as alíquotas efetivas do Simples, calculadas pela receita dos últimos 12 meses do painel Quem emite a nota (aba Calcular nota). Não há nada a informar aqui."}</p>`;
    refAliqNfe = null;
  } else {
    const chave = `${d}|${$("#op-uf").value}|${$("#op-mun").value}`;
    if (refAliqNfe !== chave) {
      const ref = await aliquotasReferencia(d, $("#op-uf").value, $("#op-mun").value);
      const daNota = (k) => { const vs = n.itens.map((x) => x.ibscbs?.[k]).filter((v) => v !== null && v !== undefined); return vs.length ? vs[0] : null; };
      refAliqNfe = chave;
      box.innerHTML = `<div class="campos">
          <label class="caixa"><span>CBS %</span><input type="number" step="0.0001" min="0" data-aliq="cbs" value="${ref.cbs ?? ""}"></label>
          <label class="caixa"><span>IBS estadual %</span><input type="number" step="0.0001" min="0" data-aliq="ibsEstadual" value="${ref.ibsEstadual ?? ""}"></label>
          <label class="caixa"><span>IBS municipal %</span><input type="number" step="0.0001" min="0" data-aliq="ibsMunicipal" value="${ref.ibsMunicipal ?? ""}"></label>
        </div>
        <p class="nota">Alíquotas de referência para ${fmtData(d)}, e não as da nota: assim a conferência mostra se a nota usou a alíquota certa.
        ${daNota("pCBS") !== null ? `A nota usa CBS de ${pct(daNota("pCBS"), 2)}, IBS estadual de ${pct(daNota("pIBSUF") ?? 0, 2)} e municipal de ${pct(daNota("pIBSMun") ?? 0, 2)} (antes de reduções).` : ""}
        ${notaAliquotas(ref, d)}</p>`;
    }
  }
  if (estado.nfeConferencia) renderizarConferencia(estado.nfeConferencia);
  else $("#nfe-resultado").innerHTML = "";
}

/** Quadro "Regras usadas": diz com que data a nota é conferida e por quê, e deixa trocar. */
function renderizarRegras(n, R) {
  const modo = estado.nfeRegra?.modo || "auto", p = R.parametros;
  $$("input[name=nfe-modo]").forEach((r) => { r.checked = r.value === modo; });
  $("#nfe-data-regra").value = modo === "data" && estado.nfeRegra.data ? estado.nfeRegra.data : R.data;
  $("#nfe-data-regra").disabled = modo !== "data";
  const pistas = p.indicios.length ? ` (${p.indicios.join("; ")})` : "";
  let txt;
  if (R.outroAno && R.simulada && modo === "auto") txt = `<strong>Emitida em ${fmtData(R.emissao)}, mas montada com as regras de ${p.ano}</strong>${esc(pistas)}. Como é nota de homologação, a conferência usa as regras de ${fmtData(R.data)}, o primeiro dia útil de ${p.ano}.`;
  else if (R.outroAno && anoDe(R.data) !== p.ano) txt = `<strong>Atenção: a nota traz alíquotas de ${p.ano}</strong>${esc(pistas)}, e a conferência usa as regras de ${fmtData(R.data)}.${n.cab.tpAmb === "1" ? " É nota de produção: se a data de emissão está certa, as alíquotas estão erradas." : ""} <button type="button" class="link-btn" data-usar-data="${primeiroDiaUtil(p.ano)}">Conferir pelas regras de ${p.ano}</button>`;
  else if (R.simulada) txt = `Simulação: emitida em ${fmtData(R.emissao)}, conferida pelas regras de <strong>${fmtData(R.data)}</strong>.`;
  else txt = `Regras de <strong>${fmtData(R.data)}</strong>, a data de emissão.`;
  $("#nfe-regra-texto").innerHTML = txt;
  $("#nfe-regra-texto").className = "regra-texto" + (R.outroAno || R.simulada ? " destaque" : "");
}

/** Troca a data das regras: atualiza a tela e as outras abas e, se a nota já estava conferida, confere de novo. */
async function mudarRegra(modo, data) {
  estado.nfeRegra = { modo, data: modo === "data" ? data || (estado.nfe ? regrasDaNota(estado.nfe).data : hoje()) : "" };
  const n = estado.nfe, tinha = !!estado.nfeConferencia;
  if (!n) { salvar(); return; }
  estado.nfeConferencia = null; estado.nfeCmp = "";
  $("#op-data").value = regrasDaNota(n).data;
  await aoMudarData();
  await renderizarNfe();
  if (tinha) await conferirNfe();
}

/** Bases de cada item calculadas pela calculadora oficial (endpoint de base unificada), com os componentes da
 *  própria nota: valor do produto, frete, seguro, outras despesas, desconto, ICMS, PIS/Cofins (só 2026), IS... */
async function basesOficiais(n) {
  const ano = anoDe(n.cab.dhEmi);
  return Promise.all(n.itens.map(async (x) => {
    const comp = Object.fromEntries(Object.entries(x.comp).filter(([, v]) => v !== null && v !== 0));
    const r = await api("/base-calculo/base-calculo-unificada", { method: "POST",
      body: JSON.stringify({ anoFatoGerador: ano, tipoDocumento: n.cab.modelo, natureza: x.comp.vISSQN ? "SERVICO" : "BEM", ...comp }) });
    return { rg: num(r.corpo.baseRG) ?? 0, is: num(r.corpo.baseIS) ?? 0, avisos: r.corpo.avisos || [] };
  }));
}

/* ---------------------------------------------------------------- grupos específicos do IBS e da CBS */
/* A nota (XML) e a calculadora oficial (JSON do ROC) usam os mesmos nomes de grupo e de campo, então os dois lados
 * viram listas "caminho → valor" e são comparados campo a campo. Só entram os grupos específicos: os campos
 * principais (base, alíquota e valor de CBS, IBS estadual e municipal) já são conferidos à parte. */

// Grupos que só agrupam os campos principais (não são grupos específicos)
const GRUPOS_PRINCIPAIS = new Set(["gIBSCBS", "gIBSUF", "gIBSMun", "gCBS"]);
// Nome, para a tela, de cada grupo do leiaute (NT 2025.002)
const NOME_GRUPO = {
  gIBSUF: "IBS estadual", gIBSMun: "IBS municipal", gCBS: "CBS", gDif: "diferimento", gDevTrib: "devolução de tributo",
  gRed: "redução de alíquota", gTribRegular: "tributação regular", gTribCompraGov: "compra governamental",
  gCredPresOper: "crédito presumido", gIBSCredPres: "crédito presumido do IBS", gCBSCredPres: "crédito presumido da CBS",
  gMono: "monofasia", gMonoPadrao: "monofasia padrão", gMonoReten: "monofasia com retenção", gMonoRet: "monofasia retida antes",
  gMonoDif: "diferimento da monofasia", gEstornoCred: "estorno de crédito", gAjusteCompet: "ajuste de competência",
  gCredPresIBSZFM: "crédito presumido do IBS (ZFM)", gTransfCred: "transferência de crédito",
};
// Campo que diz se o grupo vale: sem redução (pRedAliq 0) ou sem diferimento (pDif 0), o grupo não conta
const INDICADOR_DO_GRUPO = { gRed: "pRedAliq", gDif: "pDif" };
const nomeCaminho = (c) => c.split("/").filter((p) => p !== "gIBSCBS").map((p) => NOME_GRUPO[p] || p).join(" › ");
const ehEspecifico = (caminho) => caminho.split("/").slice(0, -1).some((p) => p.startsWith("g") && !GRUPOS_PRINCIPAIS.has(p));

/** Campos dos grupos específicos de um elemento IBSCBS do XML: { "gIBSCBS/gIBSUF/gDif/pDif": "1.00", ... }. */
function gruposDoXml(ib) {
  const r = {};
  const andar = (el, caminho) => {
    const filhos = [...el.children];
    if (!filhos.length) { if (ehEspecifico(caminho)) r[caminho] = el.textContent.trim(); return; }
    for (const f of filhos) andar(f, caminho ? `${caminho}/${f.localName}` : f.localName);
  };
  if (ib) andar(ib, "");
  return r;
}

/** Os mesmos campos no JSON da calculadora oficial (tribCalc.IBSCBS), sem as memórias de cálculo. */
function gruposDoJson(o) {
  const r = {};
  const andar = (v, caminho) => {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) { v.forEach((x) => andar(x, caminho)); return; }
    if (typeof v === "object") { for (const [k, x] of Object.entries(v)) if (k !== "memoriaCalculo") andar(x, caminho ? `${caminho}/${k}` : k); return; }
    if (ehEspecifico(caminho)) r[caminho] = String(v);
  };
  andar(o, "");
  return r;
}

/** Compara os grupos específicos: o que diverge, e os grupos que só a nota traz (a calculadora não calculou). */
function compararGrupos(nota, oficial) {
  const div = [], soNota = new Set();
  const grupoDe = (c) => c.split("/").slice(0, -1).join("/");
  // grupo zerado não conta como presente: a calculadora devolve gRed com pRedAliq 0 (e a alíquota efetiva cheia)
  // quando não há redução, e gDif com pDif 0 quando não há diferimento; nos outros, todos os valores zerados
  const zerado = (m, g) => {
    const campos = Object.entries(m).filter(([c]) => grupoDe(c) === g);
    const ind = INDICADOR_DO_GRUPO[g.split("/").pop()];
    if (ind) return campos.every(([c, v]) => c.split("/").pop() !== ind || Number(v) === 0);
    return campos.every(([c, v]) => !/^[pv]/.test(c.split("/").pop()) || Number(v) === 0);
  };
  const gruposOficiais = new Set(Object.keys(oficial).map(grupoDe));
  const gruposDaNota = new Set(Object.keys(nota).map(grupoDe));
  for (const [c, vn] of Object.entries(nota)) {
    if (!gruposOficiais.has(grupoDe(c))) { if (!zerado(nota, grupoDe(c))) soNota.add(nomeCaminho(grupoDe(c))); continue; }
    if (!(c in oficial)) continue; // campo que a calculadora não devolve neste grupo
    const vo = oficial[c], a = Number(vn), b = Number(vo);
    const igual = vn !== "" && vo !== "" && !Number.isNaN(a) && !Number.isNaN(b) && /^[pv]/.test(c.split("/").pop())
      ? Math.abs(a - b) <= TOLERANCIA : vn === vo;
    if (!igual) div.push(`${nomeCaminho(c)}: nota ${vn}, oficial ${vo}`);
  }
  for (const g of gruposOficiais) {
    if (!gruposDaNota.has(g) && !zerado(oficial, g)) {
      const campos = Object.entries(oficial).filter(([c]) => grupoDe(c) === g).map(([c, v]) => `${c.split("/").pop()} ${v}`).join(", ");
      div.push(`${nomeCaminho(g)}: a calculadora oficial calcula (${campos}) e a nota não traz`);
    }
  }
  return { div, soNota: [...soNota] };
}

/** Monta a operação para a calculadora oficial a partir da nota e das bases oficiais. O local da operação vem da
 *  tela (a nota aberta) ou, no lote, da própria nota. */
function operacaoDaNfe(n, aliq, bases, local = localDaTela(n)) {
  const c = n.cab, ano = anoDe(c.dhEmi);
  const itens = n.itens.map((x, k) => {
    const item = { numero: k + 1, ncm: x.ncm, cst: x.ibscbs?.cst || "000", cClassTrib: x.ibscbs?.cClassTrib || "000001" };
    if (x.ibscbs?.tribRegular?.cst) item.tributacaoRegular = { cst: x.ibscbs.tribRegular.cst, cClassTrib: x.ibscbs.tribRegular.cClassTrib };
    if (x.qCom) { item.quantidade = x.qCom; item.unidade = (x.uCom || "UN").slice(0, 6).toUpperCase(); }
    item.baseCalculo = bases[k].rg;
    if (aliq) item.aliquotasNominais = { cbs: aliq.cbs, ibsEstadual: aliq.ibsEstadual, ibsMunicipal: aliq.ibsMunicipal };
    if (x.is && ano >= ANO_ALIQ_OBRIGATORIA) {
      // base de CBS/IBS = base do IS + IS informado na nota; a calculadora troca o informado pelo que ela calcula
      item.impostoSeletivo = { cst: x.is.cst || "000", cClassTrib: x.is.cClassTrib || "000001", baseCalculo: bases[k].is, impostoInformado: x.is.vIS ?? 0 };
      item.baseCalculo = arred2(bases[k].is + (x.is.vIS ?? 0));
      if (x.is.qTrib) { item.impostoSeletivo.quantidade = x.is.qTrib; item.impostoSeletivo.unidade = (x.is.uTrib || "UN").slice(0, 6).toUpperCase(); }
      item.aliquotasNominais.impostoSeletivo = { ...(x.is.p !== null ? { adValorem: x.is.p } : {}), ...(x.is.pEspec ? { adRem: x.is.pEspec } : {}) };
      // MP 1.399/2026, art. 19: antes de 02/02/2027 o IS não é devido; a conferência usa alíquota zero
      if (c.dhEmi.slice(0, 10) < INICIO_IS) item.aliquotasNominais.impostoSeletivo = { adValorem: 0 };
    }
    return item;
  });
  const op = { id: "conferencia-" + (c.chave || Date.now()), versao: "1.0.0", dhFatoGerador: c.dhEmi, tpDoc: c.modelo,
    municipio: Number(local.mun), uf: local.uf, itens };
  if (c.compraGov?.tpEnteGov) op.gCompraGov = { tpEnteGov: Number(c.compraGov.tpEnteGov), tpOperGov: Number(c.compraGov.tpOperGov || 1) };
  return op;
}
const localDaTela = (n) => ({ uf: $("#op-uf").value || n.cab.local.uf, mun: $("#op-mun").value || n.cab.local.mun });

/** Diferença que ainda conta como arredondamento: até 1 centavo. O limite fica entre 0,01 e 0,02 porque contas
 *  com números de ponto flutuante dão, por exemplo, 0,13 − 0,12 = 0,010000000000000009; com 0,009 (valor antigo)
 *  uma diferença de exatamente 1 centavo era marcada como divergência. Desde a versão oficial 1.7.2 a calculadora
 *  arredonda cada valor uma única vez, o que pode dar 1 centavo de diferença para sistemas emissores que somam
 *  antes de arredondar. */
const TOLERANCIA = 0.015;

/** A nota é conferida pela calculadora do Simples? (emitente do Simples, salvo quem recolhe CBS e IBS por fora em 2027+) */
const peloSimples = (n, em) => ehSimples(n.cab) && (anoDe(n.cab.dhEmi) < ANO_ALIQ_OBRIGATORIA || n.cab.emitente.crt === "4" || em.opcao !== "fora");

/** Conferência: (1) pede à calculadora oficial a base de cada item com os componentes da nota; (2) calcula a nota
 *  com essas bases; (3) compara base, CBS, IBS, IS e classificação, item a item, com o que a nota destacou. */
async function conferirNfe() {
  const st = $("#nfe-status");
  st.className = "calc-status erro";
  if (!estado.nfe) { st.textContent = "Abra o XML de uma nota primeiro."; return; }
  const n = notaNaData(estado.nfe, regrasDaNota(estado.nfe).data);
  if (peloSimples(n, emitente())) {
    return conferirNfeSimples(n);
  }
  let aliq = null;
  if (anoDe(n.cab.dhEmi) >= ANO_ALIQ_OBRIGATORIA) {
    aliq = aliquotasDoLado("nfe");
    if (aliq.cbs === null || aliq.ibsEstadual === null || aliq.ibsMunicipal === null) { st.textContent = "Preencha as alíquotas de CBS e IBS."; return; }
  }
  st.className = "calc-status"; st.textContent = "Conferindo com a calculadora oficial...";
  trabalhando(st, true);
  $("#btn-conferir").disabled = true;
  try {
    estado.nfeConferencia = await conferenciaRegular(n, aliq);
    await completarConferencia(estado.nfeConferencia);
    estado.ultimoCalculo = { enviado: estado.nfeConferencia.enviado, recebido: estado.nfeConferencia.recebido };
    renderizarConferencia(estado.nfeConferencia);
    st.textContent = "";
    salvar();
  } catch (e) {
    st.className = "calc-status erro"; st.textContent = e.message;
  } finally {
    trabalhando(st, false);
    $("#btn-conferir").disabled = false;
  }
}

/** Confere uma nota do regime regular sem mexer na tela: (1) pede à calculadora oficial a base de cada item com os
 *  componentes da nota; (2) calcula a nota com essas bases; (3) compara base, CBS, IBS, IS e classificação. */
async function conferenciaRegular(n, aliq, local = localDaTela(n)) {
  const bases = await basesOficiais(n);
  const operacao = operacaoDaNfe(n, aliq, bases, local);
  const r = await api("/observabilidade/regime-geral", { method: "POST", body: JSON.stringify(operacao) });
  const porItem = new Map((r.corpo.objetos || []).map((o) => [o.nObj, o]));
  const linhas = n.itens.map((x, k) => {
    const o = porItem.get(k + 1) || {};
    const g = o.tribCalc?.IBSCBS?.gIBSCBS || {};
    const of = {
      vBC: num(g.vBC), vCBS: num(g.gCBS?.vCBS), vIBS: num(g.vIBS ?? (n2(g.gIBSUF?.vIBSUF) + n2(g.gIBSMun?.vIBSMun))),
      pCBS: g.gCBS ? (g.gCBS.gRed ? num(g.gCBS.gRed.pAliqEfet) : num(g.gCBS.pCBS)) : null,
      vIS: o.tribCalc?.IS ? num(o.tribCalc.IS.vIS) : null,
    };
    const nota = x.ibscbs ? { vBC: x.ibscbs.vBC, vCBS: x.ibscbs.vCBS, vIBS: x.ibscbs.vIBS, pCBS: x.ibscbs.pCBS } : null;
    const erros = o.erros || [];
    const div = [];
    if (!erros.length && nota) {
      const cmp = (rot, a, b) => { if (a !== null && b !== null && Math.abs(a - b) > TOLERANCIA) div.push(`${rot}: nota ${brl(a)}, oficial ${brl(b)}`); };
      cmp("Base", nota.vBC, of.vBC);
      cmp("CBS", nota.vCBS, of.vCBS);
      cmp("IBS", nota.vIBS, of.vIBS);
      if (x.is && of.vIS !== null) cmp("Imposto Seletivo", x.is.vIS, of.vIS);
      if (x.ibscbs.cClassTrib && o.tribCalc?.IBSCBS?.cClassTrib && x.ibscbs.cClassTrib !== o.tribCalc.IBSCBS.cClassTrib) div.push(`Classificação: nota ${x.ibscbs.cClassTrib}, oficial ${o.tribCalc.IBSCBS.cClassTrib}`);
    }
    const grupos = !erros.length && nota ? compararGrupos(x.ibscbs.grupos || {}, gruposDoJson(o.tribCalc?.IBSCBS)) : { div: [], soNota: [] };
    div.push(...grupos.div);
    const situacao = erros.length ? "erro" : !nota ? "sem-destaque" : div.length ? "diverge" : "confere";
    return { k: k + 1, x, nota, of, erros, div, situacao, avisos: bases[k].avisos, naoConferidos: grupos.soNota };
  });
  return { linhas, enviado: operacao, recebido: r.corpo, aliq, em: new Date().toISOString() };
}

// Situação de cada item na conferência → texto do selo
const NOME_SITUACAO = { confere: "Confere", diverge: "Diverge", erro: "Erro", "sem-destaque": "Sem destaque",
  "nao-se-aplica": "Não se aplica", evento: "Valor do Simples" };

/** Datas em que vale conferir a nota: a das regras em uso, a de emissão e a do ano dos parâmetros dela. */
function datasDosCenarios(n) {
  const R = regrasDaNota(n);
  const l = [R.data];
  if (R.simulada) l.push(R.emissao);
  if (R.outroAno && !l.some((d) => anoDe(d) === R.parametros.ano)) l.push(primeiroDiaUtil(R.parametros.ano));
  return l;
}

/** Junta à conferência o que a tela mostra além dela: os outros cenários de data, os pontos da nota e a comparação
 *  entre os tributos antigos e os novos. Uma falha aqui não derruba a conferência principal. */
async function completarConferencia(c) {
  const n = estado.nfe, R = regrasDaNota(n);
  c.data = R.data;
  c.pontos = verificarNota(n, R.data);
  c.cenarios = [{ data: R.data, linhas: c.linhas, atual: true }];
  for (const d of datasDosCenarios(n).slice(1)) {
    try { c.cenarios.push({ data: d, linhas: (await conferirNotaDoLote(notaNaData(n, d), localDaTela(n))).linhas }); }
    catch (e) { c.cenarios.push({ data: d, erro: e.message }); }
  }
  c.comparacao = await compararNota().catch((e) => ({ erro: e.message }));
}

/** Compara os tributos da nota aberta nas regras de 2026 e nas de outra data, sobre o mesmo valor líquido. */
async function compararNota() {
  const n = estado.nfe, R = regrasDaNota(n);
  if (n.itens.length !== estado.itens.length || n.itens.some((x, k) => x.ncm !== estado.itens[k].codigo))
    throw new Error("os itens foram mudados na aba Calcular nota. Abra o XML de novo para comparar.");
  const antes = anoDe(R.data) < ANO_ALIQ_OBRIGATORIA ? R.data : "2026-12-31";
  const depois = estado.nfeCmp || (anoDe(R.data) >= ANO_ALIQ_OBRIGATORIA ? R.data : primeiroDiaUtil(2027));
  const rodar = async (d) => {
    let aliquotas = null;
    if (precisaAliquotas(d)) {
      const digitadas = d === R.data ? aliquotasDoLado("nfe") : null;
      aliquotas = digitadas && digitadas.cbs !== null ? digitadas : await aliquotasReferencia(d, $("#op-uf").value, $("#op-mun").value);
      if ([aliquotas.cbs, aliquotas.ibsEstadual, aliquotas.ibsMunicipal].includes(null)) throw new Error(`ainda não há alíquota de IBS publicada para ${anoDe(d)}. Use a aba Antes e depois e informe uma.`);
    }
    const { erros, resultado } = await calcularNota(d, { aliquotas });
    if (erros.length) throw new Error(erros[0]);
    if (resultado.comErro) throw new Error("a calculadora oficial recusou um item: veja a tabela por item.");
    return resultado.das ? tributosDoSimples(d, resultado) : somarTributos(d, resultado);
  };
  const a = await rodar(antes), b = await rodar(depois);
  return { a, b };
}

/** Quadro da comparação, com a data da direita e as alíquotas antigas que a nota não traz ajustáveis na hora. */
function blocoComparacao(k) {
  if (!k) return "";
  const pc = [...new Set(estado.itens.map((i) => i.ad_pc ?? ""))], ipi = [...new Set(estado.itens.map((i) => i.ad_ipi ?? ""))];
  const controles = emiteSimples() ? "" : `<div class="campos ajuste-cmp">
      <label class="caixa"><span>Comparar com as regras de</span><input type="date" id="nfe-cmp-data" min="2027-01-01" value="${k.b?.data || estado.nfeCmp || ""}"></label>
      <label class="caixa"><span>PIS/Cofins de 2026 %</span><input type="number" step="0.01" min="0" id="nfe-cmp-pc" value="${pc.length === 1 ? esc(pc[0]) : ""}" placeholder="${pc.length > 1 ? "varia por item" : "padrão do regime"}"></label>
      <label class="caixa"><span>IPI de 2026 %</span><input type="number" step="0.01" min="0" id="nfe-cmp-ipi" value="${ipi.length === 1 ? esc(ipi[0]) : ""}" placeholder="${ipi.length > 1 ? "varia por item" : "padrão do produto"}"></label>
    </div>`;
  return k.erro ? `<section class="quadro-trib"><h3>Tributos antigos e novos, lado a lado</h3>${controles}<p class="aviso-nfe">Não consegui comparar: ${esc(k.erro)}</p></section>`
    : quadroTributos(k.a, k.b).replace('<p class="frase-trib">', controles + '<p class="frase-trib">');
}

/** Frase de conclusão: CBS/IBS conferem? com que regras? há outros pontos? */
function vereditoDaNota(c) {
  const sit = situacaoDaNota(c.linhas), R = regrasDaNota(estado.nfe), corrigir = (c.pontos || []).filter((p) => p.nivel === "corrigir").length, conf = (c.pontos || []).filter((p) => p.nivel === "confirmar").length;
  const base = { confere: "CBS e IBS conferem", diverge: "CBS e IBS não conferem", erro: "A calculadora oficial recusou itens", "sem-destaque": "A nota não destaca CBS e IBS", evento: "Valores do Simples calculados", "nao-se-aplica": "Sem CBS e IBS a conferir" }[sit];
  const resto = corrigir ? `${corrigir} ${corrigir === 1 ? "outro ponto a corrigir" : "outros pontos a corrigir"}${conf ? ` e ${conf} a confirmar` : ""}` : conf ? `${conf} ${conf === 1 ? "ponto a confirmar" : "pontos a confirmar"}` : "";
  const cls = sit === "erro" ? "erro" : sit === "diverge" || corrigir ? "diverge" : sit === "confere" ? "confere" : "";
  return `<div class="veredito ${cls}"><strong>${base} pelas regras de ${fmtData(R.data)}.</strong>${resto ? ` Há ${resto}.` : ""}
    ${R.simulada ? `<span>Simulação: a nota foi emitida em ${fmtData(R.emissao)}.</span>` : ""}</div>`;
}

/** Cartões com o resultado da nota em cada data possível (regras em uso, emissão, ano dos parâmetros). */
function cartoesDeCenario(c) {
  if (!c.cenarios || c.cenarios.length < 2) return "";
  const R = regrasDaNota(estado.nfe), soma = (l, f) => arred2(l.reduce((a, x) => a + (f(x) || 0), 0));
  return `<div class="cmp-cards cenarios">${c.cenarios.map((x) => {
    const s = x.erro ? "erro" : situacaoDaNota(x.linhas);
    return `<div class="cmp-card${x.atual ? " em-uso" : ""}"><h3>Regras de ${fmtData(x.data)}${x.data === R.emissao ? " (emissão)" : ""}${x.atual ? ` <span class="escopo comum">em uso</span>` : ""}</h3>
      <span class="selo-nfe ${s}">${x.erro ? "Não calculado" : NOME_SITUACAO[s]}</span>
      <div class="det">${x.erro ? esc(x.erro) : `CBS: nota ${brl(soma(x.linhas, (l) => l.nota?.vCBS))}, oficial ${brl(soma(x.linhas, (l) => l.of.vCBS))}<br>IBS: nota ${brl(soma(x.linhas, (l) => l.nota?.vIBS))}, oficial ${brl(soma(x.linhas, (l) => l.of.vIBS))}`}</div>
      ${x.atual ? "" : `<button type="button" class="btn btn-sec btn-mini" data-usar-data="${x.data}">Usar estas regras</button>`}</div>`;
  }).join("")}</div>`;
}

/** Tabela da conferência: situação de cada item, valores da nota × oficiais e totais. */
function renderizarConferencia(conferencia) {
  const { linhas, simples } = conferencia;
  const n = estado.nfe, dataRegras = regrasDaNota(n).data;
  const conta = (s) => linhas.filter((l) => l.situacao === s).length;
  const soma = (f) => arred2(linhas.reduce((a, l) => a + (f(l) || 0), 0));
  const cel = (a, b, temNota = true) => {
    const d = temNota && a !== null && a !== undefined && b !== null && Math.abs(a - b) > TOLERANCIA;
    return `<td class="n">${temNota && a !== null && a !== undefined ? brl(a) : "—"}</td><td class="n${d ? " diverge" : ""}">${b !== null && b !== undefined ? brl(b) : "—"}</td>`;
  };
  const antigo = (v) => `<td class="n">${v ? brl(v) : "—"}</td>`;

  $("#nfe-resultado").innerHTML = `
    ${vereditoDaNota(conferencia)}
    ${cartoesDeCenario(conferencia)}
    <div class="nfe-placar">
      <div class="placar confere"><strong>${conta("confere")}</strong> conferem</div>
      <div class="placar diverge"><strong>${conta("diverge")}</strong> divergem</div>
      <div class="placar erro"><strong>${conta("erro")}</strong> com erro na calculadora</div>
      ${conta("sem-destaque") ? `<div class="placar"><strong>${conta("sem-destaque")}</strong> sem destaque na nota</div>` : ""}
      ${conta("evento") ? `<div class="placar"><strong>${conta("evento")}</strong> calculados pelo Simples</div>` : ""}
      ${conta("nao-se-aplica") ? `<div class="placar"><strong>${conta("nao-se-aplica")}</strong> sem CBS e IBS a conferir</div>` : ""}
    </div>
    ${simples ? `<p class="aviso-nfe">${simples}</p>` : ""}
    ${quadroDaNota(n, dataRegras, linhas)}
    ${listaDePontos(conferencia.pontos || verificarNota(n, dataRegras))}
    ${blocoComparacao(conferencia.comparacao)}

    <h3 class="sub-ad">Por item</h3>
    <div class="tabela-rolagem"><table class="tab-nfe">
      <thead>
        <tr><th colspan="3"></th><th colspan="2" class="grupo">Base</th><th colspan="2" class="grupo">CBS</th><th colspan="2" class="grupo">IBS</th><th colspan="2" class="grupo">Imposto Seletivo</th><th colspan="3" class="grupo">Antigos, na nota</th><th></th></tr>
        <tr><th>#</th><th>Item</th><th>NCM · classificação</th><th class="n">Nota</th><th class="n">Oficial</th><th class="n">Nota</th><th class="n">Oficial</th>
          <th class="n">Nota</th><th class="n">Oficial</th><th class="n">Nota</th><th class="n">Oficial</th><th class="n">ICMS</th><th class="n">PIS/Cofins</th><th class="n">IPI</th><th>Situação</th></tr></thead>
      <tbody>${linhas.map((l) => `
        <tr class="sit-${l.situacao}"><td>${l.k}</td><td>${esc(l.x.xProd)}</td><td><code>${esc(l.x.ncm)}</code> · <code>${esc(l.x.ibscbs?.cClassTrib || "000001")}</code></td>
          ${cel(l.nota?.vBC, l.of.vBC, !!l.nota)}${cel(l.nota?.vCBS, l.of.vCBS, !!l.nota)}${cel(l.nota?.vIBS, l.of.vIBS, !!l.nota)}${cel(l.x.is?.vIS ?? null, l.of.vIS, !!l.x.is)}${antigo(l.x.comp.vICMS)}${antigo((l.x.comp.vPIS || 0) + (l.x.comp.vCOFINS || 0))}${antigo(l.x.ipi.v)}
          <td><span class="selo-nfe ${l.situacao}">${NOME_SITUACAO[l.situacao]}</span></td></tr>
        ${l.erros.length || l.div.length ? `<tr class="sit-detalhe"><td></td><td colspan="14">${l.erros.map((e) => `<strong>${esc(e.code || "")}</strong> ${esc(e.detail || e.title || "")}`).join("<br>")}${l.div.map(esc).join(" · ")}</td></tr>` : ""}
        ${l.naoConferidos?.length ? `<tr class="sit-detalhe nao-conferido"><td></td><td colspan="14">Na nota, sem cálculo da calculadora oficial para comparar: ${l.naoConferidos.map(esc).join(" · ")}</td></tr>` : ""}`).join("")}
      </tbody></table></div>
    ${(() => { const av = [...new Set(linhas.flatMap((l) => l.avisos))]; return av.length
      ? `<details class="nfe-avisos"><summary>Avisos da calculadora oficial sobre a base (${av.length})</summary><ul>${av.map((a) => `<li>${esc(a)}</li>`).join("")}</ul></details>` : ""; })()}
    <p class="nota">Além da base e dos valores, a conferência compara os grupos específicos do item (diferimento, devolução de tributo, redução de alíquota, tributação regular, compra governamental, crédito presumido, monofasia, estorno de crédito, ajuste de competência) quando a calculadora oficial também os calcula. Os que só a nota traz aparecem como "sem cálculo para comparar", sem contar como divergência.</p>
    <p class="nota">A calculadora oficial monta a base de cada item com os valores da própria nota (produto, frete, seguro, outras despesas, desconto, ICMS, PIS/Cofins quando vigentes...) e calcula CBS, IBS e Imposto Seletivo pelas regras de ${fmtData(dataRegras)}. Diferenças de até 1 centavo são tratadas como arredondamento.</p>`;
}

/* ---------------------------------------------------------------- notas de emitente do Simples Nacional */

/** Texto do resumo da nota quando o emitente é do Simples (CRT 1, 2 ou 4). */
function avisoSimplesNfe(c, d, em = emitente()) {
  const crt = c.emitente.crt, ano = anoDe(d);
  if (crt === "4") return "<strong>Emitente MEI.</strong> O MEI paga valor fixo mensal (DAS-MEI) e fica fora do cálculo da CBS e do IBS por nota. Não há o que conferir.";
  if (ano < ANO_ALIQ_OBRIGATORIA) return `<strong>Emitente do Simples Nacional.</strong> Em ${ano}, o Simples não destaca a CBS e o IBS de teste (LC 214/2025, art. 348, III, "c"). Os itens foram levados para as outras abas com o regime do Simples.`;
  if (em.opcao === "fora") return "<strong>Emitente do Simples que recolhe CBS e IBS por fora</strong> (pelo regime regular): a nota destaca CBS e IBS no grupo IBSCBS, conferidos pela calculadora oficial do regime regular.";
  return `<strong>Emitente do Simples Nacional${crt === "2" ? " acima do sublimite (CRT 2)" : ""}.</strong> Dentro do DAS, a CBS${crt === "2" ? "" : " e o IBS"} do Simples não vão no grupo IBSCBS da nota: vão no Evento de Tributação do Simples Nacional (tpEvento 412140, NT 2026.005), com as alíquotas efetivas do PGDAS.
    A conferência calcula esses valores pela calculadora oficial do Simples, com a receita e a atividade do painel Quem emite a nota (aba Calcular nota).${crt === "2" ? " O IBS, acima do sublimite, é do regime regular e vai no grupo IBSCBS: esse é conferido." : ""}`;
}

/** Conferência de nota do Simples: em 2026 e no MEI não há CBS e IBS; de 2027 em diante, dentro do DAS, calcula pela
 *  calculadora oficial do Simples (rota não assistida, com o CRT e o modelo da própria nota) o que vai no evento.
 *  Acima do sublimite (CRT 2), o IBS destacado no grupo IBSCBS é conferido pela calculadora do regime regular. */
async function conferirNfeSimples(n) {
  const st = $("#nfe-status");
  st.className = "calc-status"; st.textContent = "Conferindo...";
  trabalhando(st, true);
  $("#btn-conferir").disabled = true;
  try {
    const aliq = n.cab.emitente.crt === "2" && anoDe(n.cab.dhEmi) >= ANO_ALIQ_OBRIGATORIA ? aliquotasDoLado("nfe") : null;
    const c = await conferenciaSimples(n, emitente(), aliq);
    await completarConferencia(c);
    estado.nfeConferencia = c;
    estado.ultimoCalculo = { enviado: c.enviado, recebido: c.recebido };
    renderizarConferencia(c);
    st.textContent = c.estimado ? "O motor do Simples Nacional não respondeu: valores estimados pelas tabelas da lei." : "";
    salvar();
  } catch (e) {
    st.className = "calc-status erro"; st.textContent = e.message;
  } finally {
    trabalhando(st, false);
    $("#btn-conferir").disabled = false;
  }
}

/** Confere uma nota de emitente do Simples sem mexer na tela, com o emitente (receita, atividade) informado.
 *  aliq: alíquotas do regime regular, só para o IBS acima do sublimite (CRT 2) de 2027 em diante. */
async function conferenciaSimples(n, em, aliq, local = localDaTela(n)) {
  const c = n.cab, d = c.dhEmi.slice(0, 10), crt = c.emitente.crt;
  let linhas, enviado = null, recebido = null, estimado = false;
  if (anoDe(d) < ANO_ALIQ_OBRIGATORIA || crt === "4") {
    linhas = n.itens.map((x, k) => {
      const nota = x.ibscbs ? { vBC: x.ibscbs.vBC, vCBS: x.ibscbs.vCBS, vIBS: x.ibscbs.vIBS, pCBS: x.ibscbs.pCBS } : null;
      const destacou = nota && ((nota.vCBS || 0) > 0 || (nota.vIBS || 0) > 0);
      return { k: k + 1, x, nota, of: { vBC: null, vCBS: 0, vIBS: 0, pCBS: 0, vIS: null }, erros: [], avisos: [],
        div: destacou ? [crt === "4" ? "MEI não destaca CBS e IBS" : "Em 2026 o Simples não destaca CBS e IBS de teste"] : [],
        situacao: destacou ? "diverge" : "nao-se-aplica" };
    });
  } else {
    // valores do Simples (evento), pela calculadora do Simples
    const corpo = { id: "conferencia-sn-" + (c.chave || Date.now()), versao: "3.0.0", data: d, tpDoc: String(c.modelo), CRT: crt,
      aliquotasEfetivas: aliquotasEfetivasSN(d, em),
      itens: n.itens.map((x, k) => {
        const p = x.comp;
        const base = (p.vProd || 0) + (p.vFrete || 0) + (p.vSeg || 0) + (p.vOutro || 0) - (p.vDesc || 0); // sem o IS (leiaute do evento)
        return { numero: k + 1, cAtivSN: em.ativProd, cClassTrib: x.ibscbs?.cClassTrib || "000001", ncm: x.ncm,
          baseCalculo: base.toFixed(2), valorImpostoSeletivo: Number(x.is?.vIS || 0).toFixed(2) };
      }) };
    let resp;
    try {
      resp = (await api("", { caminhoCompleto: `${API_SN}/observabilidade/simples-nacional/nao-assistido`, method: "POST", body: JSON.stringify(corpo) })).corpo;
    } catch (e) {
      if (e.status && e.status !== 502 && e.status !== 503) throw e;
      resp = estimarSimples({ corpo }, em, d); estimado = true;
    }
    enviado = corpo; recebido = resp;
    // acima do sublimite: IBS do regime regular, destacado no grupo IBSCBS da nota
    let ibsRegular = null;
    if (crt === "2") {
      if (!aliq || aliq.cbs === null || aliq.ibsEstadual === null || aliq.ibsMunicipal === null) throw new Error("Preencha as alíquotas de CBS e IBS (o IBS acima do sublimite é do regime regular).");
      const bases = await basesOficiais(n);
      const op = operacaoDaNfe(n, aliq, bases, local);
      const r = await api("/observabilidade/regime-geral", { method: "POST", body: JSON.stringify(op) });
      ibsRegular = new Map((r.corpo.objetos || []).map((o) => { const g = o.tribCalc?.IBSCBS?.gIBSCBS || {};
        return [o.nObj, num(g.vIBS ?? (n2(g.gIBSUF?.vIBSUF) + n2(g.gIBSMun?.vIBSMun)))]; }));
      enviado = { simples: corpo, regimeRegular: op }; recebido = { simples: resp, regimeRegular: r.corpo };
    }
    const porItem = new Map((resp.objetos || []).map((o) => [o.nObj, o]));
    linhas = n.itens.map((x, k) => {
      const o = porItem.get(k + 1) || {}, t = o.tribCalc || {};
      const of = { vBC: num(t.vBC), vCBS: num(t.vCBSSN), vIBS: crt === "2" ? ibsRegular.get(k + 1) ?? null : num(t.vIBSSN), pCBS: num(t.pCBSSN),
        vIS: t.IS ? num(t.IS.valor) : null };
      const erros = o.erros || [];
      const div = [];
      let nota = null;
      if (crt === "2" && x.ibscbs) {
        nota = { vBC: null, vCBS: null, vIBS: x.ibscbs.vIBS, pCBS: null };
        if (of.vIBS !== null && nota.vIBS !== null && Math.abs(nota.vIBS - of.vIBS) > TOLERANCIA) div.push(`IBS: nota ${brl(nota.vIBS)}, oficial ${brl(of.vIBS)}`);
      }
      if (o.motivoEstado?.descricao) div.push(o.motivoEstado.descricao);
      const situacao = erros.length ? "erro" : o.estadoItem === "NAO_CALCULADO" ? "nao-se-aplica" : nota ? (div.length ? "diverge" : "confere") : "evento";
      return { k: k + 1, x, nota, of, erros, div, situacao, avisos: [] };
    });
  }
  const simples = anoDe(d) < ANO_ALIQ_OBRIGATORIA || crt === "4" ? avisoSimplesNfe(c, d, em)
    : `Valores do Simples para o evento de tributação: alíquota efetiva da CBS de ${pct(linhas[0]?.of.pCBS ?? 0, 4)} sobre a receita de cada item (${esc(textoEmitente(em))}). Confira a receita dos últimos 12 meses e a atividade no painel Quem emite a nota.`;
  return { linhas, simples, enviado, recebido, estimado, em: new Date().toISOString() };
}

/** Exporta a conferência em CSV (separador ;, vírgula decimal). */
function exportarConferenciaCsv() {
  const c = estado.nfeConferencia;
  if (!c) return;
  const linhas = [["item", "descricao", "ncm", "cClassTrib", "base_nota", "base_oficial", "cbs_nota", "cbs_oficial", "ibs_nota", "ibs_oficial", "is_nota", "is_oficial", "situacao", "detalhes", "icms_nota", "pis_cofins_nota", "ipi_nota", "valor_liquido", "data_regras"]];
  for (const l of c.linhas) {
    linhas.push([l.k, l.x.xProd, l.x.ncm, l.x.ibscbs?.cClassTrib || "", csvNum(l.nota?.vBC), csvNum(l.of.vBC), csvNum(l.nota?.vCBS), csvNum(l.of.vCBS),
      csvNum(l.nota?.vIBS), csvNum(l.of.vIBS), csvNum(l.x.is?.vIS), csvNum(l.of.vIS), NOME_SITUACAO[l.situacao],
      [...l.erros.map((e) => `${e.code || ""} ${e.detail || e.title || ""}`.trim()), ...l.div, ...(l.naoConferidos || []).map((g) => "sem cálculo oficial: " + g)].join(" | "),
      csvNum(l.x.comp.vICMS), csvNum((l.x.comp.vPIS || 0) + (l.x.comp.vCOFINS || 0)), csvNum(l.x.ipi.v), csvNum(valorLiquido(l.x)), regrasDaNota(estado.nfe).data]);
  }
  baixarCsv(`conferencia-nfe-${estado.nfe.cab.numero || "nota"}.csv`, linhas);
}

/** Abre o XML escolhido no botão da aba Conferir NF-e. */
async function abrirArquivoNfe(arquivo) {
  const st = $("#nfe-status");
  try {
    if (await importarNfe(await arquivo.text())) {
      st.className = "calc-status"; st.textContent = `Nota aberta: ${estado.nfe.itens.length} itens levados para a aba Calcular nota.`;
    }
  } catch (e) {
    st.className = "calc-status erro"; st.textContent = "Não consegui ler a nota: " + e.message;
  }
}

/* ====================================================================== várias notas de uma vez (lote) */
/* Abre vários XMLs (ou um .zip com eles), confere cada nota com a calculadora oficial e mostra um resumo: quantas
 * conferem, quantas divergem e os totais de cada uma. Cada nota usa a própria data e o próprio local e, de 2027 em
 * diante, as alíquotas de referência da base oficial (e não alíquotas digitadas). O lote não é salvo no navegador:
 * as notas são de terceiros e podem ser muitas. */
const LIMITE_LOTE = 500;
const PARALELO_LOTE = 2; // notas conferidas ao mesmo tempo (o motor roda no próprio computador)

/** Lê os arquivos de um .zip (só os .xml), com o que o próprio navegador oferece (DecompressionStream). */
async function xmlsDoZip(arquivo) {
  const buf = new Uint8Array(await arquivo.arrayBuffer());
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let fim = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw new Error(`${arquivo.name}: não é um .zip válido.`);
  const total = dv.getUint16(fim + 10, true);
  let p = dv.getUint32(fim + 16, true);
  const saida = [];
  for (let k = 0; k < total; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error(`${arquivo.name}: o índice do .zip está corrompido.`);
    const flags = dv.getUint16(p + 8, true), metodo = dv.getUint16(p + 10, true), tamanho = dv.getUint32(p + 20, true);
    const lNome = dv.getUint16(p + 28, true), lExtra = dv.getUint16(p + 30, true), lComent = dv.getUint16(p + 32, true);
    const inicioLocal = dv.getUint32(p + 42, true);
    const nome = new TextDecoder(flags & 0x800 ? "utf-8" : "windows-1252").decode(buf.subarray(p + 46, p + 46 + lNome));
    p += 46 + lNome + lExtra + lComent;
    if (nome.endsWith("/") || !/\.xml$/i.test(nome)) continue;
    const rotulo = `${arquivo.name} › ${nome}`;
    if (flags & 1) { saida.push({ nome: rotulo, erro: "arquivo protegido por senha dentro do .zip" }); continue; }
    const ini = inicioLocal + 30 + dv.getUint16(inicioLocal + 26, true) + dv.getUint16(inicioLocal + 28, true);
    const dados = buf.subarray(ini, ini + tamanho);
    try {
      let bytes;
      if (metodo === 0) bytes = dados;
      else if (metodo === 8) bytes = new Uint8Array(await new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
      else throw new Error(`compressão ${metodo} não suportada`);
      saida.push({ nome: rotulo, texto: new TextDecoder("utf-8").decode(bytes) });
    } catch (e) {
      saida.push({ nome: rotulo, erro: e.message });
    }
  }
  return saida;
}

/** Separa as notas de um XML com mais de uma (enviNFe, ou um arquivo que junta várias). Com uma só, devolve o próprio. */
function separarNotas({ nome, texto }) {
  if ((texto.match(/<(?:\w+:)?infNFe[\s>]/g) || []).length < 2) return [{ nome, texto }];
  let doc = new DOMParser().parseFromString(texto, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) { try { doc = new DOMParser().parseFromString(limparXmlDaTela(texto), "application/xml"); } catch { return [{ nome, texto }]; } }
  const notas = [...doc.getElementsByTagNameNS("*", "NFe")];
  return notas.length < 2 ? [{ nome, texto }] : notas.map((x, i) => ({ nome: `${nome} › nota ${i + 1}`, texto: new XMLSerializer().serializeToString(x) }));
}

/** Junta os XMLs escolhidos (soltos ou dentro de .zip) numa lista { nome, texto | erro }. */
async function arquivosDoLote(arquivos) {
  const lista = [];
  for (const a of arquivos) {
    if (/\.zip$/i.test(a.name)) lista.push(...await xmlsDoZip(a));
    else lista.push({ nome: a.name, texto: await a.text() });
  }
  return lista;
}

// Gravidade de cada situação: a nota fica com a pior situação entre os seus itens
const ORDEM_SITUACAO = ["erro", "diverge", "sem-destaque", "confere", "evento", "nao-se-aplica"];
const situacaoDaNota = (linhas) => ORDEM_SITUACAO.find((s) => linhas.some((l) => l.situacao === s)) || "nao-se-aplica";

/** Confere uma nota do lote com a data, o local e o emitente da própria nota (o painel da tela não muda). */
async function conferirNotaDoLote(n, local = { uf: n.cab.local.uf, mun: n.cab.local.mun }) {
  const em = { ...emitente(), ...emitenteDaNfe(n) };
  const d = n.cab.dhEmi.slice(0, 10);
  const simples = peloSimples(n, em);
  let aliq = null;
  if (anoDe(d) >= ANO_ALIQ_OBRIGATORIA && (!simples || n.cab.emitente.crt === "2")) {
    aliq = await aliquotasReferencia(d, local.uf, local.mun);
    if (aliq.cbs === null || aliq.ibsEstadual === null || aliq.ibsMunicipal === null)
      throw new Error(`a base oficial não tem alíquotas de referência para ${fmtData(d)} em ${local.uf}`);
  }
  return simples ? conferenciaSimples(n, em, aliq, local) : conferenciaRegular(n, aliq, local);
}

/** Abre e confere todas as notas escolhidas, algumas ao mesmo tempo, com o andamento no status. */
async function conferirLote(arquivos) {
  const st = $("#nfe-status");
  st.className = "calc-status"; st.textContent = "Lendo os arquivos...";
  let lista;
  try {
    lista = await arquivosDoLote(arquivos);
  } catch (e) {
    st.className = "calc-status erro"; st.textContent = e.message; return;
  }
  if (!lista.length) { st.className = "calc-status erro"; st.textContent = "Nenhum XML encontrado nos arquivos escolhidos."; return; }
  if (lista.length > LIMITE_LOTE) { st.className = "calc-status erro"; st.textContent = `São ${lista.length} arquivos: confira até ${LIMITE_LOTE} de cada vez.`; return; }
  const chaves = new Set();
  // um envio (enviNFe) pode trazer várias notas num arquivo só: cada uma vira uma linha do lote
  lista = lista.flatMap((a) => (a.texto ? separarNotas(a) : [a]));
  const notas = lista.map(({ nome, texto, erro }) => {
    if (erro) return { arquivo: nome, erro };
    try {
      const n = lerNfe(texto);
      if (n.cab.chave && chaves.has(n.cab.chave)) return { arquivo: nome, n, erro: "nota repetida no lote (mesma chave de acesso)", repetida: true };
      if (n.cab.chave) chaves.add(n.cab.chave);
      return { arquivo: nome, xml: texto, n };
    } catch (e) {
      return { arquivo: nome, erro: "não é uma NF-e ou NFC-e: " + e.message };
    }
  });
  estado.lote = { notas, em: new Date().toISOString() };
  renderizarLote();
  for (const x of notas) if (x.n && !x.erro) { x.regras = regrasDaNota(x.n); x.pontos = verificarNota(x.n, x.regras.data); }
  const fila = notas.filter((x) => x.n && !x.erro);
  let feitas = 0;
  trabalhando(st, true);
  $("#btn-conferir").disabled = true;
  try {
    const proxima = async () => {
      for (let item = fila.shift(); item; item = fila.shift()) {
        try {
          try {
            item.res = await conferirNotaDoLote(notaNaData(item.n, item.regras.data));
          } catch (e) {
            // motor ocupado ou conexão perdida (502/503): mais uma tentativa antes de marcar a nota
            if (e.status !== 502 && e.status !== 503) throw e;
            await new Promise((r) => setTimeout(r, 500));
            item.res = await conferirNotaDoLote(notaNaData(item.n, item.regras.data));
          }
          item.situacao = situacaoDaNota(item.res.linhas);
        } catch (e) {
          item.erro = e.message;
        }
        feitas++;
        st.textContent = `Conferindo as notas: ${feitas} de ${notas.length}...`;
        renderizarLote();
      }
    };
    await Promise.all(Array.from({ length: PARALELO_LOTE }, proxima));
    const comErro = notas.filter((x) => x.erro).length;
    st.textContent = `${notas.length} ${notas.length === 1 ? "arquivo conferido" : "arquivos conferidos"}${comErro ? `, ${comErro} com problema` : ""}.`;
  } finally {
    trabalhando(st, false);
    $("#btn-conferir").disabled = false;
  }
}

/** Totais de uma nota conferida (soma dos itens), na nota e na calculadora oficial. */
function totaisDaNota(res) {
  const soma = (f) => arred2(res.linhas.reduce((a, l) => a + (f(l) || 0), 0));
  return { notaCBS: soma((l) => l.nota?.vCBS), ofCBS: soma((l) => l.of.vCBS), notaIBS: soma((l) => l.nota?.vIBS), ofIBS: soma((l) => l.of.vIBS),
    notaIS: soma((l) => l.x.is?.vIS), ofIS: soma((l) => l.of.vIS) };
}

/** Quadro do lote: placar por nota e uma linha por arquivo, com o botão para abrir a nota em detalhe. */
function renderizarLote() {
  const box = $("#nfe-lote"), L = estado.lote;
  box.hidden = !L;
  if (!L) { box.innerHTML = ""; return; }
  const conta = (s) => L.notas.filter((x) => !x.erro && x.situacao === s).length;
  const pendentes = L.notas.filter((x) => !x.erro && !x.res).length;
  const problemas = L.notas.filter((x) => x.erro).length;
  box.innerHTML = `
    <h3 class="sub-ad">Várias notas <small>(${L.notas.length} ${L.notas.length === 1 ? "arquivo" : "arquivos"})</small></h3>
    <div class="nfe-placar">
      <div class="placar confere"><strong>${conta("confere") + conta("evento") + conta("nao-se-aplica")}</strong> notas conferem</div>
      <div class="placar diverge"><strong>${conta("diverge")}</strong> divergem</div>
      <div class="placar erro"><strong>${conta("erro")}</strong> com item recusado</div>
      ${conta("sem-destaque") ? `<div class="placar"><strong>${conta("sem-destaque")}</strong> sem destaque de CBS e IBS</div>` : ""}
      ${problemas ? `<div class="placar erro"><strong>${problemas}</strong> não conferidas</div>` : ""}
      ${pendentes ? `<div class="placar"><strong>${pendentes}</strong> na fila</div>` : ""}
    </div>
    <div class="calcular-barra">
      <button class="btn btn-sec" id="btn-lote-csv" ${pendentes ? "disabled" : ""}>Exportar CSV (um item por linha)</button>
      <button class="btn btn-sec" id="btn-lote-csv-notas" ${pendentes ? "disabled" : ""}>Exportar CSV (uma nota por linha)</button>
      <button class="btn btn-sec" id="btn-lote-fechar">Fechar o lote</button>
    </div>
    <div class="tabela-rolagem"><table class="tab-nfe tab-lote">
      <thead><tr><th>Arquivo</th><th>Nota</th><th>Emissão</th><th>Regras</th><th>Emitente</th><th class="n">Itens</th>
        <th class="n">CBS nota</th><th class="n">CBS oficial</th><th class="n">IBS nota</th><th class="n">IBS oficial</th><th>Situação</th><th>Outros pontos</th><th></th></tr></thead>
      <tbody>${L.notas.map((x, i) => {
        const c = x.n?.cab;
        const t = x.res ? totaisDaNota(x.res) : null;
        const div = (a, b) => (t && Math.abs(a - b) > TOLERANCIA ? " diverge" : "");
        const sit = x.erro ? `<span class="selo-nfe erro">Não conferida</span>` : x.res ? `<span class="selo-nfe ${x.situacao}">${NOME_SITUACAO[x.situacao]}</span>` : "…";
        return `<tr class="sit-${x.erro ? "erro" : x.situacao || ""}"><td>${esc(x.arquivo)}</td>
          <td>${c ? `${c.modelo === 65 ? "NFC-e" : "NF-e"} ${esc(c.numero)}/${esc(c.serie)}` : "—"}</td><td>${c ? fmtData(c.dhEmi.slice(0, 10)) : "—"}</td>
          <td>${x.regras ? `${fmtData(x.regras.data)}${x.regras.simulada ? ` <span class="selo sim">simulação</span>` : x.regras.outroAno ? ` <span class="selo sim" title="As alíquotas da nota são de outro ano">alíquotas de ${x.regras.parametros.ano}</span>` : ""}` : "—"}</td>
          <td>${c ? esc(c.emitente.nome) : "—"}</td><td class="n">${x.n ? x.n.itens.length : "—"}</td>
          <td class="n">${t ? brl(t.notaCBS) : "—"}</td><td class="n${t ? div(t.notaCBS, t.ofCBS) : ""}">${t ? brl(t.ofCBS) : "—"}</td>
          <td class="n">${t ? brl(t.notaIBS) : "—"}</td><td class="n${t ? div(t.notaIBS, t.ofIBS) : ""}">${t ? brl(t.ofIBS) : "—"}</td>
          <td>${sit}</td><td>${x.pontos ? (() => { const k = x.pontos.filter((p) => p.nivel === "corrigir").length, f = x.pontos.filter((p) => p.nivel === "confirmar").length; return [k ? `${k} a corrigir` : "", f ? `${f} a confirmar` : ""].filter(Boolean).join(", ") || "—"; })() : "—"}</td><td>${x.res && x.xml ? `<button class="btn btn-sec btn-mini" data-abrir-lote="${i}">Ver itens</button>` : ""}</td></tr>
          ${x.erro ? `<tr class="sit-detalhe"><td colspan="13">${esc(x.erro)}</td></tr>` : ""}`;
      }).join("")}</tbody></table></div>
    <p class="nota">Cada nota é conferida com o próprio local e com a data da coluna Regras (a de emissão, a não ser em simulações)${L.notas.some((x) => x.n && anoDe(x.n.cab.dhEmi) >= ANO_ALIQ_OBRIGATORIA) ? " e, de 2027 em diante, com as alíquotas de referência da base oficial" : ""}. Em notas do Simples, a receita e a atividade vêm do painel Quem emite a nota. <strong>Ver itens</strong> abre a nota com a conferência item por item. O lote não fica salvo no navegador.</p>`;
}

/** Abre uma nota do lote no quadro de uma nota só, já com a conferência feita. */
async function abrirNotaDoLote(i) {
  const x = estado.lote?.notas[i];
  if (!x?.xml) return;
  if (!(await importarNfe(x.xml))) return;
  estado.nfeConferencia = x.res;
  await completarConferencia(x.res);
  renderizarConferencia(x.res);
  salvar();
  $("#nfe-resultado").scrollIntoView({ behavior: "smooth", block: "start" });
}

/** CSV do lote, um item por linha, com os dados da nota em cada linha (para filtrar e somar na planilha). */
function exportarLoteCsv() {
  const L = estado.lote;
  if (!L) return;
  const linhas = [["arquivo", "chave", "modelo", "numero", "serie", "emissao", "emitente", "cnpj_cpf", "crt", "uf", "situacao_nota", "item", "descricao", "ncm", "cClassTrib",
    "base_nota", "base_oficial", "cbs_nota", "cbs_oficial", "ibs_nota", "ibs_oficial", "is_nota", "is_oficial", "situacao_item", "detalhes", "data_regras", "icms_nota", "pis_cofins_nota", "ipi_nota"]];
  for (const x of L.notas) {
    const c = x.n?.cab;
    const nota = c ? [c.chave, c.modelo, c.numero, c.serie, c.dhEmi.slice(0, 10), c.emitente.nome, c.emitente.doc, c.emitente.crt, c.local.uf] : ["", "", "", "", "", "", "", "", ""];
    if (!x.res) { linhas.push([x.arquivo, ...nota, "Não conferida", "", "", "", "", "", "", "", "", "", "", "", "", "", x.erro || ""]); continue; }
    for (const l of x.res.linhas) {
      linhas.push([x.arquivo, ...nota, NOME_SITUACAO[x.situacao], l.k, l.x.xProd, l.x.ncm, l.x.ibscbs?.cClassTrib || "",
        csvNum(l.nota?.vBC), csvNum(l.of.vBC), csvNum(l.nota?.vCBS), csvNum(l.of.vCBS), csvNum(l.nota?.vIBS), csvNum(l.of.vIBS),
        csvNum(l.x.is?.vIS), csvNum(l.of.vIS), NOME_SITUACAO[l.situacao],
        [...l.erros.map((e) => `${e.code || ""} ${e.detail || e.title || ""}`.trim()), ...l.div, ...(l.naoConferidos || []).map((g) => "sem cálculo oficial: " + g)].join(" | "),
        x.regras?.data || "", csvNum(l.x.comp.vICMS), csvNum((l.x.comp.vPIS || 0) + (l.x.comp.vCOFINS || 0)), csvNum(l.x.ipi.v)]);
    }
  }
  baixarCsv(`conferencia-lote-${L.em.slice(0, 10)}.csv`, linhas);
}

/** CSV do lote, uma nota por linha, com os totais da nota e da calculadora oficial. */
function exportarLoteCsvNotas() {
  const L = estado.lote;
  if (!L) return;
  const linhas = [["arquivo", "chave", "modelo", "numero", "serie", "emissao", "emitente", "cnpj_cpf", "crt", "uf", "itens", "itens_divergentes", "itens_com_erro",
    "cbs_nota", "cbs_oficial", "ibs_nota", "ibs_oficial", "is_nota", "is_oficial", "situacao", "detalhes", "data_regras", "simulacao", "pontos"]];
  for (const x of L.notas) {
    const c = x.n?.cab, t = x.res ? totaisDaNota(x.res) : null;
    const conta = (s) => (x.res ? x.res.linhas.filter((l) => l.situacao === s).length : "");
    linhas.push([x.arquivo, c?.chave, c?.modelo, c?.numero, c?.serie, c?.dhEmi.slice(0, 10), c?.emitente.nome, c?.emitente.doc, c?.emitente.crt, c?.local.uf,
      x.n?.itens.length, conta("diverge"), conta("erro"),
      csvNum(t?.notaCBS), csvNum(t?.ofCBS), csvNum(t?.notaIBS), csvNum(t?.ofIBS), csvNum(t?.notaIS), csvNum(t?.ofIS),
      x.res ? NOME_SITUACAO[x.situacao] : "Não conferida", x.erro || "",
      x.regras?.data || "", x.regras ? (x.regras.simulada ? "sim" : "não") : "", (x.pontos || []).filter((p) => p.nivel !== "info").map((p) => `${p.nivel}: ${p.titulo}`).join(" | ")]);
  }
  baixarCsv(`conferencia-lote-notas-${L.em.slice(0, 10)}.csv`, linhas);
}

/* ====================================================================== eventos */
$$("input[name=nfe-modo]").forEach((r) => r.addEventListener("change", () => mudarRegra(r.value)));
$("#nfe-data-regra").addEventListener("change", (ev) => { if (ev.target.value) mudarRegra("data", ev.target.value); });
$("#aba-nfe").addEventListener("click", (ev) => { const b = ev.target.closest("[data-usar-data]"); if (b) mudarRegra("data", b.dataset.usarData); });
// ajustes do quadro "Tributos antigos e novos": refazem só a comparação
$("#nfe-resultado").addEventListener("change", async (ev) => {
  const c = estado.nfeConferencia, id = ev.target.id;
  if (!c || !/^nfe-cmp-/.test(id)) return;
  if (id === "nfe-cmp-data") { if (ev.target.value && anoDe(ev.target.value) >= ANO_ALIQ_OBRIGATORIA) estado.nfeCmp = ev.target.value; }
  else { const k = id === "nfe-cmp-pc" ? "ad_pc" : "ad_ipi"; for (const it of estado.itens) { if (ev.target.value === "") delete it[k]; else { it[k] = ev.target.value; if (k === "ad_pc") it.ad_mono = "0"; } } }
  c.comparacao = await compararNota().catch((e) => ({ erro: e.message }));
  renderizarConferencia(c);
  salvar();
  document.getElementById(id)?.focus();
});
$("#btn-nfe-colar").addEventListener("click", () => { $("#colar-xml").value = ""; $("#colar-status").textContent = ""; $("#dlg-colar").showModal(); $("#colar-xml").focus(); });
$("#btn-colar-abrir").addEventListener("click", async () => {
  try {
    if (await importarNfe($("#colar-xml").value)) { $("#dlg-colar").close(); $("#nfe-status").className = "calc-status"; $("#nfe-status").textContent = "Nota aberta. Clique em Conferir."; }
  } catch (e) { $("#colar-status").textContent = "Não consegui ler a nota: " + e.message; }
});
$("#inp-nfe").addEventListener("change", (ev) => { if (ev.target.files[0]) abrirArquivoNfe(ev.target.files[0]); ev.target.value = ""; });
$("#btn-nfe-exemplo").addEventListener("click", async () => {
  try {
    const r = await fetch("exemplos/nfe-exemplo-2027.xml");
    if (await importarNfe(await r.text())) { $("#nfe-status").className = "calc-status"; $("#nfe-status").textContent = "Nota de exemplo aberta."; }
  } catch (e) { $("#nfe-status").className = "calc-status erro"; $("#nfe-status").textContent = e.message; }
});
$("#btn-conferir").addEventListener("click", conferirNfe);
$("#inp-nfe-lote").addEventListener("change", (ev) => { const f = [...ev.target.files]; ev.target.value = ""; if (f.length) conferirLote(f); });
$("#nfe-lote").addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b) return;
  if (b.id === "btn-lote-csv") exportarLoteCsv();
  else if (b.id === "btn-lote-csv-notas") exportarLoteCsvNotas();
  else if (b.id === "btn-lote-fechar") { estado.lote = null; renderizarLote(); }
  else if (b.dataset.abrirLote !== undefined) abrirNotaDoLote(Number(b.dataset.abrirLote));
});
$("#btn-nfe-csv").addEventListener("click", exportarConferenciaCsv);
$("#btn-nfe-json").addEventListener("click", () => {
  const c = estado.nfeConferencia || {};
  $("#json-env").textContent = JSON.stringify(c.enviado, null, 2);
  $("#json-rec").textContent = JSON.stringify(c.recebido, null, 2);
  $("#dlg-json").showModal();
});
