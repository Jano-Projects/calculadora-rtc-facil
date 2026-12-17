/* Calculadora RTC Fácil — de onde sai e para onde vai.
 * Os tributos antigos e os novos olham para lugares diferentes:
 *   - ICMS: estado de ORIGEM, com alíquota própria nas vendas para outro estado, e diferença (DIFAL) para o estado de
 *     destino quando quem compra é consumidor final;
 *   - ISS: em regra, o MUNICÍPIO de quem presta o serviço (LC 116/2003, art. 3º, com exceções);
 *   - IBS: estado e município de DESTINO, sempre (LC 214/2025, arts. 11 e 15), cada um com a sua alíquota.
 * Aqui ficam a operação (origem, destino, quem compra), a alíquota de ICMS que ela tem em cada data e as alíquotas
 * próprias que a pessoa informou para um estado ou município. Os valores legais vêm de web/parametros.js. */
"use strict";

const SUL_SUDESTE = new Set(["PR", "RS", "SC", "MG", "RJ", "SP"]); // sem o ES, que a Resolução 22/1989 trata como destino de 7%

/** Alíquota geral do ICMS da UF na data, com as mudanças já sancionadas (ex.: MS, 19% desde 11/03/2027). */
function icmsModalEm(uf, data) {
  const m = PARAMETROS.icmsModal;
  let v = m.valores[uf] ?? m.padrao;
  for (const x of m.mudancas) if (x.uf === uf && data >= x.desde) v = x.valor;
  return v;
}
/** Fundo de pobreza cobrado sobre quase tudo no estado (RJ, AL). O que vale só para produtos listados não entra. */
const fcpGeral = (uf) => PARAMETROS.icmsModal.fcpGeral[uf] || 0;

/** Alíquota interestadual do ICMS: 4% importados (Res. Senado 13/2012); 7% do Sul/Sudeste para N, NE, CO e ES; 12% o resto (Res. 22/1989). */
function icmsInterestadual(origem, destino, importado) {
  if (importado) return 4;
  return SUL_SUDESTE.has(origem) && !SUL_SUDESTE.has(destino) ? 7 : 12;
}

/** Operação escolhida na tela. Sem origem informada, é a mesma do destino. */
function operacaoDaTela() {
  const ufD = $("#op-uf").value, munD = $("#op-mun").value;
  const ufO = $("#op-uf-orig").value || ufD, munO = $("#op-uf-orig").value ? $("#op-mun-orig").value : munD;
  return { ufO, munO, ufD, munD, cliente: $("#op-cliente").value, importado: $("#op-mercadoria").value === "importada" };
}
const nomeMun = (sel) => $(sel).selectedOptions[0]?.textContent || "";

/** ICMS da operação numa data, em fração do total da venda: { inter, p, interna, fcp, difal, total }.
 *  f = quanto do ICMS ainda existe no ano (1 até 2028; 0,9 em 2029 ... 0,6 em 2032; 0 em 2033).
 *  DIFAL (venda a consumidor final de outro estado; quem paga é o vendedor do regime regular):
 *    base única: total × (interna − interestadual);
 *    base dupla: total × (interna − interestadual) ÷ (1 − interna). É o mesmo que tirar o ICMS da origem e pôr o do destino "por dentro". */
function icmsDaOperacao(data, op = operacaoDaTela(), pInformado = null) {
  const f = fatorIcmsIss(anoDe(data)), inter = op.ufO !== op.ufD;
  if (!inter) {
    const p = pInformado ?? icmsModalEm(op.ufO, data), fcp = pInformado === null ? fcpGeral(op.ufO) : 0;
    return { inter, nominal: p, p: (p + fcp) / 100 * f, fcp, difal: 0, total: (p + fcp) / 100 * f };
  }
  const p = pInformado ?? icmsInterestadual(op.ufO, op.ufD, op.importado), interna = icmsModalEm(op.ufD, data), fcp = fcpGeral(op.ufD);
  const a = p / 100 * f, b = (interna + fcp) / 100 * f, dif = Math.max(0, b - a), dupla = PARAMETROS.difal.baseDupla.includes(op.ufD);
  const difal = op.cliente === "final" && !emiteSimples() ? (dupla ? dif / (1 - b) : dif) : 0;
  // compra para uso, consumo ou ativo: o DIFAL é do comprador, fora da nota, em regra com base dupla (LC 87/96, art. 13, IX)
  const difalComprador = op.cliente === "uso" ? dif / (1 - b) : 0;
  return { inter, nominal: p, p: a, interna, fcp, dupla, difal, difalComprador, total: a + difal };
}

/** Padrões que dependem da operação: ICMS da aba Antes e depois, CBS/IBS na base dele e ISS do município. Só trocam
 *  quando a operação muda, para não apagar o que a pessoa ajustou. */
function padroesDaUf() {
  const op = operacaoDaTela(), chave = [op.ufO, op.ufD, op.cliente, op.importado, emiteSimples()].join("|");
  const i = $("#ad-icms");
  if (i.dataset.op !== chave) {
    const x = icmsDaOperacao(dataAntes(), op);
    i.value = arred2(x.inter ? x.total * 100 : x.nominal);
    i.dataset.op = chave; i.dataset.auto = i.value;
  }
  const b = $("#ad-icms-base");
  if (b.dataset.uf !== op.ufO) { b.value = ufIncluiNaBase(op.ufO) ? "dentro" : "fora"; b.dataset.uf = op.ufO; }
  const iss = $("#ad-iss"), mun = municipioDoIss(op);
  if (iss.dataset.mun !== mun) { iss.value = locaisSalvos().iss[mun] ?? 5; iss.dataset.mun = mun; }
  $("#ad-uf").textContent = op.ufO === op.ufD ? op.ufO : `${op.ufO} → ${op.ufD}${op.cliente === "final" && !emiteSimples() ? ", com DIFAL" : ""}`;
  $("#ad-iss-mun").textContent = mun === op.munD ? nomeMun("#op-mun") : nomeMun("#op-mun-orig");
}
/** O ICMS padrão está como a tela calculou (e não mudado à mão)? */
const icmsAutomatico = () => $("#ad-icms").value === $("#ad-icms").dataset.auto;
/** Município que cobra o ISS: o do prestador ou, nas exceções da LC 116, art. 3º, o da prestação. */
const municipioDoIss = (op = operacaoDaTela()) => ($("#ad-iss-local").value === "prestacao" ? op.munD : op.munO);

/** Quanto o ICMS do item muda entre "hoje" e a data, pelo calendário da reforma e pelas leis estaduais já sancionadas. */
function fatorDoIcms(it, data) {
  const f = fatorIcmsIss(anoDe(data));
  if (it.tipo === "nbs" || (it.ad_icms !== undefined && it.ad_icms !== "") || !icmsAutomatico()) return f;
  const a = icmsDaOperacao(dataAntes()).total;
  return a > 0 ? icmsDaOperacao(data).total / a : f;
}

/* ====================================================================== alíquotas próprias de estados e municípios */
/* Não existe tabela nacional de ISS por município nem, ainda, leis de IBS de cada ente. O que a pessoa informa para um
 * local fica guardado neste navegador e volta sozinho quando o mesmo local é escolhido. */
const CHAVE_LOCAIS = "calc-rtc-locais";
function locaisSalvos() {
  try { const l = JSON.parse(localStorage.getItem(CHAVE_LOCAIS) || "{}"); return { iss: l.iss || {}, ibsUf: l.ibsUf || {}, ibsMun: l.ibsMun || {} }; }
  catch { return { iss: {}, ibsUf: {}, ibsMun: {} }; }
}
/** Guarda (ou apaga, com vazio) a alíquota de um local: tipo iss, ibsUf ou ibsMun; chave = município ou "local|ano". */
function salvarLocal(tipo, chave, valor) {
  const l = locaisSalvos();
  if (valor === "" || valor === null || num(valor) === null) delete l[tipo][chave]; else l[tipo][chave] = num(valor);
  try { localStorage.setItem(CHAVE_LOCAIS, JSON.stringify(l)); } catch { /* sem armazenamento: vale só agora */ }
}
/** IBS próprio informado para o estado e o município num ano (só de 2029 em diante: antes, a Constituição fixa 0,05% + 0,05%). */
function ibsProprio(uf, mun, ano) {
  const l = locaisSalvos();
  return ano < 2029 ? {} : { ibsEstadual: l.ibsUf[`${uf}|${ano}`], ibsMunicipal: l.ibsMun[`${mun}|${ano}`] };
}

/** Estimativa do IBS de 2029 em diante: alíquota cheia estimada × 10% a 40% (2029 a 2032) ou inteira (2033). */
function ibsEstimado(ano) {
  if (ano < 2029) return null;
  const e = PARAMETROS.ibsEstimativa, parte = ano >= 2033 ? 1 : (ano - 2028) / 10, total = e.total * parte;
  const est = Math.round(total * e.parteEstadual * 1e2) / 1e2;
  return { ibsEstadual: est, ibsMunicipal: Math.round((total - est) * 1e2) / 1e2 };
}

/* ====================================================================== painel "De onde sai e para onde vai" */
/** Frase com o que cada tributo faz nesta operação, e o que conferir. */
function renderizarOperacao() {
  const op = operacaoDaTela(), d = dataOp(), ano = anoDe(d), x = icmsDaOperacao(d, op), inter = x.inter, p = (v) => pct(v, v % 1 ? 1 : 0);
  if (!op.ufD) return;
  $("#op-mun-orig-caixa").hidden = !$("#op-uf-orig").value;
  $("#op-icms-campos").hidden = !inter || (estado.itens.length > 0 && estado.itens.every((i) => i.tipo === "nbs"));
  const destino = `${nomeMun("#op-mun")}/${op.ufD}`, origem = $("#op-uf-orig").value ? `${nomeMun("#op-mun-orig")}/${op.ufO}` : destino;
  const l = [];
  const soServicos = estado.itens.length > 0 && estado.itens.every((i) => i.tipo === "nbs");
  if (fatorIcmsIss(ano) === 0) l.push(`<strong>ICMS e ISS:</strong> extintos em ${ano}. A origem deixa de importar.`);
  else if (soServicos) { /* só serviços: não há ICMS a explicar */ }
  else if (emiteSimples()) l.push(`<strong>ICMS:</strong> dentro do DAS.${inter && op.cliente === "final" ? " O Simples não recolhe DIFAL na venda a consumidor final (STF, ADI 5464)." : ""}`);
  else if (!inter) {
    const m = PARAMETROS.icmsModal.mudancas.find((y) => y.uf === op.ufO && d < y.desde);
    l.push(`<strong>ICMS:</strong> venda dentro de ${op.ufO}, alíquota geral de ${p(x.nominal)}${x.fcp ? ` + ${p(x.fcp)} de fundo de pobreza` : ""}.${m ? ` Sobe para ${p(m.valor)} em ${fmtData(m.desde)}.` : ""}`);
  } else {
    const dif = `${p(x.interna)}${x.fcp ? ` + ${p(x.fcp)} de fundo` : ""} − ${p(x.nominal)}`;
    l.push(`<strong>ICMS:</strong> ${p(x.nominal)} para ${op.ufO} (interestadual).` + (op.cliente === "final"
      ? ` <strong>DIFAL</strong> para ${op.ufD}: ${dif}, base ${x.dupla ? "dupla" : "única"}, pago por quem vende.${PARAMETROS.difal.divergem.includes(op.ufD) ? ` <em>As fontes divergem sobre a base usada em ${op.ufD}: confirme com o fiscal.</em>` : ""}`
      : op.cliente === "uso" ? ` O comprador recolhe o DIFAL (${dif}) para ${op.ufD}, fora desta nota.` : " Sem DIFAL: a mercadoria vai ser revendida ou industrializada."));
  }
  if (ano < 2033 && fatorIcmsIss(ano) && fatorIcmsIss(ano) < 1) l.push(`Em ${ano}, ICMS e ISS valem ${pct(fatorIcmsIss(ano) * 100, 0)} da alíquota.`);
  if (estado.itens.some((i) => i.tipo === "nbs") && fatorIcmsIss(ano) && !emiteSimples())
    l.push(`<strong>ISS</strong> dos serviços: ${pct(num($("#ad-iss").value) ?? 5, 2)} para ${esc(municipioDoIss(op) === op.munD ? destino : origem)}, ${$("#ad-iss-local").value === "prestacao" ? "onde o serviço é prestado" : "o município de quem presta (regra geral)"}.${locaisSalvos().iss[municipioDoIss(op)] === undefined ? " Confirme a alíquota desse município." : ""}`);
  l.push(`<strong>IBS:</strong> ${ano < 2026 ? "ainda não existe." : `vai para o destino, ${esc(destino)}${op.munO !== op.munD ? `, e não para ${esc(origem)}` : ""}. `
    + (ano === 2026 ? "Em 2026, alíquota de teste igual no país todo." : ano < 2029 ? "Até 2028, 0,05% + 0,05% em qualquer lugar." : "De 2029 em diante, cada estado e município pode ter a sua alíquota; sem lei própria, vale a de referência do Senado.")}`);
  $("#op-resumo").innerHTML = l.map((t) => `<li>${t}</li>`).join("");
  renderizarProprias(op, ano);
}

/** Campos das alíquotas próprias do local escolhido. */
function renderizarProprias(op, ano) {
  const sel = $("#op-prop-ano"), a = Number(sel.value) || 2029;
  if (!sel.options.length) sel.innerHTML = [2029, 2030, 2031, 2032, 2033].map((y) => `<option>${y}</option>`).join("");
  if (ano >= 2029 && ano <= 2033 && sel.dataset.ano !== String(ano)) { sel.value = ano; sel.dataset.ano = ano; }
  const y = Number(sel.value) || a, l = locaisSalvos(), e = ibsEstimado(y);
  $("#op-prop-uf-rot").textContent = `IBS de ${op.ufD} %`;
  $("#op-prop-mun-rot").textContent = `IBS de ${nomeMun("#op-mun")} %`;
  $("#op-prop-iss-rot").textContent = `ISS de ${municipioDoIss(op) === op.munD ? nomeMun("#op-mun") : nomeMun("#op-mun-orig")} %`;
  $("#op-prop-uf").value = l.ibsUf[`${op.ufD}|${y}`] ?? ""; $("#op-prop-uf").placeholder = `${e.ibsEstadual} (estimativa)`;
  $("#op-prop-mun").value = l.ibsMun[`${op.munD}|${y}`] ?? ""; $("#op-prop-mun").placeholder = `${e.ibsMunicipal} (estimativa)`;
  $("#op-prop-iss").value = l.iss[municipioDoIss(op)] ?? "";
}

/** Depois de mudar origem, destino ou quem compra: refaz padrões, textos e alíquotas. */
async function aoMudarOperacao(recarregar = true) {
  padroesDaUf();
  renderizarOperacao();
  for (const k of Object.keys(refAliqCmp)) delete refAliqCmp[k];
  if (recarregar) await preencherAliquotasReferencia(true);
  salvar();
}
/** Define a origem da operação (na abertura da tela, de um link ou de uma NF-e). */
async function definirOrigem(uf, mun) {
  $("#op-uf-orig").value = uf || "";
  if (uf) await carregarMunicipios(uf, mun, "#op-mun-orig");
}

/* ====================================================================== linha do tempo, 2026 a 2033 */
/** Calcula a nota da tela em 1º de julho de cada ano da transição, com as alíquotas fixadas, próprias ou estimadas. */
async function calcularLinhaDoTempo() {
  const st = $("#cmp-status");
  if (!estado.itens.length) { st.className = "calc-status erro"; st.textContent = "A nota está vazia. Adicione itens na aba Calcular nota."; return; }
  st.className = "calc-status"; st.textContent = "Calculando os oito anos..."; trabalhando(st, true);
  $("#btn-linha-tempo").disabled = true;
  try {
    const anos = [];
    for (let ano = 2026; ano <= 2033; ano++) {
      const d = `${ano}-07-01`;
      const ref = precisaAliquotas(d) ? await aliquotasReferencia(d, $("#op-uf").value, $("#op-mun").value) : null;
      const { erros, resultado } = await calcularNota(d, { aliquotas: ref });
      if (erros.length) throw new Error(`Em ${ano}: ${erros[0]}`);
      if (resultado.comErro) throw new Error(`Em ${ano}, a calculadora oficial recusou um item. Calcule a nota nessa data para ver o motivo.`);
      const t = resultado.das ? tributosDoSimples(d, resultado) : await somarTributos(d, resultado);
      t.ano = ano; t.ref = ref;
      t.estimado = !!ref && (ref.estimadas.some((k) => k !== "cbs") && ano >= 2029 || ref.estimadas.includes("cbs") && !referenciaCbs(ano).fixada);
      anos.push(t);
    }
    estado.linhaDoTempo = anos;
    $("#cmp-linha-tempo").innerHTML = quadroLinhaDoTempo(anos);
    st.textContent = "";
  } catch (e) { st.className = "calc-status erro"; st.textContent = e.message; }
  finally { trabalhando(st, false); $("#btn-linha-tempo").disabled = false; }
}

function quadroLinhaDoTempo(anos) {
  const op = operacaoDaTela(), simples = anos[0].simples;
  const col = [["pc", "PIS/Cofins"], ["ipi", "IPI"], ["icms", "ICMS"], ["difal", "DIFAL"], ["iss", "ISS"], ["st", "ICMS-ST"], ["cbs", "CBS"], ["ibs", "IBS"], ["is", "IS"]]
    .filter(([k]) => ["pc", "cbs", "ibs"].includes(k) || anos.some((t) => t[k] > 0.004));
  const max = Math.max(...anos.map((t) => t.total), 0.01);
  const barra = (t) => `<div class="barra-ano" title="antigos ${brl(t.antigos)}, novos ${brl(t.novos)}"><span class="s-icms" style="width:${t.antigos / max * 100}%"></span><span class="s-cbs" style="width:${t.novos / max * 100}%"></span></div>`;
  return `<section class="quadro-trib" id="linha-tempo"><h3>Ano a ano, de 2026 a 2033</h3>
    <p class="frase-trib">${op.ufO !== op.ufD ? `De ${esc(nomeMun("#op-mun-orig"))}/${op.ufO} para ${esc(nomeMun("#op-mun"))}/${op.ufD}.` : `Em ${esc(nomeMun("#op-mun"))}/${op.ufD}.`} ${simples ? "" : `Mesmo valor líquido em todos os anos: ${brl(anos[0].L)}.`}</p>
    <div class="tabela-rolagem"><table class="tab-trib tab-tempo"><thead><tr><th>Ano</th>${col.map(([, n]) => `<th class="n">${n}</th>`).join("")}<th class="n">Todos</th><th><span class="seg s-icms"></span> antigos <span class="seg s-cbs"></span> novos</th>${simples ? "" : `<th class="n">Total cobrado</th>`}</tr></thead>
    <tbody>${anos.map((t) => `<tr><td><strong>${t.ano}</strong>${t.estimado ? ` <span class="selo sim">estimativa</span>` : ""}</td>${col.map(([k]) => `<td class="n">${t[k] > 0.004 ? brl(t[k]) : "—"}${t.teste && (k === "cbs" || k === "ibs") && t[k] > 0.004 ? " <small>teste</small>" : ""}</td>`).join("")}
      <td class="n forte">${brl(t.total)}</td><td>${barra(t)}</td>${simples ? "" : `<td class="n">${brl(t.preco)}</td>`}</tr>`).join("")}</tbody></table></div>
    <p class="nota">Calculado em 1º de julho de cada ano. A CBS de 2028 em diante e o IBS de 2029 em diante ainda não foram fixados. O IBS usa ${pct(PARAMETROS.ibsEstimativa.total, 1)} como alíquota cheia (${esc(PARAMETROS.ibsEstimativa.fonte)}), em degraus de 10% ao ano, ou a alíquota própria que você informar em <em>De onde sai e para onde vai</em>. A lei manda calibrar as alíquotas para manter a arrecadação: os valores servem para ver a direção da mudança, não para formar preço.</p></section>`;
}
