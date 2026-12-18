/* Calculadora RTC Fácil — todos os tributos, antigos e novos, lado a lado.
 * - em que situação cada tributo está numa data (em teste, vigente, reduzido, extinto);
 * - quanto os tributos antigos (ICMS/ISS, PIS/Cofins, IPI) somam sobre o mesmo valor líquido, em qualquer data;
 * - o quadro "Saem, ficam, entram" usado em Comparar datas e em Conferir NF-e;
 * - as conferências da nota que não dependem da calculadora oficial: totais, valor líquido, base do ICMS.
 * CBS, IBS e Imposto Seletivo continuam vindo SEMPRE da calculadora oficial. Faz parte da tela: divide o escopo
 * com os outros web/*.js, na ordem do index.html. */
"use strict";

/* ====================================================================== situação de cada tributo numa data */
/** Situação do tributo na data: { s: "vigente" | "teste" | "reduzido" | "extinto" | "futuro", t: texto curto }.
 *  Fontes: EC 132/2023 (ADCT, arts. 124 a 133), LC 214/2025 (arts. 343 a 348) e MP 1.399/2026 (início do IS). */
function situacaoTributo(id, data) {
  const ano = anoDe(data);
  if (id === "pis" || id === "cofins" || id === "pc")
    return ano < 2027 ? { s: "vigente", t: "vigente até 31/12/2026" } : { s: "extinto", t: "extinto desde 01/01/2027; a CBS ocupa o lugar" };
  if (id === "ipi")
    return ano < 2027 ? { s: "vigente", t: "vigente" } : { s: "extinto", t: "zerado desde 2027, salvo produtos que concorrem com a Zona Franca" };
  if (["icms", "iss", "fcp", "st", "difal"].includes(id)) {
    const f = fatorIcmsIss(ano);
    return f === 1 ? { s: "vigente", t: "vigente; só começa a cair em 2029" } : f === 0 ? { s: "extinto", t: "extinto desde 2033" }
      : { s: "reduzido", t: `em transição: ${pct(f * 100, 0)} da alíquota atual` };
  }
  if (id === "cbs") return ano < 2026 ? { s: "futuro", t: "ainda não existe" } : ano === 2026 ? { s: "teste", t: "em teste; compensada com PIS/Cofins" } : { s: "vigente", t: "cobrada por inteiro" };
  if (id === "ibs") return ano < 2026 ? { s: "futuro", t: "ainda não existe" } : ano === 2026 ? { s: "teste", t: "em teste; compensado com PIS/Cofins" }
    : ano < 2029 ? { s: "teste", t: "alíquota simbólica de 0,1%" } : ano < 2033 ? { s: "reduzido", t: "sobe enquanto ICMS e ISS caem" } : { s: "vigente", t: "cobrado por inteiro" };
  if (id === "is") return data < INICIO_IS ? { s: "futuro", t: `começa em ${fmtData(INICIO_IS)}` } : { s: "vigente", t: "só para os produtos da lista" };
  return { s: "vigente", t: "" };
}

/** Primeiro dia útil do ano (1º de janeiro é feriado): a data sugerida para simular as regras do ano. 2027 → 04/01. */
function primeiroDiaUtil(ano) {
  const d = new Date(ano, 0, 2, 12);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d.toLocaleDateString("sv-SE");
}

/* ====================================================================== tributos antigos sobre o mesmo valor líquido */
/** O estado entende que CBS e IBS entram na base do ICMS de 2027 em diante? (posições em web/parametros.js) */
const ufIncluiNaBase = (uf) => PARAMETROS.icmsBaseCbsIbs.dentro.includes(uf);

/** Alíquotas antigas do item NESTA venda (padrões da aba Antes e depois, com os ajustes feitos lá ou lidos da NF-e).
 *  No comércio, o IPI, o monofásico e o ICMS-ST já foram pagos pela indústria: não incidem de novo na venda. */
async function aliquotasAntigasDoItem(it, data) {
  const isDet = it.tipo === "ncm" ? await pagaImpostoSeletivo(it.codigo, "2027-02-02") : null;
  const p = padroesAntigos(it, isDet), servico = it.tipo === "nbs", v = (c, d) => valorAntigo(it, c, d);
  const comercio = vendeComercio() && !servico && it.liq === undefined; // na NF-e aberta valem os tributos destacados nela
  const mono = !servico && v("mono", p.mono), st = !servico && v("st", p.st);
  // ICMS (ou ISS) em fração do total da venda, já na data; difal = quanto dessa fração é do estado de destino
  const f = fatorIcmsIss(anoDe(data));
  let i, difal = 0, difalComprador = 0;
  if (servico) i = (v("icms", p.icms) || 0) / 100 * f;
  else {
    const doItem = it.ad_icms !== undefined && it.ad_icms !== "", op = operacaoDaTela();
    if (doItem || icmsAutomatico()) {
      let pItem = doItem ? num(it.ad_icms) : null;
      // a alíquota da nota era a geral do estado na data dela: acompanha a mudança de alíquota já sancionada
      if (doItem && op.ufO === op.ufD && it.dataNota && pItem === icmsModalEm(op.ufO, it.dataNota)) pItem = icmsModalEm(op.ufO, data);
      const x = icmsDaOperacao(data, op, pItem);
      i = x.total; difal = x.difal; difalComprador = x.difalComprador || 0;
      if (doItem || num(it.ad_fcp) !== null) i += ((num(it.ad_fcp) || 0) / 100 - (!doItem && !x.inter ? x.fcp / 100 : 0)) * f;
    } else i = ((v("icms", p.icms) || 0) + (v("fcp", p.fcp) || 0)) / 100 * f;
  }
  if (st && comercio) { i = 0; difal = 0; difalComprador = 0; }
  return {
    servico, i, difal, difalComprador,
    c: (mono ? (comercio ? 0 : v("monoPct", p.monoPct)) : v("pc", p.pc) || 0) / 100,
    ipi: servico || comercio ? 0 : (v("ipi", p.ipi) || 0) / 100,
    st: !servico && it.ad_stv ? num(it.ad_stv) || 0 : 0,
    antes: comercio && (mono || st),
  };
}

/** Tributos e total de uma venda cujo valor líquido (sem tributo nenhum) é L, pelas regras da data.
 *  Até 2026: preço = L ÷ ((1 − ICMS)(1 − PIS/Cofins)), com o IPI por fora; CBS e IBS de teste não somam no preço.
 *  De 2027 em diante: ICMS por dentro sobre L + IS (+ CBS e IBS, se entram na base; no ISS, que é municipal, não); CBS, IBS e IS por fora. */
function tributosDaVenda(L, a, data, novos, dentro) {
  const ano = anoDe(data), i = a.i;
  const r = { L, pc: 0, ipi: 0, icms: 0, difal: 0, iss: 0, st: a.st * fatorIcmsIss(ano), cbs: novos.cbs || 0, ibs: novos.ibs || 0, is: novos.is || 0 };
  let imposto;
  if (ano < ANO_ALIQ_OBRIGATORIA) {
    const P = L / ((1 - i) * (1 - a.c));
    imposto = i * P; r.pc = a.c * (P - imposto); r.ipi = a.ipi * P;
  } else {
    imposto = i < 1 ? i * (L + r.is + (dentro && !a.servico ? r.cbs + r.ibs : 0)) / (1 - i) : 0;
  }
  if (a.servico) r.iss = imposto;
  else { r.difal = i > 0 ? imposto * a.difal / i : 0; r.icms = imposto - r.difal; }
  // em centavos, como na nota; o preço é a soma das partes (CBS e IBS de teste ficam fora)
  for (const k of ["pc", "ipi", "icms", "difal", "iss", "st"]) r[k] = arred2(r[k]);
  r.preco = arred2(L + r.pc + r.ipi + r.icms + r.difal + r.iss + r.st + (ano < ANO_ALIQ_OBRIGATORIA ? 0 : r.cbs + r.ibs + r.is));
  r.difalComprador = arred2(r.preco * a.difalComprador);
  return r;
}

/** Soma os tributos antigos e novos de uma nota calculada (resultado de calcularNota) numa data. */
async function somarTributos(data, resultado, dentro = $("#ad-icms-base").value === "dentro") {
  padroesDaUf();
  const t = { data, L: 0, pc: 0, ipi: 0, icms: 0, difal: 0, iss: 0, st: 0, cbs: 0, ibs: 0, is: 0, preco: 0, difalComprador: 0, itens: [], antes: false };
  for (const r of resultado.itens) {
    if (r.erros.length) { t.itens.push(null); continue; }
    const it = estado.itens[r.numero - 1] || {};
    const a = await aliquotasAntigasDoItem(it, data);
    const x = tributosDaVenda(r.valor, a, data, r, dentro);
    // 2.1: no comércio, o Imposto Seletivo foi pago pela indústria (uma vez só) e chega embutido no custo, como o
    // monofásico e o ICMS-ST: não é destacado nesta venda.
    if (x.is > 0 && vendeComercio() && it.tipo !== "nbs" && it.liq === undefined) { x.isEmbutido = x.is; x.is = 0; a.antes = true; }
    for (const k of ["L", "pc", "ipi", "icms", "difal", "iss", "st", "cbs", "ibs", "is", "preco", "difalComprador"]) t[k] += x[k];
    if (a.antes) t.antes = true;
    t.itens.push({ numero: r.numero, ...x });
  }
  // em 2026 a CBS e o IBS são de teste, compensados com PIS/Cofins: aparecem, mas não contam como carga
  t.teste = anoDe(data) < ANO_ALIQ_OBRIGATORIA;
  for (const k of ["L", "pc", "ipi", "icms", "difal", "iss", "st", "cbs", "ibs", "is", "preco", "difalComprador"]) t[k] = arred2(t[k]);
  t.antigos = arred2(t.pc + t.ipi + t.icms + t.difal + t.iss + t.st);
  t.novos = t.teste ? 0 : arred2(t.cbs + t.ibs + t.is);
  t.total = arred2(t.antigos + t.novos);
  t.dentro = dentro;
  return t;
}

/** Simples: os tributos sobre o consumo saem do DAS (a renda e a folha, que também estão nele, ficam de fora). */
function tributosDoSimples(data, r) {
  const das = (n) => r.das?.linhas.find((l) => l.nome === n)?.valor || 0;
  const fora = r.modo === "sn-fora";
  const t = { data, L: 0, pc: das("PIS e Cofins"), ipi: das("IPI"), icms: das("ICMS"), iss: das("ISS"), st: 0, difal: 0,
    cbs: fora ? r.tot.cbs : das("CBS"), ibs: fora ? r.tot.ibs : das("IBS") || r.tot.ibs, is: r.tot.is, itens: [], simples: true, teste: false };
  t.antigos = t.pc + t.ipi + t.icms + t.iss; t.novos = t.cbs + t.ibs + t.is; t.total = t.antigos + t.novos;
  return t;
}

const sinalDe = (v) => (v > 0.004 ? "+" : "");
const corDif = (v) => (v > 0.02 ? "mais" : v < -0.02 ? "menos" : "");

/** Quadro "tributos antigos e novos" em duas datas: grupos que saem, ficam e entram, com barras de composição. */
function quadroTributos(a, b) {
  const G = [
    ["pc", "PIS/Cofins", "s-pc"], ["ipi", "IPI", "s-ipi"], ["icms", "ICMS", "s-icms"], ["difal", "DIFAL (destino)", "s-difal"], ["iss", "ISS", "s-icms"], ["st", "ICMS-ST", "s-st"],
    ["cbs", "CBS", "s-cbs"], ["ibs", "IBS", "s-ibs"], ["is", "Imposto Seletivo", "s-is"],
  ];
  const usados = G.filter(([k]) => a[k] > 0.004 || b[k] > 0.004 || ["pc", "cbs", "ibs"].includes(k));
  const virou = { pc: "cbs", ipi: "is" };
  const destino = (k) => {
    const sa = situacaoTributo(k, a.data), sb = situacaoTributo(k, b.data);
    if (sa.s === sb.s && sa.t === sb.t) return ["fica", sb.t];
    if (sb.s === "extinto") return ["sai", sb.t];
    if (a.teste && !b.teste && k === "cbs") return ["entra", "deixa de ser teste e passa a ser cobrada"];
    if (a.teste && !b.teste && k === "ibs") return ["entra", sb.t];
    if (sa.s === "futuro") return ["entra", sb.t];
    return ["fica", sb.t];
  };
  const cel = (t, k) => `<td class="n">${brl(t[k])}${t.teste && (k === "cbs" || k === "ibs") && t[k] > 0.004 ? ` <small title="De teste: compensada com PIS/Cofins, não soma no total">teste</small>` : ""}</td>`;
  const linha = ([k, nome]) => {
    const [d, txt] = destino(k), vA = a.teste && (k === "cbs" || k === "ibs") ? 0 : a[k], vB = b.teste && (k === "cbs" || k === "ibs") ? 0 : b[k], dif = vB - vA;
    return `<tr data-trib="${k}"><td>${nome}</td>${cel(a, k)}${cel(b, k)}<td class="n ${corDif(dif)}">${Math.abs(dif) < 0.005 ? "—" : sinalDe(dif) + brl(dif)}</td>
      <td><span class="selo-trib ${d}">${{ sai: "Sai", fica: "Fica", entra: "Entra" }[d]}</span> ${esc(txt)}${virou[k] && d === "sai" && b[virou[k]] > 0.004 && k === "ipi" ? "; nos produtos da lista entra o Imposto Seletivo" : ""}</td></tr>`;
  };
  const sub = (rot, k) => { const d = b[k] - a[k]; return `<tr class="sub-trib"><td>${rot}</td><td class="n">${brl(a[k])}</td><td class="n">${brl(b[k])}</td><td class="n ${corDif(d)}">${Math.abs(d) < 0.005 ? "—" : sinalDe(d) + brl(d)}</td><td></td></tr>`; };
  const antigos = usados.filter(([k]) => !["cbs", "ibs", "is"].includes(k)), novos = usados.filter(([k]) => ["cbs", "ibs", "is"].includes(k));
  const dT = b.total - a.total, max = Math.max(a.preco || 0, b.preco || 0);
  const rotData = (t) => `${fmtData(t.data)}`;
  const barra = (t) => {
    const partes = [["s-liq", t.L, "Valor líquido"], ...usados.filter(([k]) => !(t.teste && (k === "cbs" || k === "ibs"))).map(([k, n, c]) => [c, t[k], n])].filter(([, v]) => v > 0.004);
    return `<div class="comp-linha"><span class="comp-rot">${rotData(t)}</span><div class="comp-barra" style="width:${t.preco / max * 100}%">${partes.map(([c, v, n]) =>
      `<span class="seg ${c}" style="width:${v / t.preco * 100}%" title="${esc(n)}: ${brl(v)}"></span>`).join("")}</div><span class="comp-val">${brl(t.preco)}</span></div>`;
  };
  const frase = a.simples
    ? `Tributos sobre o consumo desta nota: de <strong>${brl(a.total)}</strong> para <strong>${brl(b.total)}</strong>.`
    : `Para receber os mesmos <strong>${brl(a.L)}</strong> líquidos, os tributos vão de <strong>${brl(a.total)}</strong> para <strong>${brl(b.total)}</strong> e o total cobrado, de <strong>${brl(a.preco)}</strong> para <strong>${brl(b.preco)}</strong> (${sinalDe(b.preco - a.preco)}${pct(a.preco ? (b.preco / a.preco - 1) * 100 : 0, 1)}).`;
  return `<section class="quadro-trib">
    <h3>Tributos antigos e novos, lado a lado</h3>
    <p class="frase-trib">${frase}</p>
    ${a.simples || !max ? "" : `<div class="composicao">${barra(a)}${barra(b)}
      <p class="legenda-comp"><span><span class="seg s-liq"></span>Valor líquido</span>${usados.map(([, n, c]) => `<span><span class="seg ${c}"></span>${n}</span>`).join("")}</p></div>`}
    <div class="tabela-rolagem"><table class="tab-trib">
      <thead><tr><th>Tributo</th><th class="n">${rotData(a)}</th><th class="n">${rotData(b)}</th><th class="n">Diferença</th><th>O que acontece</th></tr></thead>
      <tbody><tr class="grupo-trib"><td colspan="5">Tributos antigos</td></tr>${antigos.map(linha).join("")}${sub("Soma dos antigos", "antigos")}
        <tr class="grupo-trib"><td colspan="5">Tributos novos</td></tr>${novos.map(linha).join("")}${sub("Soma dos novos", "novos")}</tbody>
      <tfoot><tr><td>Todos os tributos</td><td class="n">${brl(a.total)}</td><td class="n">${brl(b.total)}</td><td class="n ${corDif(dT)}">${Math.abs(dT) < 0.005 ? "—" : sinalDe(dT) + brl(dT)}</td><td></td></tr></tfoot></table></div>
    <p class="nota">${a.simples ? "Valores retirados do DAS desta nota (renda e folha, que também estão na guia, não entram)."
      : `CBS, IBS e Imposto Seletivo: calculadora oficial. ICMS, ISS, PIS/Cofins e IPI: estimados sobre o mesmo valor líquido, com as alíquotas da nota aberta ou da aba <em>Antes e depois</em>.${
        anoDe(b.data) >= ANO_ALIQ_OBRIGATORIA || anoDe(a.data) >= ANO_ALIQ_OBRIGATORIA ? ` De 2027 em diante, CBS e IBS <strong>${b.dentro ? "dentro" : "fora"}</strong> da base do ICMS (${b.dentro ? "entendimento de vários fiscos estaduais, em disputa na Justiça" : "confira a posição do seu estado"}).` : ""}${
        a.difalComprador || b.difalComprador ? ` Fora da nota, o comprador recolhe o DIFAL ao estado dele: cerca de ${brl(a.difalComprador)} em ${fmtData(a.data)} e ${brl(b.difalComprador)} em ${fmtData(b.data)}.` : ""}${
        a.teste ? " A CBS e o IBS de teste de 2026 aparecem, mas não somam: são compensados com PIS/Cofins." : ""}${
        a.antes || b.antes ? " Monofásico, ICMS-ST e Imposto Seletivo pagos antes pela indústria não aparecem nesta venda do comércio: veja-os em <em>Antes e depois</em>." : ""}`}</p>
  </section>`;
}

/* ====================================================================== com que regras a nota foi montada */
/** Descobre, pelas alíquotas destacadas, de que ano são os parâmetros da nota: { ano, indicios }. Ano nulo = não dá
 *  para saber (sem CBS/IBS, alíquota zero ou alíquotas de 2029 em diante, que ainda não têm valor publicado). */
function parametrosDaNota(n) {
  const com = n.itens.map((x) => x.ibscbs).filter((g) => g && g.pCBS > 0);
  if (!com.length) return { ano: null, indicios: [] };
  const igual = (a, b) => Math.abs((a || 0) - b) < 0.00005, todos = (f) => com.every(f), g = com[0];
  const ind = [`CBS de ${pct(g.pCBS, 2)}`, `IBS de ${pct(g.pIBSUF || 0, 2)} (estado) + ${pct(g.pIBSMun || 0, 2)} (município)`];
  if (todos((x) => igual(x.pCBS, 0.9) && igual(x.pIBSUF, 0.1) && igual(x.pIBSMun, 0))) return { ano: 2026, indicios: ind };
  const e = PARAMETROS.ibs20272028;
  if (todos((x) => igual(x.pIBSUF, e.estadual) && igual(x.pIBSMun, e.municipal))) {
    const emissao = anoDe(n.cab.dhEmi), ano = emissao === 2028 ? 2028 : 2027; // os dois anos têm o mesmo IBS
    if (n.itens.every((x) => !(x.comp.vPIS || x.comp.vCOFINS))) ind.push("PIS/Cofins zerados");
    if (n.cab.dPrevEntrega && anoDe(n.cab.dPrevEntrega) === ano) ind.push(`entrega prevista para ${fmtData(n.cab.dPrevEntrega)}`);
    return { ano, indicios: ind };
  }
  return { ano: null, indicios: ind };
}

/** Data cujas regras valem para conferir a nota. regra.modo: "emissao", "data" (regra.data) ou "auto".
 *  No automático, a data é a de emissão, a não ser que a nota seja de HOMOLOGAÇÃO com parâmetros de um ano seguinte
 *  (simulação de um sistema emissor). Nota de produção nunca muda de data sozinha: ali a diferença é um erro. */
function regrasDaNota(n, regra = estado.nfeRegra) {
  const emissao = n.cab.dhEmi.slice(0, 10), p = parametrosDaNota(n), outroAno = p.ano !== null && p.ano !== anoDe(emissao);
  let data = emissao;
  if (regra?.modo === "data" && regra.data) data = regra.data;
  else if (regra?.modo !== "emissao" && outroAno && p.ano > anoDe(emissao) && n.cab.tpAmb === "2") data = primeiroDiaUtil(p.ano);
  return { data, emissao, simulada: data !== emissao, parametros: p, outroAno };
}
/** A mesma nota como se tivesse sido emitida em outra data (o XML aberto não muda). */
const notaNaData = (n, data) => (data === n.cab.dhEmi.slice(0, 10) ? n : { ...n, cab: { ...n.cab, dhEmi: `${data}T12:00:00-03:00` } });

/* ====================================================================== conferências além da calculadora oficial */
const valorDaOperacao = (x) => { const c = x.comp; return (c.vProd || 0) + (c.vFrete || 0) + (c.vSeg || 0) + (c.vOutro || 0) - (c.vDesc || 0); };
/** Valor líquido do item: o valor da operação sem ICMS, FCP, ISS, PIS e Cofins (todos "por dentro" do preço). */
const valorLiquido = (x) => { const c = x.comp; return arred2(valorDaOperacao(x) - (c.vICMS || 0) - (c.vFCP || 0) - (c.vICMSUFDest || 0) - (c.vFCPUFDest || 0) - (c.vICMSMono || 0) - (c.vISSQN || 0) - (c.vPIS || 0) - (c.vCOFINS || 0)); };

/** O que a base do ICMS da nota contém: { tipo: "dentro" | "fora" | "reduzida" | "nenhuma" | "outra" }. */
function baseDoIcms(x) {
  const b = x.icms.vBC, op = valorDaOperacao(x), cbsIbs = (x.ibscbs?.vCBS || 0) + (x.ibscbs?.vIBS || 0);
  if (!b || !x.comp.vICMS) return { tipo: "nenhuma" };
  if (x.icms.pRed) return { tipo: "reduzida" };
  for (const extra of [0, x.is?.vIS || 0, x.ipi.v || 0, (x.is?.vIS || 0) + (x.ipi.v || 0)]) {
    if (Math.abs(b - op - extra) <= 0.02) return { tipo: "fora" };
    if (cbsIbs > 0.02 && Math.abs(b - op - extra - cbsIbs) <= 0.02) return { tipo: "dentro", cbsIbs };
  }
  return { tipo: "outra" };
}

/** Total esperado do item. comNovos: soma CBS, IBS e IS (vItem de 2027 em diante; regra VB01-10, NT 2026.008). */
function totalDoItem(x, comNovos) {
  const c = x.comp, e = x.extra;
  let t = valorDaOperacao(x) - (e.indDeduzDeson === "1" ? e.vICMSDeson || 0 : 0) + (e.vST || 0) + (e.vFCPST || 0) + (e.vICMSMonoReten || 0)
    + (c.vII || 0) + (x.ipi.v || 0) + (e.vIPIDevol || 0) + (e.vPISST || 0) + (e.vCOFINSST || 0);
  if (comNovos) t += (x.ibscbs?.vCBS || 0) + (x.ibscbs?.vIBS || 0) + (x.is?.vIS || 0) + (e.vMono || 0);
  return arred2(t);
}

/** Pontos da nota a corrigir ou confirmar pelas regras da data: totais, valor líquido, tributos antigos fora de hora,
 *  base do ICMS e cobrança. nivel: "corrigir" (regra publicada), "confirmar" (depende do fiscal) ou "info". */
function verificarNota(n, data) {
  const P = [], ano = anoDe(data), nova = ano >= ANO_ALIQ_OBRIGATORIA, t = n.cab.totais, its = n.itens, simples = ehSimples(n.cab);
  const soma = (f) => arred2(its.reduce((a, x) => a + (f(x) || 0), 0));
  const difere = (a, b, tol = TOLERANCIA) => a !== null && a !== undefined && b !== null && Math.abs(a - b) > tol;
  const tolSoma = Math.max(TOLERANCIA, its.length * 0.005 + 0.005);
  const ponto = (nivel, titulo, texto, nota, esperado) => P.push({ nivel, titulo, texto, nota: nota ?? null, esperado: esperado ?? null });
  const quais = (l) => (its.length === 1 ? "" : ` (${l.length === 1 ? "item" : "itens"} ${l.slice(0, 8).map((x) => x.nItem).join(", ")}${l.length > 8 ? "…" : ""})`);

  // --- total do item e total da nota com os tributos novos
  const conferiveis = its.filter((x) => !/^3/.test(x.cfop) && !x.comp.vISSQN && x.extra.indTot !== "0"); // importação e serviço têm regra própria
  if (conferiveis.length === its.length) {
    const ruins = its.filter((x) => difere(x.extra.vItem, totalDoItem(x, nova)));
    const esperado = soma((x) => totalDoItem(x, nova)), semNovos = soma((x) => totalDoItem(x, false));
    if (ruins.length) {
      const faltouNovos = nova && ruins.every((x) => !difere(x.extra.vItem, totalDoItem(x, false)));
      ponto("corrigir", "Total do item (vItem)" + quais(ruins), faltouNovos
        ? "O total não somou CBS, IBS e Imposto Seletivo. De 2027 em diante eles entram no vItem (NT 2026.008, regra VB01-10). A SEFAZ ainda não rejeita por isso: a regra está marcada como implementação futura."
        : nova ? "Não bate com a soma dos componentes do item, incluindo CBS, IBS e Imposto Seletivo (NT 2026.008, regra VB01-10)." : "Não bate com a soma dos componentes do item. Em 2026, CBS, IBS e Imposto Seletivo ficam fora (NT 2026.008, regra VB01-10).",
        ruins.reduce((a, x) => a + x.extra.vItem, 0), ruins.reduce((a, x) => a + totalDoItem(x, nova), 0));
    }
    if (difere(t.vNFTot, esperado, tolSoma)) ponto("corrigir", "Total da nota com tributos novos (vNFTot)", nova ? "É a soma dos vItem, que de 2027 em diante inclui CBS, IBS e Imposto Seletivo." : "É a soma dos vItem. Em 2026 fica igual ao vNF.", t.vNFTot, esperado);
    if (difere(t.vNF, semNovos, tolSoma)) ponto("corrigir", "Valor da nota (vNF)", "Não bate com a soma dos itens. O vNF nunca inclui CBS, IBS e Imposto Seletivo.", t.vNF, semNovos);
    if (nova && !simples && t.vPag !== null && esperado - semNovos > 0.02 && !difere(t.vPag, semNovos, tolSoma))
      ponto("confirmar", "Valor cobrado (pagamento e fatura)", "A cobrança está sem CBS, IBS e Imposto Seletivo. Se o cliente paga esses tributos por fora, o valor seria o total com eles. As notas técnicas não definem qual total usar no boleto: combine com o fiscal.", t.vPag, esperado);
  }
  // --- valor líquido (NT 2026.008)
  const comLiq = its.filter((x) => x.extra.vProdLiq !== null);
  const liqRuim = comLiq.filter((x) => difere(x.extra.vProdLiq, arred2((x.extra.vUnComLiq || 0) * (x.qCom || 0))));
  if (liqRuim.length && n.cab.finNFe === "1") ponto("corrigir", "Valor líquido do produto (vProdLiq)" + quais(liqRuim), "Deve ser vUnComLiq × quantidade (NT 2026.008, rejeição 1279).", soma((x) => liqRuim.includes(x) && x.extra.vProdLiq), soma((x) => liqRuim.includes(x) && arred2((x.extra.vUnComLiq || 0) * (x.qCom || 0))));
  if (comLiq.length && t.vProdLiqTot === null) ponto("corrigir", "Total líquido (vProdLiqTot)", "Há item com valor líquido, e o total não foi informado (NT 2026.008, rejeição 1282).", null, soma((x) => x.extra.vProdLiq));
  else if (comLiq.length && difere(t.vProdLiqTot, soma((x) => x.extra.vProdLiq))) ponto("corrigir", "Total líquido (vProdLiqTot)", "Deve ser a soma dos vProdLiq (NT 2026.008, rejeição 1283).", t.vProdLiqTot, soma((x) => x.extra.vProdLiq));
  const liqConta = (x) => arred2((x.comp.vProd || 0) - (x.comp.vDesc || 0) - (x.comp.vICMS || 0) - (x.comp.vFCP || 0) - (x.comp.vICMSUFDest || 0) - (x.comp.vFCPUFDest || 0) - (x.comp.vPIS || 0) - (x.comp.vCOFINS || 0));
  const liqDif = comLiq.filter((x) => !x.comp.vFrete && !x.comp.vSeg && !x.comp.vOutro && difere(x.extra.vProdLiq, liqConta(x), 0.02));
  if (liqDif.length && !simples) ponto("confirmar", "Valor líquido × tributos embutidos" + quais(liqDif), "O vProdLiq é o valor sem tributo nenhum, e não bate com produto − desconto − ICMS − PIS/Cofins. A nota técnica não traz a fórmula: confirme o critério.", soma((x) => liqDif.includes(x) && x.extra.vProdLiq), soma((x) => liqDif.includes(x) && liqConta(x)));
  // --- totais de CBS, IBS e ICMS
  for (const [rot, tot, f] of [["Total de CBS", t.vCBS, (x) => x.ibscbs?.vCBS], ["Total de IBS", t.vIBS, (x) => x.ibscbs?.vIBS], ["Base total de CBS e IBS", t.vBC, (x) => x.ibscbs?.vBC],
    ["Total de ICMS", t.vICMS, (x) => x.comp.vICMS]]) if (difere(tot, soma(f), tolSoma)) ponto("corrigir", rot, "Não bate com a soma dos itens.", tot, soma(f));
  // --- tributos antigos na data
  const pcV = soma((x) => (x.comp.vPIS || 0) + (x.comp.vCOFINS || 0)), tributado = its.filter((x) => /^0[12]$/.test(x.pis.cst) || /^0[12]$/.test(x.cofins.cst));
  if (!simples) {
    if (nova && pcV > 0) ponto("corrigir", "PIS e Cofins cobrados", `Foram extintos em 01/01/2027 (EC 132/2023). Pelas regras de ${fmtData(data)}, não há PIS/Cofins nesta venda.`, pcV, 0);
    if (nova && !pcV && tributado.length) ponto("confirmar", "PIS e Cofins zerados com CST de tributado", "O valor zero está certo para 2027, mas o CST 01 significa operação tributável. Confirme com o fornecedor do sistema se esses grupos devem sair do XML ou usar outro CST.");
    const semPc = tributado.filter((x) => !x.comp.vPIS && !x.comp.vCOFINS);
    if (!nova && semPc.length) ponto("corrigir", "PIS e Cofins zerados" + quais(semPc), `O CST é de operação tributável, e em ${ano} PIS e Cofins ainda são cobrados.`);
    const ipiV = soma((x) => x.ipi.v);
    if (nova && ipiV > 0) ponto("confirmar", "IPI cobrado", "De 2027 em diante o IPI é zero, salvo produtos que concorrem com os da Zona Franca de Manaus. Confirme se é o caso.", ipiV, 0);
    // conta do ICMS e o que há na base
    const contaRuim = its.filter((x) => x.icms.vBC && x.icms.p && difere(x.comp.vICMS, arred2(x.icms.vBC * x.icms.p / 100), 0.02) && !["20", "51", "70", "90"].includes(x.icms.cst) && !x.extra.vICMSDeson);
    if (contaRuim.length) ponto("corrigir", "Valor do ICMS" + quais(contaRuim), "Não é base × alíquota.", soma((x) => contaRuim.includes(x) && x.comp.vICMS), soma((x) => contaRuim.includes(x) && arred2(x.icms.vBC * x.icms.p / 100)));
    const bases = its.map(baseDoIcms), dentro = its.filter((_, k) => bases[k].tipo === "dentro"), fora = its.filter((x, k) => bases[k].tipo === "fora" && (x.ibscbs?.vCBS || 0) > 0.02);
    const uf = n.cab.emitente.uf, v = soma((x) => dentro.includes(x) && (x.ibscbs?.vCBS || 0) + (x.ibscbs?.vIBS || 0));
    if (dentro.length && !nova) ponto("corrigir", "CBS e IBS na base do ICMS" + quais(dentro), `A base do ICMS inclui ${brl(v)} de CBS e IBS. Em 2026 eles são de teste e ficam fora (SEFAZ-SP, RC 32.931/2025).`);
    else if (dentro.length) ponto("info", "CBS e IBS na base do ICMS" + quais(dentro), `A base do ICMS inclui ${brl(v)} de CBS e IBS. ${ufIncluiNaBase(uf) ? `É o entendimento do fisco de ${uf} de 2027 em diante, em disputa na Justiça.` : `Confirme a posição do fisco de ${uf || "seu estado"}.`}`);
    else if (fora.length && nova && ufIncluiNaBase(uf)) ponto("confirmar", "CBS e IBS fora da base do ICMS" + quais(fora), `O fisco de ${uf} entende que, de 2027 em diante, eles entram na base do ICMS. O tema está na Justiça. Confirme o critério da empresa.`);
  }
  verificarLocais(n, data, ponto, quais, soma, difere);
  if (n.cab.finNFe && n.cab.finNFe !== "1") ponto("info", "Nota que não é de venda comum", `Finalidade: ${NOME_FINALIDADE[n.cab.finNFe] || n.cab.finNFe}. Em complemento, ajuste e devolução, os valores seguem a nota de origem, e uma divergência pode ser normal.`);
  const ordem = { corrigir: 0, confirmar: 1, info: 2 };
  return P.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);
}
/** Origem e destino: alíquota interestadual, DIFAL, mudança da alíquota geral e o local do IBS. */
function verificarLocais(n, data, ponto, quais, soma, difere) {
  const c = n.cab, its = n.itens, O = c.emitente.uf, D = c.destino?.uf, simples = ehSimples(c), f = fatorIcmsIss(anoDe(data));
  if (f === 0 || c.tpNF === "0" || simples) return;
  const inter = c.idDest === "2", integral = its.filter((x) => ["00", "10"].includes(x.icms.cst) && x.icms.p);
  if (D && O && (inter ? D === O : c.idDest === "1" && D !== O && c.indPres !== "1"))
    ponto("confirmar", "Operação interna ou interestadual (idDest)", `A nota diz ${inter ? "interestadual" : "interna"}, mas vai de ${O} para ${D}.`);
  if (inter && D && D !== O) {
    const certa = (x) => arred2(icmsInterestadual(O, D, ["1", "2", "3", "8"].includes(x.icms.orig)) * f);
    const ruins = integral.filter((x) => difere(x.icms.p, certa(x), 0.005));
    if (ruins.length) ponto("confirmar", "Alíquota interestadual do ICMS" + quais(ruins), `De ${O} para ${D}, a regra é ${pct(certa(ruins[0]), 2)}${["1", "2", "3", "8"].includes(ruins[0].icms.orig) ? " (mercadoria importada, Resolução do Senado 13/2012)" : " (Resolução do Senado 22/1989)"}, e a nota usa ${pct(ruins[0].icms.p, 2)}.`);
    if (c.indIEDest === "9" && c.indFinal === "1") {
      const sem = integral.filter((x) => x.icms.vDest.p === null);
      if (sem.length) ponto("corrigir", "DIFAL não destacado" + quais(sem), `Venda a consumidor final não contribuinte de ${D}: falta o grupo do ICMS para a UF de destino (LC 190/2022).`);
      const com = its.filter((x) => x.icms.vDest.p !== null && x.icms.vDest.vBC);
      const unica = (x) => arred2(x.icms.vDest.vBC * (x.icms.vDest.p - (x.icms.vDest.pInter ?? x.icms.p ?? 0)) / 100), dupla = (x) => arred2(x.icms.vDest.vBC * x.icms.vDest.p / 100 - (x.comp.vICMS || 0));
      const conta = com.filter((x) => difere(x.comp.vICMSUFDest, unica(x), 0.02) && difere(x.comp.vICMSUFDest, dupla(x), 0.02));
      if (conta.length) ponto("corrigir", "Valor do DIFAL" + quais(conta), "Não fecha pela base única nem pela base dupla.", soma((x) => conta.includes(x) && x.comp.vICMSUFDest), soma((x) => conta.includes(x) && (PARAMETROS.difal.baseDupla.includes(D) ? dupla(x) : unica(x))));
      const modal = arred2(icmsModalEm(D, data) * f), outra = com.filter((x) => difere(x.icms.vDest.p, modal, 0.005));
      if (outra.length) ponto("confirmar", "Alíquota interna do destino no DIFAL" + quais(outra), `A nota usa ${pct(outra[0].icms.vDest.p, 2)}, e a alíquota geral de ${D} em ${fmtData(data)} é ${pct(modal, 2)}. O produto pode ter alíquota própria.`);
    }
  } else if (O) {
    const m = PARAMETROS.icmsModal.mudancas.find((y) => y.uf === O && data >= y.desde), velha = m && integral.filter((x) => x.icms.p === PARAMETROS.icmsModal.valores[O]);
    if (velha?.length) ponto("confirmar", "Alíquota do ICMS mudou" + quais(velha), `A alíquota geral de ${O} passou de ${pct(PARAMETROS.icmsModal.valores[O], 0)} para ${pct(m.valor, 0)} em ${fmtData(m.desde)} (${m.fonte}).`);
  }
  if (f < 1) {
    const cheia = !inter && integral.filter((x) => x.icms.p === icmsModalEm(O, data));
    if (cheia?.length) ponto("corrigir", "ICMS sem a redução da transição" + quais(cheia), `Em ${anoDe(data)}, as alíquotas do ICMS valem ${pct(f * 100, 0)} das atuais (ADCT, art. 128).`);
  }
}
const NOME_FINALIDADE = { 1: "normal", 2: "complementar", 3: "ajuste", 4: "devolução", 5: "nota de crédito", 6: "nota de débito" };

/** Quadro "o que a nota cobra": cada tributo antigo e novo, com base, alíquota, valor, valor conferido e situação. */
function quadroDaNota(n, data, linhas) {
  const its = n.itens, soma = (f) => arred2(its.reduce((a, x) => a + (f(x) || 0), 0)), simples = ehSimples(n.cab);
  const aliq = (f) => { const v = [...new Set(its.map(f).filter((x) => x !== null && x !== undefined && x !== 0))]; return !v.length ? "—" : v.length === 1 ? pct(v[0], 2) : "várias"; };
  const of = (k) => arred2(linhas.reduce((a, l) => a + (l.of[k] || 0), 0)), comErro = linhas.some((l) => l.erros.length), temGrupo = linhas.some((l) => l.nota);
  const nova = anoDe(data) >= ANO_ALIQ_OBRIGATORIA;
  // ICMS: só a conta base × alíquota, e só quando nenhum item tem redução, diferimento ou desoneração
  const icmsSimples = its.some((x) => x.comp.vICMS) && its.every((x) => ["00", "10", "40", "41", "50", "60"].includes(x.icms.cst) && !x.icms.pRed && !x.extra.vICMSDeson);
  const antigos = [
    ["icms", "ICMS", soma((x) => x.icms.vBC), aliq((x) => x.icms.p), soma((x) => x.comp.vICMS), icmsSimples ? soma((x) => (x.comp.vICMS ? arred2((x.icms.vBC || 0) * (x.icms.p || 0) / 100) : 0)) : null],
    ["fcp", "FCP", null, aliq((x) => x.icms.pFCP), soma((x) => (x.comp.vFCP || 0) + (x.extra.vFCPST || 0)), null],
    ["st", "ICMS-ST", null, aliq((x) => x.icms.pST), soma((x) => x.extra.vST), null],
    ["difal", "DIFAL", null, "—", soma((x) => (x.comp.vICMSUFDest || 0) + (x.comp.vFCPUFDest || 0)), null],
    ["iss", "ISS", null, "—", soma((x) => x.comp.vISSQN), null],
    ["pis", "PIS", soma((x) => x.pis.vBC), aliq((x) => x.pis.p), soma((x) => x.comp.vPIS), nova && !simples ? 0 : null],
    ["cofins", "Cofins", soma((x) => x.cofins.vBC), aliq((x) => x.cofins.p), soma((x) => x.comp.vCOFINS), nova && !simples ? 0 : null],
    ["ipi", "IPI", soma((x) => x.ipi.vBC), aliq((x) => x.ipi.p), soma((x) => x.ipi.v), null],
  ].filter(([k, , , , v]) => v > 0 || ["icms", "pis", "cofins", "ipi"].includes(k));
  const novos = [
    ["cbs", "CBS", soma((x) => x.ibscbs?.vBC), aliq((x) => x.ibscbs?.pCBS), soma((x) => x.ibscbs?.vCBS), of("vCBS")],
    ["ibs", "IBS", soma((x) => x.ibscbs?.vBC), aliq((x) => (x.ibscbs ? arred4((x.ibscbs.pIBSUF || 0) + (x.ibscbs.pIBSMun || 0)) : null)), soma((x) => x.ibscbs?.vIBS), of("vIBS")],
    ["is", "Imposto Seletivo", soma((x) => x.is?.vBC), aliq((x) => x.is?.p), soma((x) => x.is?.vIS), of("vIS")],
  ];
  const linha = ([k, nome, base, al, v, esperado], oficial) => {
    const s = situacaoTributo(k, data), dif = esperado !== null && (!oficial || temGrupo || v > 0) && Math.abs(v - esperado) > TOLERANCIA;
    const selo = esperado === null ? "" : oficial && !temGrupo && !v ? (simples ? "" : `<span class="selo-nfe">Sem destaque</span>`)
      : comErro && oficial ? `<span class="selo-nfe erro">Item recusado</span>` : `<span class="selo-nfe ${dif ? "diverge" : "confere"}">${dif ? "Diverge" : "Confere"}</span>`;
    return `<tr data-trib="${k}"><td>${nome}</td><td class="n">${base ? brl(base) : "—"}</td><td class="n">${al}</td><td class="n">${brl(v)}</td>
      <td class="n${dif ? " diverge" : ""}">${esperado === null ? "—" : brl(esperado)}</td><td>${selo}</td><td><span class="fase-trib ${s.s}">${esc(s.t)}</span></td></tr>`;
  };
  return `<h3 class="sub-ad">Todos os tributos da nota</h3>
    <div class="tabela-rolagem"><table class="tab-trib tab-nota-trib">
      <thead><tr><th>Tributo</th><th class="n">Base</th><th class="n">Alíquota</th><th class="n">Na nota</th><th class="n">Conferido</th><th></th><th>Situação em ${fmtData(data)}</th></tr></thead>
      <tbody><tr class="grupo-trib"><td colspan="7">Tributos antigos (conferidos por esta tela: conta e vigência)</td></tr>${antigos.map((l) => linha(l, false)).join("")}
        <tr class="grupo-trib"><td colspan="7">Tributos novos (conferidos pela calculadora oficial)</td></tr>${novos.map((l) => linha(l, true)).join("")}</tbody></table></div>`;
}
const arred4 = (v) => Math.round(v * 1e4) / 1e4;

/** Lista dos pontos a corrigir e a confirmar, com o valor da nota e o esperado. */
function listaDePontos(pontos) {
  if (!pontos.length) return `<h3 class="sub-ad">Outros pontos da nota</h3><p class="ponto-ok">Totais, valor líquido e tributos antigos sem nada a apontar.</p>`;
  const nome = { corrigir: "Corrigir", confirmar: "Confirmar", info: "Saiba" };
  return `<h3 class="sub-ad">Outros pontos da nota</h3><ul class="pontos">${pontos.map((p) => `<li class="ponto ${p.nivel}">
    <span class="selo-ponto">${nome[p.nivel]}</span><div><strong>${esc(p.titulo)}</strong>${p.esperado !== null ? `<span class="ponto-valores">${p.nota === null ? "não informado" : brl(p.nota)} → <b>${brl(p.esperado)}</b></span>` : ""}
    <p>${esc(p.texto)}</p></div></li>`).join("")}</ul>`;
}
