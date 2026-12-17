/* Calculadora RTC Fácil — abas Comparar datas e Antes e depois da reforma.
 * Faz parte da tela: os arquivos web/*.js são carregados em ordem pelo index.html e dividem o mesmo escopo global
 * (sem build). Veja a ordem em web/index.html. */
"use strict";

/* ====================================================================== comparar */
/** AAAA-MM-DD → DD/MM/AAAA. O T12:00 evita que o fuso horário mude o dia. */
const fmtData = (d) => new Date(String(d).slice(0, 10) + "T12:00").toLocaleDateString("pt-BR");
const ladosCmp = { a: "#cmp-a", b: "#cmp-b" };
const refAliqCmp = {}; // lado -> chave (data|uf|mun) das alíquotas já preenchidas

/** Atualiza o resumo da nota (que vem da aba Calcular), as alíquotas de cada data e o quadro do IS. */
async function renderizarPainelComparacao() {
  const uf = $("#op-uf").value, munNome = $("#op-mun").selectedOptions[0]?.textContent || "", mun = $("#op-mun").value;
  const total = estado.itens.reduce((a, i) => a + (num(i.valor) || 0), 0);
  $("#cmp-resumo").innerHTML = estado.itens.length
    ? `<strong>${estado.itens.length} ${estado.itens.length === 1 ? "item" : "itens"}</strong> · ${esc(munNome)} / ${esc(uf)} · ${brl(total)}<br>${esc(textoEmitente())}`
    : `Nenhum item na nota. Adicione itens na aba <strong>Calcular nota</strong>.`;
  $("#cmp-itens").innerHTML = `<thead><tr><th>#</th><th>Item</th><th>Código</th><th>Classificação</th><th class="n">Valor</th></tr></thead><tbody>`
    + estado.itens.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.descricao)}</td><td>${esc(i.codigo)}</td>
      <td>${esc(i.cClassTrib)} ${esc((classificacao(i.cClassTrib) || {}).descricao || "")}</td><td class="n">${brl(i.valor)}</td></tr>`).join("") + "</tbody>";

  let algumaPos2027 = false;
  for (const [lado, sel] of Object.entries(ladosCmp)) {
    const d = $(sel).value;
    const box = $(`.cmp-data[data-lado="${lado}"] .cmp-aliq`);
    box.hidden = !d;
    if (!d) continue;
    if (anoDe(d) >= ANO_ALIQ_OBRIGATORIA) algumaPos2027 = true;
    if (!precisaAliquotas(d)) {
      box.innerHTML = `<p class="cmp-sem-aliq">${anoDe(d) < ANO_ALIQ_OBRIGATORIA
        ? (emiteSimples() ? `Simples Nacional em ${anoDe(d)}: sem CBS e IBS. Não há nada a informar.` : "Antes de 2027 as alíquotas vêm da base oficial. Não há nada a informar.")
        : "Simples Nacional, CBS e IBS dentro do DAS: valem as alíquotas efetivas do Simples, calculadas pela receita dos últimos 12 meses (painel Quem emite a nota). Não há nada a informar."}</p>`;
      delete refAliqCmp[lado];
      continue;
    }
    const chave = `${d}|${uf}|${mun}`;
    if (refAliqCmp[lado] !== chave) {
      const ref = await aliquotasReferencia(d, uf, mun);
      refAliqCmp[lado] = chave;
      box.innerHTML = `<div class="campos">
          <label class="caixa"><span>CBS %</span><input type="number" step="0.0001" min="0" data-aliq="cbs" value="${ref.cbs ?? ""}"></label>
          <label class="caixa"><span>IBS estadual %</span><input type="number" step="0.0001" min="0" data-aliq="ibsEstadual" value="${ref.ibsEstadual ?? ""}"></label>
          <label class="caixa"><span>IBS municipal %</span><input type="number" step="0.0001" min="0" data-aliq="ibsMunicipal" value="${ref.ibsMunicipal ?? ""}"></label>
        </div>
        <p class="nota">Obrigatórias a partir de 2027. ${notaAliquotas(ref, d)}</p>`;
    }
  }

  // Imposto Seletivo: o valor fica no item (compartilhado com a aba Calcular nota)
  const blocoIS = $("#cmp-bloco-is");
  const itensIS = [];
  if (algumaPos2027) {
    for (const it of estado.itens) {
      if (it.tipo === "ncm" && await pagaImpostoSeletivo(it.codigo, $(ladosCmp.b).value || dataOp())) itensIS.push(it);
    }
  }
  blocoIS.hidden = !itensIS.length;
  $("#cmp-is").innerHTML = itensIS.map((it) => `<label class="caixa is"><span>${esc(it.descricao || it.codigo)} — IS %</span>
      <input type="number" step="0.01" min="0" data-is="${it.id}" value="${esc(it.aliqIS)}" placeholder="estimativa"></label>`).join("");
}

/** Alíquotas digitadas no quadro de um lado da comparação (a, b) ou do cenário Depois (ad). */
function aliquotasDoLado(lado) {
  const box = $(`.cmp-data[data-lado="${lado}"] .cmp-aliq`);
  const v = (k) => num($(`[data-aliq="${k}"]`, box)?.value);
  return { cbs: v("cbs"), ibsEstadual: v("ibsEstadual"), ibsMunicipal: v("ibsMunicipal") };
}

/** Calcula a mesma nota em duas datas pela calculadora oficial e mostra a diferença dos tributos novos, item a item. */
async function comparar() {
  const st = $("#cmp-status");
  const a = $("#cmp-a").value, b = $("#cmp-b").value;
  st.className = "calc-status erro";
  if (!a || !b) { st.textContent = "Escolha as duas datas."; return; }
  if (!estado.itens.length) { st.textContent = "A nota está vazia. Adicione itens na aba Calcular nota."; return; }
  await renderizarPainelComparacao();
  st.className = "calc-status";
  st.textContent = "Calculando as duas datas...";
  trabalhando(st, true);
  $("#btn-comparar").disabled = true;
  const avisosCmp = [];
  try {
    // Calcula a mesma nota numa data, com as alíquotas do quadro daquele lado (a ou b)
    // Calcula a mesma nota numa data, pelo regime de quem emite, com as alíquotas do quadro daquele lado (a ou b)
    const rodar = async (d, lado) => {
      let aliquotas = null;
      if (precisaAliquotas(d)) {
        aliquotas = aliquotasDoLado(lado);
        if (aliquotas.cbs === null || aliquotas.ibsEstadual === null || aliquotas.ibsMunicipal === null) {
          throw new Error(`Preencha as alíquotas de ${fmtData(d)} no quadro "Datas e alíquotas", acima.`);
        }
      }
      const { erros, avisos, resultado } = await calcularNota(d, { aliquotas });
      if (erros.length) {
        const msg = erros[0].replace(`no campo "Imposto Seletivo %" do item`, `no quadro "Imposto Seletivo", acima,`);
        throw new Error(`Em ${fmtData(d)}: ${msg}`);
      }
      if (avisos.length) avisosCmp.push(`Em ${fmtData(d)}: ${avisos[0]}`);
      return resultado;
    };
    const [ra, rb] = await Promise.all([rodar(a, "a"), rodar(b, "b")]);
    const todos = async (d, r) => (r.das ? tributosDoSimples(d, r) : somarTributos(d, r));
    const ta = await todos(a, ra), tb = await todos(b, rb);
    estado.ultimaComparacao = { a, b, ra, rb, ta, tb };
    renderizarComparacao(a, b, ra, rb, ta, tb);
    st.textContent = avisosCmp.join(" ");
    salvar();
  } catch (e) {
    st.className = "calc-status erro";
    st.textContent = e.message;
  } finally {
    trabalhando(st, false);
    $("#btn-comparar").disabled = false;
  }
}

/** Cartões com o total de cada data e a tabela por item, com barras proporcionais ao maior valor. */
function renderizarComparacao(a, b, ra, rb, ta, tb) {
  const fmt = (d) => new Date(d + "T12:00").toLocaleDateString("pt-BR");
  const card = (d, r, t) => `<div class="cmp-card"><h3>${fmt(d)}</h3><div class="valor">${brl(r.das ? r.tot.tributos : t.total)}</div>
    <div class="det">${r.das ? "" : `Todos os tributos: antigos ${brl(t.antigos)} + novos ${brl(t.novos)}<br>`}CBS ${brl(r.tot.cbs)} · IBS ${brl(r.tot.ibs)}${r.tot.is ? " · IS " + brl(r.tot.is) : ""}<br>
    Tributos novos: ${pct(r.tot.valor ? r.tot.tributos / r.tot.valor * 100 : 0)} do valor dos itens${r.comErro ? ` · <span class="mais">${r.comErro} com erro</span>` : ""}
    ${r.das ? `<br>DAS desta nota: <strong>${brl(r.das.total)}</strong>${r.modo === "sn-dentro" ? " (CBS e IBS dentro dele)" : r.modo === "sn-fora" ? " (sem CBS e IBS)" : ""}` : ""}</div></div>`;
  // Simples: a CBS e o IBS de 2027 em diante saem de dentro do DAS. Mostra que a guia não muda.
  const notaSimples = ra.das && rb.das
    ? `<p class="nota cmp-nota-sn">${Math.abs(ra.das.total - rb.das.total) < 0.02
        ? `<strong>Simples Nacional:</strong> o DAS desta nota é o mesmo nas duas datas (${brl(rb.das.total)}). A diferença acima é só o que passa a ser <em>destacado</em> na nota: a parte da guia que antes era PIS/Cofins passa a ser CBS (e um pouco de IBS). Não é um imposto a mais.`
        : `<strong>Simples Nacional:</strong> o DAS desta nota vai de ${brl(ra.das.total)} para ${brl(rb.das.total)}. ${rb.modo === "sn-fora" || ra.modo === "sn-fora" ? "Com CBS e IBS por fora, eles saem da guia e são pagos à parte, com crédito das compras." : "A alíquota efetiva muda entre os anos (6ª faixa) ou a faixa mudou."}`}</p>`
    : "";
  const dif = rb.tot.tributos - ra.tot.tributos, difTodos = tb.total - ta.total;
  const maxT = Math.max(...ra.itens.map((i) => i.cbs + i.ibs + i.is), ...rb.itens.map((i) => i.cbs + i.ibs + i.is), 0.01);
  let linhas = "";
  for (const ia of ra.itens) {
    const ib = rb.itens.find((x) => x.numero === ia.numero) || { cbs: 0, ibs: 0, is: 0, erros: [] };
    const ta = ia.cbs + ia.ibs + ia.is, tb = ib.cbs + ib.ibs + ib.is, d = tb - ta;
    linhas += `<tr><td>${ia.numero}</td><td>${esc(ia.descricao || ia.codigo)}</td><td class="n">${brl(ia.valor)}</td>
      <td class="n">${ia.erros.length ? '<span class="mais">erro</span>' : brl(ta)}</td><td><div class="barra-cmp"><span style="width:${ta / maxT * 100}%"></span></div></td>
      <td class="n">${ib.erros.length ? '<span class="mais">erro</span>' : brl(tb)}</td><td><div class="barra-cmp b"><span style="width:${tb / maxT * 100}%"></span></div></td>
      <td class="n ${d > 0.004 ? "mais" : d < -0.004 ? "menos" : ""}">${d > 0.004 ? "+" : ""}${brl(d)}</td></tr>`;
  }
  $("#cmp-resultado").innerHTML = `
    <div class="cmp-cards">${card(a, ra, ta)}${card(b, rb, tb)}
      ${ra.das && rb.das ? (() => { const dd = arred2(rb.das.total - ra.das.total); return `<div class="cmp-card"><h3>Diferença no DAS</h3>
        <div class="valor ${dd > 0.01 ? "mais" : dd < -0.01 ? "menos" : ""}">${dd > 0.01 ? "+" : ""}${brl(Math.abs(dd) < 0.02 ? 0 : dd)}</div>
        <div class="det">no que a empresa do Simples paga na guia${Math.abs(dd) < 0.02 ? " (centavos de arredondamento não contam)" : ""}.<br>
        Destacado na nota: ${dif > 0 ? "+" : ""}${brl(dif)} de CBS e IBS</div></div>`; })()
      : `<div class="cmp-card"><h3>Diferença</h3><div class="valor ${corDif(difTodos)}">${sinalDe(difTodos)}${brl(difTodos)}</div>
      <div class="det">em todos os tributos, de uma data para a outra<br>Só no destaque de CBS, IBS e IS: ${sinalDe(dif)}${brl(dif)}</div></div>`}</div>
    ${notaSimples}
    ${quadroTributos(ta, tb)}
    <h3 class="sub-ad">Tributos novos, item a item</h3>
    <div class="tabela-rolagem"><table><thead><tr><th>#</th><th>Item</th><th class="n">Valor</th>
      <th class="n">${fmt(a)}</th><th></th><th class="n">${fmt(b)}</th><th></th><th class="n">Diferença</th></tr></thead>
      <tbody>${linhas}</tbody></table></div>`;
}

/* ====================================================================== antes e depois da reforma
 * Os tributos NOVOS (CBS, IBS, IS) vêm da calculadora oficial. Os ATUAIS (PIS/Cofins, ICMS/ISS, FCP, IPI)
 * são estimados aqui, a partir de alíquotas padrão editáveis. P = preço de venda de hoje.
 *
 * Venda da INDÚSTRIA (ou serviço): tudo é destacado na própria venda.
 *   hoje:   ICMS = i·P (por dentro, i = ICMS + FCP) · PIS/Cofins = c·(P − ICMS) (STF, Tema 69; c = monofásico se marcado)
 *           A = P·(1−i)(1−c) · L (valor sem tributos) = A/(1+ipi) · IPI = L·ipi · base CBS/IBS de teste = A
 *   depois: IS = L·is · A' = L + IS
 * Venda do COMÉRCIO: IPI, IS e PIS/Cofins monofásico incidem uma vez, na indústria, sobre o preço de fábrica F;
 *   o ICMS-ST foi pago antecipado pela indústria. Tudo isso chega embutido no custo.
 *   hoje:   F = f·P · IPI = F·ipi · PIS/Cofins mono = m·F · ICMS = i·P · PIS/Cofins do comércio = c·(P − ICMS) (zero se mono)
 *           L = P − ICMS − PIS/Cofins − mono − IPI · base CBS/IBS de teste = P − ICMS − PIS/Cofins do comércio
 *   depois: IS = F·is (embutido) · A' = L + IS
 * Depois, nos dois casos: base CBS/IBS = A' (sem ICMS/ISS, com IS) · ICMS = i'·(A' [+ CBS + IBS]) / (1 − i'),
 *   i' = i × fator da transição · preço = A' + ICMS + CBS + IBS (CBS e IBS por fora)                               */

// Alíquota geral (modal) do ICMS de cada UF, PIS/Cofins de hoje e monofásico: em web/parametros.js, com a fonte.
const CLASSIF_PISCOFINS_ZERO = new Set(PARAMETROS.pisCofins.classificacoes_zero); // cesta básica e hortifrúti
const REGRAS_MONOFASICO = PARAMETROS.monofasico.regras.map((x) => ({ ...x, re: new RegExp(x.ncm) }));

/** De onde veio o ICMS padrão da aba: alíquota geral, interestadual ou interestadual com DIFAL. */
function textoIcmsPadrao() {
  const op = operacaoDaTela(), x = icmsDaOperacao(dataAntes(), op);
  if (!x.inter) return `ICMS padrão: alíquota geral de ${op.ufO} em 2026 (${pct(x.nominal, 1)})${x.fcp ? `, mais ${pct(x.fcp, 0)} de fundo de pobreza na coluna FCP` : ", sem fundo de pobreza"}.`;
  return `ICMS padrão: ${pct(x.nominal, 0)} interestadual de ${op.ufO} para ${op.ufD}${x.difal ? `, mais o DIFAL de ${op.ufD} (${pct(x.difal * 100, 2)} do preço, base ${x.dupla ? "dupla" : "única"})` : ""}.`;
}
/** PIS/Cofins monofásico típico por NCM (alíquota somada, cobrada na indústria). */
function monofasicoPadrao(ncm) {
  return REGRAS_MONOFASICO.find((x) => x.re.test(ncm))?.valor ?? null;
}
const stPadrao = (ncm) => /^220[123]/.test(ncm); // bebidas: ICMS-ST é comum em todos os estados

/** Simples Nacional na aba Antes e depois: partes do DAS de cada tributo sobre o consumo, em fração da receita
 *  (alíquota efetiva × partilha), pelas tabelas da LC 214/2025 em simples.js. O anexo vem da atividade do painel
 *  "Quem emite a nota" (produtos e serviços podem estar em anexos diferentes); a faixa, da receita dos últimos
 *  12 meses. Hoje (2026): pc = PIS + Cofins, icms = ICMS (ou ISS), ipi = IPI (Anexo II). null = fora do DAS
 *  (acima do sublimite de R$ 3,6 milhões o ICMS e o ISS são pagos pelas regras normais). */
function parametrosSimples(servico) {
  const em = emitente();
  const anexo = anexoDaAtividade(servico ? em.ativServ : em.ativProd, em.fatorR);
  const s = simplesNoAno(anexo, em.rbt12, dataAntes());
  const f = (k) => (s.partilha[k] === null ? null : s.efetiva * s.partilha[k] / 10000);
  return { anexo, nome: ANEXOS_SN[anexo].nome, faixa: s.faixa, efetiva: s.efetiva, pc: f("pc"), icms: f(ANEXOS_SN[anexo].local), ipi: f("ipi") || 0,
    opcao: em.opcao, sublimite: s.acimaSublimite };
}
/** Partes de CBS, IBS e ICMS/ISS no DAS na data do cenário Depois, em fração da receita. Acima do sublimite o IBS
 *  não está no DAS (fica 0 aqui e é somado pelo regime regular). */
function partesSimplesNoAno(sn, data) {
  const s = simplesNoAno(sn.anexo, emitente().rbt12, data);
  const f = (k) => (s.partilha[k] === null ? null : s.efetiva * s.partilha[k] / 10000);
  return { cbs: f("cbs") || 0, ibs: f("ibs") || 0, icms: f(ANEXOS_SN[sn.anexo].local) };
}
/** O regime de quem vende (painel Quem emite a nota) é o Simples Nacional? */
const ehSimplesAd = () => emiteSimples();
/** PIS/Cofins do regime regular de quem vende: não cumulativo no lucro real, cumulativo no presumido. */
const pcDoRegime = () => (emitente().regime === "presumido" ? PARAMETROS.pisCofins.lucro_presumido : PARAMETROS.pisCofins.lucro_real);

/** Parte do ICMS/ISS que ainda existe no ano (transição da EC 132: −10% ao ano de 2029 a 2032, extinto em 2033). */
const fatorIcmsIss = (ano) => (ano <= 2028 ? 1 : ano >= 2033 ? 0 : 1 - (ano - 2028) / 10);
/** Data do cenário "hoje": a data atual, limitada a 31/12/2026 (último dia das regras antigas completas). */
const dataAntes = () => { const h = hoje(); return h <= "2026-12-31" ? h : "2026-12-31"; };
/** Quem vende é o comércio (e não a indústria)? Muda onde o IPI, o IS e o monofásico incidem. */
const vendeComercio = () => $("#ad-vendedor").value === "comercio";

/** Alíquotas atuais padrão de um item, antes dos ajustes manuais: PIS/Cofins do regime (zero na cesta básica e
 *  hortifrúti), monofásico pelo NCM, ICMS da UF ou ISS, ICMS-ST nas bebidas e IPI igual ao IS do produto. */
function padroesAntigos(it, isDet) {
  const regime = pcDoRegime();
  const servico = it.tipo === "nbs";
  const mono = servico ? null : monofasicoPadrao(it.codigo);
  return {
    pc: CLASSIF_PISCOFINS_ZERO.has(it.cClassTrib) ? 0 : regime,
    mono: mono !== null, monoPct: mono ?? 12.5,
    icms: servico ? (num($("#ad-iss").value) ?? 5) : (num($("#ad-icms").value) ?? 18),
    fcp: !servico && icmsAutomatico() && operacaoDaTela().ufO === operacaoDaTela().ufD ? fcpGeral(operacaoDaTela().ufO) : 0,
    st: !servico && stPadrao(it.codigo),
    ipi: !servico && isDet && num(it.aliqIS) !== null ? num(it.aliqIS) : 0,
  };
}
/** Valor ajustado à mão na tabela do Antes e depois (guardado no item como ad_<campo>) ou o padrão. */
const valorAntigo = (it, campo, padrao) => {
  const v = it["ad_" + campo];
  if (v === undefined || v === "") return padrao;
  if (typeof padrao === "boolean") return v === true || v === "1";
  return num(v);
};

/** Monta a aba Antes e depois: resumo da nota, alíquotas do cenário Depois e a tabela editável de tributos atuais. */
async function renderizarAntesDepois() {
  const uf = $("#op-uf").value, munNome = $("#op-mun").selectedOptions[0]?.textContent || "";
  const total = estado.itens.reduce((a, i) => a + (num(i.valor) || 0), 0);
  $("#ad-resumo").innerHTML = estado.itens.length
    ? `<strong>${estado.itens.length} ${estado.itens.length === 1 ? "item" : "itens"}</strong> · ${esc(munNome)} / ${esc(uf)} · ${brl(total)} a preço de hoje<br>${esc(textoEmitente())}`
    : `Nenhum item na nota. Adicione itens na aba <strong>Calcular nota</strong>.`;
  const simples = ehSimplesAd();
  $("#ad-regime-texto").innerHTML = `${esc(textoEmitente())}.`;
  $("#ad-antes-texto").innerHTML = simples
    ? `Regras de 2026, em ${fmtData(dataAntes())}: PIS/Cofins e ICMS ou ISS dentro do DAS. O Simples não destaca a CBS e o IBS de teste.`
    : `Regras de 2026, em ${fmtData(dataAntes())}: PIS/Cofins, ICMS/ISS e IPI integrais, mais CBS e IBS de teste (compensados).`;
  $("#ad-fabrica-caixa").hidden = !vendeComercio() && !simples;
  $("#ad-fabrica-caixa span").textContent = simples ? "Custo das compras (% do preço de venda)" : "Preço de fábrica (% do preço de venda)";
  padroesDaUf();
  const snP = simples ? parametrosSimples(false) : null, snS = simples ? parametrosSimples(true) : null;
  const descSn = (p) => `${esc(p.nome)}, ${nFaixa(p.faixa)}, alíquota efetiva de ${pct(p.efetiva, 2)}`;
  $("#ad-padroes-nota").innerHTML = (simples ? `<strong>Simples Nacional:</strong> PIS/Cofins e ICMS (ou ISS) saem do DAS pela partilha da LC 214/2025 — produtos: ${descSn(snP)}${estado.itens.some((i) => i.tipo === "nbs") ? `; serviços: ${descSn(snS)}` : ""}. A coluna de ICMS só vale para itens com ICMS-ST${snP.sublimite ? " e, acima do sublimite, para todos (ICMS e ISS fora do DAS)" : ", que sai do DAS"}. IRPJ, CSLL e contribuição previdenciária também estão no DAS, mas são renda e folha e não entram na conta. ` : "") + `${textoIcmsPadrao()} <strong>Atenção:</strong> itens de cesta básica, medicamentos, combustíveis e outros costumam ter ICMS reduzido, isento ou por substituição tributária no estado. Ajuste esses itens na tabela.`;

  // alíquotas de CBS/IBS do cenário "depois" (mesmo quadro da comparação)
  const d = $("#ad-data").value;
  const box = $('.cmp-data[data-lado="ad"] .cmp-aliq');
  box.hidden = !d;
  if (d && anoDe(d) >= ANO_ALIQ_OBRIGATORIA) {
    const chave = `${d}|${uf}|${$("#op-mun").value}`;
    if (refAliqCmp.ad !== chave) {
      const ref = await aliquotasReferencia(d, uf, $("#op-mun").value);
      refAliqCmp.ad = chave;
      box.innerHTML = `<div class="campos">
          <label class="caixa"><span>CBS %</span><input type="number" step="0.0001" min="0" data-aliq="cbs" value="${ref.cbs ?? ""}"></label>
          <label class="caixa"><span>IBS estadual %</span><input type="number" step="0.0001" min="0" data-aliq="ibsEstadual" value="${ref.ibsEstadual ?? ""}"></label>
          <label class="caixa"><span>IBS municipal %</span><input type="number" step="0.0001" min="0" data-aliq="ibsMunicipal" value="${ref.ibsMunicipal ?? ""}"></label>
        </div><p class="nota">${notaAliquotas(ref, d)}</p>`;
    }
  }

  // tabela de alíquotas atuais por item
  const linhas = [];
  for (const [n, it] of estado.itens.entries()) {
    const isDet = it.tipo === "ncm" ? await pagaImpostoSeletivo(it.codigo, "2027-02-02") : null;
    const p = padroesAntigos(it, isDet);
    const servico = it.tipo === "nbs";
    const campo = (c, v) => `<input type="number" step="0.01" min="0" class="ad-in" data-ad="${c}" data-id="${it.id}" value="${valorAntigo(it, c, v) ?? ""}">`;
    const marca = (c, v, rot) => `<label class="ad-marca"><input type="checkbox" data-ad="${c}" data-id="${it.id}" ${valorAntigo(it, c, v) ? "checked" : ""}> ${rot}</label>`;
    linhas.push(`<tr><td>${n + 1}</td><td>${esc(it.descricao || it.codigo)}</td><td class="n">${brl(it.valor)}</td>
      <td>${simples ? `<span class="nota">no DAS</span>` : campo("pc", p.pc)}</td>
      <td>${servico ? "—" : `${marca("mono", p.mono, "mono.")} ${campo("monoPct", p.monoPct)}`}</td>
      <td>${campo("icms", p.icms)}</td>
      <td>${servico ? "—" : campo("fcp", p.fcp)}</td>
      <td>${servico ? "—" : marca("st", p.st, "ST")}</td>
      <td>${servico ? "—" : campo("ipi", p.ipi)}</td>
      <td class="n">${isDet ? `${esc(it.aliqIS === "" ? "?" : it.aliqIS)}%` : "—"}</td></tr>`);
  }
  $("#ad-itens").innerHTML = `<thead><tr><th>#</th><th>Item</th><th class="n">Preço hoje</th><th>PIS/Cofins %</th><th>Monofásico %</th>
    <th>ICMS ou ISS %</th><th>FCP %</th><th>ICMS-ST</th><th>IPI %</th><th class="n">IS % (2027)</th></tr></thead><tbody>${linhas.join("")}</tbody>`;
}

/** Tributos atuais e valor sem tributos (L) de um item, conforme quem vende. */
function tributosAtuais(it, isDet) {
  const P = num(it.valor) || 0;
  const p = padroesAntigos(it, isDet);
  const servico = it.tipo === "nbs";
  const icmsPct = (valorAntigo(it, "icms", p.icms) || 0) + (servico ? 0 : (valorAntigo(it, "fcp", p.fcp) || 0));
  // item de NF-e para consumidor final de outro estado: a alíquota da nota é a interestadual, e o DIFAL soma
  const difal = !servico && it.ad_icms !== undefined && it.ad_icms !== "" ? icmsDaOperacao(dataAntes(), operacaoDaTela(), num(it.ad_icms)).difal : 0;
  const i = icmsPct / 100 + difal;
  const mono = !servico && valorAntigo(it, "mono", p.mono);
  const m = (valorAntigo(it, "monoPct", p.monoPct) || 0) / 100;
  const c = (valorAntigo(it, "pc", p.pc) || 0) / 100;
  const st = !servico && valorAntigo(it, "st", p.st);
  const ipi = servico ? 0 : (valorAntigo(it, "ipi", p.ipi) || 0) / 100;
  const isPct = isDet ? num(it.aliqIS) : null;
  const comercio = vendeComercio() && !servico;
  const r = { P, i, st, servico, comercio, isPct, destacado: {}, embutido: {} };
  if (ehSimplesAd()) {
    // Simples: PIS/Cofins, ICMS/ISS (e IPI no Anexo II) saem do DAS; IRPJ, CSLL e CPP são renda e folha e ficam no valor.
    // A empresa do Simples não aproveita crédito do que compra: o PIS/Cofins e o ICMS pagos pelo fornecedor
    // (aqui, do lucro real) ficam embutidos no custo. Monofásico e ICMS-ST também chegam pagos e saem do DAS.
    const sn = parametrosSimples(servico);
    const F = ((num($("#ad-fabrica").value) ?? 60) / 100) * P;
    const ipiCadeia = servico ? 0 : F * ipi, monoV = mono ? m * F : 0;
    const icmsUp = st || servico ? 0 : i * F;
    const pcUp = mono ? 0 : 0.0925 * (F - icmsUp);
    const pcDas = mono ? 0 : sn.pc * P;
    // ICMS fora do DAS: com substituição tributária (pago antes, pela indústria) ou acima do sublimite (pago à parte)
    const icmsFora = st || sn.icms === null;
    const icmsDas = icmsFora ? 0 : sn.icms * P, icmsSt = icmsFora ? i * P : 0;
    const ipiV = ipiCadeia + sn.ipi * P;
    const Fsem = F - icmsUp - pcUp - ipiCadeia - monoV;
    Object.assign(r, { sn, icmsFora, F, Fsem, ipiV, ipiCadeia, monoV, icmsUp, pcUp, icmsSt, pcV: pcDas + pcUp, icms: icmsDas + icmsSt + icmsUp,
      L: P - pcDas - pcUp - icmsDas - icmsSt - icmsUp - monoV - ipiV, baseTeste: P - icmsDas - pcDas });
    return r;
  }
  if (comercio) {
    const F = ((num($("#ad-fabrica").value) ?? 60) / 100) * P;
    const ipiV = F * ipi, monoV = mono ? m * F : 0, icms = i * P, pcV = mono ? 0 : c * (P - icms);
    Object.assign(r, { F, ipiV, monoV, icms, pcV, L: P - icms - pcV - monoV - ipiV, baseTeste: P - icms - pcV });
  } else {
    const cEff = mono ? m : c;
    const icms = i * P, pcV = cEff * (P - icms), A = P * (1 - i) * (1 - cEff), L = A / (1 + ipi);
    Object.assign(r, { F: L, ipiV: L * ipi, monoV: 0, icms, pcV, L, baseTeste: A });
  }
  return r;
}

/** Calcula os dois cenários. Hoje: tributos atuais estimados aqui + CBS/IBS de teste pela calculadora oficial.
 *  Depois: CBS, IBS e IS pela calculadora oficial sobre o valor sem tributos (L), ICMS/ISS reduzido pela transição.
 *  O preço estimado supõe repasse integral: margens e custos não mudam, só os tributos. */
async function calcularAntesDepois() {
  const st = $("#ad-status");
  st.className = "calc-status erro";
  const d = $("#ad-data").value;
  if (!estado.itens.length) { st.textContent = "A nota está vazia. Adicione itens na aba Calcular nota."; return; }
  if (!d || anoDe(d) < ANO_ALIQ_OBRIGATORIA) { st.textContent = "Escolha a data do cenário Depois (2027 em diante)."; return; }
  await renderizarAntesDepois();
  const aliquotas = aliquotasDoLado("ad");
  if (aliquotas.cbs === null || aliquotas.ibsEstadual === null || aliquotas.ibsMunicipal === null) {
    st.textContent = `Preencha as alíquotas de CBS e IBS do cenário Depois (quadro "Cenários").`; return;
  }
  st.className = "calc-status"; st.textContent = "Calculando...";
  trabalhando(st, true);
  $("#btn-antesdepois").disabled = true;
  try {
    const fator = fatorIcmsIss(anoDe(d));
    const cbsNaBaseIcms = $("#ad-icms-base").value === "dentro";
    // 1. tributos atuais de cada item
    const atuais = [];
    for (const it of estado.itens) {
      const isDet = it.tipo === "ncm" ? await pagaImpostoSeletivo(it.codigo, "2027-02-02") : null;
      atuais.push(tributosAtuais(it, isDet));
    }
    // 2. tributos novos pela calculadora oficial.
    // Depois: a base do IS enviada é L; a alíquota é ajustada para que o IS calculado seja o do modelo
    // (no comércio, IS = F × alíquota, embutido no custo), e a base de CBS/IBS fique L + IS.
    const isAlvo = atuais.map((a) => (a.isPct === null || a.isPct === undefined || isNaN(a.isPct) ? null : a.F * a.isPct / 100));
    const aliqISEnvio = atuais.map((a, k) => (isAlvo[k] === null ? null : a.L > 0 ? Math.round(isAlvo[k] / a.L * 1e6) / 1e4 : 0));
    const rodar = async (data, bases, aliq, aliqIS) => {
      const { erros, operacao } = await montarOperacao(data, { aliquotas: aliq, bases: bases.map(arred2), aliqIS });
      if (erros.length) throw new Error(`Em ${fmtData(data)}: ${erros[0].replace(`no campo "Imposto Seletivo %" do item`, `no campo "Imposto Seletivo %" do item, na aba Calcular nota,`)}`);
      const r = await api("/observabilidade/regime-geral", { method: "POST", body: JSON.stringify(operacao) });
      return interpretar(r.corpo, operacao);
    };
    const [rAntes, rDepois] = await Promise.all([
      rodar(dataAntes(), atuais.map((a) => a.baseTeste), null, null),
      rodar(d, atuais.map((a) => a.L), aliquotas, aliqISEnvio),
    ]);
    // 3. monta os dois cenários
    const itens = estado.itens.map((it, k) => {
      const a = atuais[k];
      const na = rAntes.itens.find((x) => x.numero === k + 1) || {}, nd = rDepois.itens.find((x) => x.numero === k + 1) || {};
      const is = nd.is || 0, Ad = a.L + is, i2 = a.i * fatorDoIcms(it, d);
      const cbs = nd.cbs || 0, ibs = nd.ibs || 0;
      const icmsD = i2 < 1 ? i2 * (Ad + (cbsNaBaseIcms && !a.servico ? cbs + ibs : 0)) / (1 - i2) : 0;
      const antes = { pc: a.pcV + a.monoV, icms: a.icms, ipi: a.ipiV, cbsTeste: na.cbs || 0, ibsTeste: na.ibs || 0 };
      antes.total = antes.pc + antes.icms + antes.ipi;
      // o que chega embutido no custo (comércio) e o que é destacado nesta venda
      // no comércio, o ICMS-ST chegou pago pela indústria; na venda da própria indústria ele é retido e destacado
      antes.embutido = a.comercio ? a.ipiV + a.monoV + (a.st ? a.icms : 0) : 0;
      let depois = { cbs, ibs, is, icms: icmsD }, preco = Ad + icmsD + cbs + ibs, simples = null;
      let embD = null;
      if (a.sn) {
        // Simples: em 2026 não há CBS/IBS de teste. Depois, compara CBS e IBS dentro do DAS com o regime regular (por fora).
        // Dentro do DAS, a CBS e o IBS que o fornecedor cobrou ficam no custo (sem crédito); por fora, viram crédito,
        // e o total da cadeia é a CBS/IBS da calculadora oficial sobre o valor sem tributos.
        antes.cbsTeste = 0; antes.ibsTeste = 0;
        antes.embutido = a.ipiCadeia + a.monoV + (a.st ? a.icmsSt : 0) + a.icmsUp + a.pcUp;
        const ps = partesSimplesNoAno(a.sn, d);
        const tc = (aliquotas.cbs || 0) / 100, ti = ((aliquotas.ibsEstadual || 0) + (aliquotas.ibsMunicipal || 0)) / 100;
        const baseUp = a.Fsem + is;
        const cbsUp = tc * baseUp, ibsUp = ti * baseUp;
        const icmsUp2 = a.icmsUp > 0 && i2 < 1 ? i2 * baseUp / (1 - i2) : 0;
        const icmsSt = a.icmsFora ? icmsD : 0; // ICMS-ST, ou ICMS/ISS pago fora do DAS acima do sublimite
        const icmsStEmb = a.st ? icmsSt : 0;
        const ibsRegular = a.sn.sublimite ? ibs : 0; // acima do sublimite o IBS é do regime regular
        const Pd = (a.L + is + icmsUp2 + cbsUp + ibsUp + icmsSt + ibsRegular) / (1 - (ps.cbs + ps.ibs + (a.icmsFora ? 0 : ps.icms)));
        const dentro = { cbs: ps.cbs * Pd + cbsUp, ibs: ps.ibs * Pd + ibsUp + ibsRegular, icms: (a.icmsFora ? icmsSt : ps.icms * Pd) + icmsUp2,
          preco: Pd, credito: (ps.cbs + ps.ibs) * Pd + ibsRegular, embutido: is + icmsStEmb + icmsUp2 + cbsUp + ibsUp };
        const Pf = (a.L + is + cbs + ibs + icmsUp2 + icmsSt) / (1 - (a.icmsFora ? 0 : ps.icms));
        const fora = { cbs, ibs, icms: (a.icmsFora ? icmsSt : ps.icms * Pf) + icmsUp2, preco: Pf, credito: cbs + ibs, embutido: is + icmsStEmb + icmsUp2 };
        simples = { dentro, fora };
        const e = a.sn.opcao === "fora" ? fora : dentro;
        depois = { cbs: e.cbs, ibs: e.ibs, is, icms: e.icms };
        preco = e.preco; embD = e.embutido;
      }
      depois.total = depois.cbs + depois.ibs + is + depois.icms;
      depois.embutido = embD ?? (a.comercio ? is + (a.st ? depois.icms : 0) : 0);
      return { n: k + 1, it, P: a.P, L: a.L, servico: a.servico, comercio: a.comercio, st: a.st && a.comercio, pcEmb: a.comercio && a.monoV > 0.004, antes, depois,
        preco, simples, erro: [...(na.erros || []), ...(nd.erros || [])][0] };
    });
    estado.ultimoAntesDepois = itens; // usado também pelo teste de tela
    renderizarResultadoAntesDepois(itens, d, fator, cbsNaBaseIcms);
    st.textContent = itens.some((x) => x.erro) ? "Há itens com erro: veja a tabela." : "";
    if (itens.some((x) => x.erro)) st.className = "calc-status erro";
  } catch (e) {
    st.className = "calc-status erro"; st.textContent = e.message;
  } finally {
    trabalhando(st, false);
    $("#btn-antesdepois").disabled = false;
  }
}

/** Resumo das hipóteses usadas, para quem lê o resultado impresso ou pelo link. */
function premissasAntesDepois(d, itens) {
  const aliq = aliquotasDoLado("ad");
  const uf = $("#op-uf").value, mun = $("#op-mun").selectedOptions[0]?.textContent || "";
  const ajustados = itens.filter((x) => Object.keys(x.it).some((k) => k.startsWith("ad_"))).length;
  const em = emitente();
  const regime = ehSimplesAd()
    ? `Simples Nacional, receita de ${brl(em.rbt12)} nos últimos 12 meses (${nFaixa(faixaSN(em.rbt12))}), ${[itens.some((x) => !x.servico) ? `produtos no ${parametrosSimples(false).nome}` : "", itens.some((x) => x.servico) ? `serviços no ${parametrosSimples(true).nome}` : ""].filter(Boolean).join(" e ")}, CBS e IBS ${em.opcao === "fora" ? "por fora (regime regular)" : "dentro do DAS"} de 2027 em diante; compras de ${pct(num($("#ad-fabrica").value) ?? 60, 0)} do preço, de fornecedores do lucro real`
    : `PIS/Cofins ${em.regime === "presumido" ? `cumulativo (lucro presumido), ${pct(PARAMETROS.pisCofins.lucro_presumido)}` : `não cumulativo (lucro real), ${pct(PARAMETROS.pisCofins.lucro_real)}`}`;
  return `<div class="premissas"><h3>Premissas deste cálculo</h3><ul>
    <li>Local: ${esc(mun)} / ${esc(uf)}. Hoje: regras de 2026 (${fmtData(dataAntes())}). Depois: ${fmtData(d)}, CBS de ${pct(aliq.cbs ?? 0, 2)} e IBS de ${pct((aliq.ibsEstadual ?? 0) + (aliq.ibsMunicipal ?? 0), 2)}.</li>
    <li>Quem vende: ${vendeComercio() ? `comércio, com preço de fábrica de ${pct(num($("#ad-fabrica").value) ?? 60, 0)} do preço` : "indústria ou importador"}. ${esc(regime)}.</li>
    <li>ICMS padrão de ${pct(num($("#ad-icms").value) ?? 0, 2)} e ISS de ${pct(num($("#ad-iss").value) ?? 0, 2)}; de 2027 em diante, CBS e IBS ${$("#ad-icms-base").value === "dentro" ? "dentro" : "fora"} da base do ICMS. ${ajustados ? `${ajustados} ${ajustados === 1 ? "item com alíquotas ajustadas" : "itens com alíquotas ajustadas"} à mão.` : "Todos os itens com os padrões."}</li>
    <li>Preço estimado com repasse integral das mudanças de tributo; margens e custos não mudam.</li></ul></div>`;
}

/** Simples Nacional: compara CBS e IBS dentro do DAS com o regime regular (por fora), inclusive para o cliente empresa. */
function blocoSimples(ok, d) {
  const its = ok.filter((x) => x.simples);
  if (!its.length) return "";
  const s = (lado, k) => its.reduce((a, x) => a + x.simples[lado][k], 0);
  const op = { dentro: {}, fora: {} };
  for (const lado of ["dentro", "fora"]) {
    for (const k of ["cbs", "ibs", "icms", "preco", "credito"]) op[lado][k] = s(lado, k);
    op[lado].liquido = op[lado].preco - op[lado].credito;
  }
  const escolhida = emitente().opcao;
  const sn = parametrosSimples(!ok.some((x) => !x.servico)); // anexo dos produtos (ou dos serviços, se só houver serviços)
  const partesAno = partesSimplesNoAno(sn, d); // CBS e IBS no DAS na data escolhida
  const col = (lado, k) => `<td class="n${lado === escolhida ? " forte" : ""}">${brl(op[lado][k])}</td>`;
  const linha = (rot, k) => `<tr><td>${rot}</td>${col("dentro", k)}${col("fora", k)}</tr>`;
  const melhorCliente = op.fora.liquido < op.dentro.liquido - 0.005 ? "fora" : "dentro";
  return `<div class="simples-ad">
      <h3>Simples Nacional: CBS e IBS dentro ou fora do DAS (${fmtData(d)})</h3>
      <div class="tabela-rolagem"><table>
        <thead><tr><th></th><th class="n${escolhida === "dentro" ? " forte" : ""}">Dentro do DAS</th><th class="n${escolhida === "fora" ? " forte" : ""}">Por fora (regime regular)</th></tr></thead>
        <tbody>
          ${linha("CBS", "cbs")}${linha("IBS", "ibs")}${linha("ICMS/ISS (no DAS e embutido no custo)", "icms")}
          ${linha("Preço estimado", "preco")}
          ${linha("Crédito que um cliente empresa do regime regular aproveita", "credito")}
          ${linha("Custo para esse cliente, descontado o crédito", "liquido")}
        </tbody></table></div>
      <p class="nota">Dentro do DAS, a nota informa ao cliente só a parte de CBS e IBS paga na guia (aqui, ${pct(100 * (partesAno.cbs + partesAno.ibs), 2)} da venda, no ${esc(sn.nome.replace(/ —.*/, ""))}) e é esse o crédito dele.
        Por fora, o crédito é a CBS e o IBS cheios, e você também passa a aproveitar como crédito a CBS e o IBS que o seu fornecedor cobrou (dentro do DAS, eles ficam no seu custo).
        Para o consumidor final, que não usa crédito, o que importa é o preço. Para um cliente empresa, <strong>${melhorCliente === "fora" ? "comprar de quem recolhe por fora sai mais barato" : "a diferença de custo é pequena ou favorece o DAS"}</strong> neste cenário.
        A conta supõe fornecedores do lucro real e compras de ${pct(num($("#ad-fabrica").value) ?? 60, 0)} do preço. Recolher por fora exige apuração própria de CBS e IBS, e a opção é feita por semestre, no prazo do Comitê Gestor do Simples. Converse com o seu contador.</p>
    </div>`;
}

/** Quadros e tabela do resultado do Antes e depois: totais, preço estimado, o que migra e o que fica. */
function renderizarResultadoAntesDepois(itens, d, fator, cbsNaBaseIcms) {
  const ok = itens.filter((x) => !x.erro);
  const soma = (f) => ok.reduce((a, x) => a + f(x), 0);
  const T = {
    P: soma((x) => x.P), L: soma((x) => x.L), preco: soma((x) => x.preco),
    pc: soma((x) => x.antes.pc), icmsA: soma((x) => x.antes.icms), ipi: soma((x) => x.antes.ipi), antes: soma((x) => x.antes.total),
    embA: soma((x) => x.antes.embutido), embD: soma((x) => x.depois.embutido),
    cbsT: soma((x) => x.antes.cbsTeste), ibsT: soma((x) => x.antes.ibsTeste),
    cbs: soma((x) => x.depois.cbs), ibs: soma((x) => x.depois.ibs), is: soma((x) => x.depois.is), icmsD: soma((x) => x.depois.icms), depois: soma((x) => x.depois.total),
  };
  const temServ = ok.some((x) => x.servico), temProd = ok.some((x) => !x.servico);
  const rotIcms = temServ && temProd ? "ICMS/ISS" : temServ ? "ISS" : "ICMS";
  const varPct = T.P ? (T.preco / T.P - 1) * 100 : 0;
  const sinal = (v) => (v > 0.004 ? "+" : "");
  const anoD = anoDe(d);
  const comercio = ok.some((x) => x.comercio);
  // diferença de migração; menos de 2 centavos é arredondamento
  const dif = (a, b) => (Math.abs(b - a) < 0.02 ? `<span>(sem mudança)</span>` : `<span class="${b > a ? "mais" : "menos"}">(${sinal(b - a)}${brl(b - a)})</span>`);
  // valor embutido no custo aparece em itálico
  const v = (valor, emb) => `<td class="n${emb && valor > 0.004 ? " emb" : ""}">${brl(valor)}</td>`;

  const segs = (lista, totalBarra) => lista.filter(([, val]) => val > 0.004).map(([cls, val, rot]) =>
    `<span class="seg ${cls}" style="width:${(val / totalBarra) * 100}%" title="${esc(rot)}: ${brl(val)}"></span>`).join("");
  const maxBarra = Math.max(T.P, T.preco);
  const barra = (rot, valor, lista) => `<div class="comp-linha"><span class="comp-rot">${rot}</span>
      <div class="comp-barra" style="width:${(valor / maxBarra) * 100}%">${segs(lista, valor)}</div><span class="comp-val">${brl(valor)}</span></div>`;

  const linhas = itens.map((x) => x.erro
    ? `<tr><td>${x.n}</td><td>${esc(x.it.descricao || x.it.codigo)}</td><td colspan="12" class="erro-item">${esc(x.erro.code || "")} ${esc(x.erro.title || "")}: ${esc(x.erro.detail || "")}</td></tr>`
    : `<tr><td>${x.n}</td><td>${esc(x.it.descricao || x.it.codigo)}</td><td class="n">${brl(x.P)}</td>
      ${v(x.antes.pc, x.pcEmb)}${v(x.antes.icms, x.st)}${v(x.antes.ipi, x.comercio)}<td class="n forte">${brl(x.antes.total)}</td>
      ${v(x.depois.cbs)}${v(x.depois.ibs)}${v(x.depois.is, x.comercio)}${v(x.depois.icms, x.st)}<td class="n forte">${brl(x.depois.total)}</td>
      <td class="n">${brl(x.preco)}</td><td class="n ${x.preco > x.P + 0.004 ? "mais" : x.preco < x.P - 0.004 ? "menos" : ""}">${sinal(x.preco - x.P)}${pct((x.preco / x.P - 1) * 100, 1)}</td></tr>`).join("");

  $("#ad-resultado").innerHTML = `
    <div class="cmp-cards">
      <div class="cmp-card"><h3>Hoje (regras de 2026)</h3><div class="valor">${brl(T.antes)}</div>
        <div class="det">${pct(T.P ? T.antes / T.P * 100 : 0, 1)} do preço · PIS/Cofins ${brl(T.pc)} · ${rotIcms} ${brl(T.icmsA)} · IPI ${brl(T.ipi)}<br>
        CBS/IBS de teste destacados: ${brl(T.cbsT + T.ibsT)} (compensados, fora do preço)</div></div>
      <div class="cmp-card"><h3>Depois (${fmtData(d)})</h3><div class="valor">${brl(T.depois)}</div>
        <div class="det">${pct(T.preco ? T.depois / T.preco * 100 : 0, 1)} do preço · CBS ${brl(T.cbs)} · IBS ${brl(T.ibs)} · IS ${brl(T.is)} · ${rotIcms} ${brl(T.icmsD)}</div></div>
      <div class="cmp-card"><h3>Preço estimado</h3><div class="valor ${varPct > 0.05 ? "mais" : varPct < -0.05 ? "menos" : ""}">${brl(T.preco)}</div>
        <div class="det">hoje ${brl(T.P)} · ${sinal(varPct)}${pct(varPct, 1)} com repasse integral</div></div>
    </div>

    <div class="carga-consumo">
      <h3>Tributos sobre o consumo do produto</h3>
      <table><thead><tr><th></th><th class="n">Destacado nesta venda</th><th class="n">Embutido no custo</th><th class="n">Total</th><th class="n">% do preço</th></tr></thead>
        <tbody>
          <tr><td>Hoje</td><td class="n">${brl(T.antes - T.embA)}</td><td class="n">${brl(T.embA)}</td><td class="n forte">${brl(T.antes)}</td><td class="n">${pct(T.P ? T.antes / T.P * 100 : 0, 1)}</td></tr>
          <tr><td>Depois</td><td class="n">${brl(T.depois - T.embD)}</td><td class="n">${brl(T.embD)}</td><td class="n forte">${brl(T.depois)}</td><td class="n">${pct(T.preco ? T.depois / T.preco * 100 : 0, 1)}</td></tr>
        </tbody></table>
      <p class="nota">${comercio ? "Embutido no custo: IPI, Imposto Seletivo e PIS/Cofins monofásico pagos pela indústria, e ICMS por substituição tributária. " : ""}Não entram: tributos sobre a renda e a folha das empresas da cadeia, resíduos de etapas sem crédito, DIFAL pago pelo comprador e tributos de importação.</p>
    </div>

    <div class="migracao">
      <div class="mig"><h3>Migra</h3>
        <p><strong>PIS/Cofins</strong> ${brl(T.pc)} → <strong>CBS</strong> ${brl(T.cbs)} ${dif(T.pc, T.cbs)}</p>
        <p><strong>IPI</strong> ${brl(T.ipi)} → <strong>Imposto Seletivo</strong> ${brl(T.is)} ${dif(T.ipi, T.is)} · nos demais produtos o IPI é zerado</p>
        <p><strong>IBS</strong> ${brl(T.ibs)}: ${anoD <= 2028 ? "ainda simbólico (0,1%)" : "cresce enquanto o ICMS/ISS cai"}</p></div>
      <div class="mig"><h3>Fica</h3>
        <p><strong>${rotIcms}</strong> ${brl(T.icmsA)} → ${brl(T.icmsD)}: ${fator === 1 ? "a alíquota continua a mesma até 2028" : fator === 0 ? "extinto em 2033" : `alíquota a ${pct(fator * 100, 0)} da atual em ${anoD}`}</p>
        <p class="nota">${fator === 1 ? "O valor muda mesmo com a alíquota igual porque o PIS/Cofins sai do preço, e o ICMS/ISS é calculado sobre ele. " : ""}${cbsNaBaseIcms ? "Cenário com CBS e IBS dentro da base do ICMS. " : "Cenário com CBS e IBS fora da base do ICMS, como em 2026. "}O ICMS e o ISS só começam a cair em 2029 e deixam de existir em 2033.</p></div>
    </div>

    ${blocoSimples(ok, d)}
    ${premissasAntesDepois(d, itens)}

    <h3 class="sub-ad">Composição do preço</h3>
    <div class="composicao">
      ${barra("Hoje", T.P, [["s-liq", T.L, "Valor sem tributos"], ["s-pc", T.pc, "PIS/Cofins"], ["s-ipi", T.ipi, "IPI"], ["s-icms", T.icmsA, rotIcms]])}
      ${barra("Depois", T.preco, [["s-liq", T.L, "Valor sem tributos"], ["s-is", T.is, "Imposto Seletivo"], ["s-icms", T.icmsD, rotIcms], ["s-cbs", T.cbs, "CBS"], ["s-ibs", T.ibs, "IBS"]])}
      <p class="legenda-comp"><span class="seg s-liq"></span>Valor sem tributos <span class="seg s-pc"></span>PIS/Cofins <span class="seg s-ipi"></span>IPI
        <span class="seg s-icms"></span>${rotIcms} <span class="seg s-cbs"></span>CBS <span class="seg s-ibs"></span>IBS <span class="seg s-is"></span>Imposto Seletivo</p>
    </div>

    <h3 class="sub-ad">Por item</h3>
    <div class="tabela-rolagem"><table class="tab-ad"><thead>
      <tr><th colspan="3"></th><th colspan="4" class="grupo">Hoje</th><th colspan="5" class="grupo">Depois (${fmtData(d)})</th><th colspan="2"></th></tr>
      <tr><th>#</th><th>Item</th><th class="n">Preço hoje</th><th class="n">PIS/Cofins</th><th class="n">${rotIcms}</th><th class="n">IPI</th><th class="n">Total</th>
        <th class="n">CBS</th><th class="n">IBS</th><th class="n">IS</th><th class="n">${rotIcms}</th><th class="n">Total</th><th class="n">Preço estimado</th><th class="n">Variação</th></tr></thead>
      <tbody>${linhas}</tbody>
      <tfoot><tr><td></td><td>Total</td><td class="n">${brl(T.P)}</td><td class="n">${brl(T.pc)}</td><td class="n">${brl(T.icmsA)}</td><td class="n">${brl(T.ipi)}</td><td class="n">${brl(T.antes)}</td>
        <td class="n">${brl(T.cbs)}</td><td class="n">${brl(T.ibs)}</td><td class="n">${brl(T.is)}</td><td class="n">${brl(T.icmsD)}</td><td class="n">${brl(T.depois)}</td>
        <td class="n">${brl(T.preco)}</td><td class="n">${sinal(varPct)}${pct(varPct, 1)}</td></tr></tfoot></table></div>
    <p class="nota">Valores em <em>itálico</em> chegam embutidos no custo: não são destacados nesta venda, mas fazem parte do preço.</p>`;
}
