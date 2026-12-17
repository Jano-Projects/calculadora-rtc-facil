/* Calculadora RTC Fácil — aba Consultar, arquivos e exportação (JSON, CSV, link) e a inicialização da tela.
 * Faz parte da tela: os arquivos web/*.js são carregados em ordem pelo index.html e dividem o mesmo escopo global
 * (sem build). Veja a ordem em web/index.html. */
"use strict";

/* ====================================================================== consultar */
async function buscarNcm() {
  const q = $("#busca-ncm").value.trim().toLowerCase();
  const ul = $("#res-ncm");
  if (q.length < 2) { ul.innerHTML = ""; return; }
  const d = dataOp();
  const lista = await listaNcm(d);
  const so = q.replace(/\D/g, "");
  const achados = lista.filter((n) => (so && so === q ? n.ncm.startsWith(so) : n.descricao.toLowerCase().includes(q))).slice(0, 60);
  const vinculos = (ncm) => {
    const v = classificacoesDoNcm(ncm, d);
    return v.length ? `<small>Vinculado a: ${v.map((x) => `<code>${esc(x.codigo)}</code> ${esc(classificacao(x.codigo).descricao)}`).join("; ")}</small>` : "";
  };
  ul.innerHTML = achados.length ? achados.map((n) => `<li><code>${esc(n.ncm)}</code><span>${esc(semTags(n.descricao))}${vinculos(n.ncm)}<small data-ncm="${esc(n.ncm)}"></small></span>
    <button class="btn btn-sec btn-mini acao" data-add="${esc(n.ncm)}">Adicionar à nota</button></li>`).join("")
    : "<li>Nada encontrado. Tente outra palavra ou só os primeiros dígitos do código.</li>";
  if (anoDe(d) >= ANO_ALIQ_OBRIGATORIA) {
    for (const n of achados.slice(0, 15)) {
      detalheNcm(n.ncm, d).then((det) => {
        const s = ul.querySelector(`small[data-ncm="${n.ncm}"]`);
        if (s && det?.tributadoPeloImpostoSeletivo) s.innerHTML = `<span class="tag-is">Paga Imposto Seletivo</span>`;
      });
    }
  }
}

/** Aba Ajuda: busca classificações tributárias pelo código ou pela descrição (até 120 resultados). */
function buscarClassificacao() {
  const q = $("#busca-class").value.trim().toLowerCase();
  const ul = $("#res-class");
  const achados = classificacoes.filter((c) => !q || c.codigo.includes(q) || c.descricao.toLowerCase().includes(q)).slice(0, 120);
  ul.innerHTML = achados.map((c) => `<li><code>${esc(c.codigo)}</code><span>${esc(c.descricao)}<small>CST ${esc(c.cst)} — ${esc(c.cstDescricao)}</small></span></li>`).join("")
    || "<li>Nenhuma classificação encontrada.</li>";
}

/* ====================================================================== arquivos e exportação */
function baixarArquivo(nome, conteudo, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = Object.assign(document.createElement("a"), { href: url, download: nome });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Planilha CSV para o Excel e o LibreOffice: separador ;, vírgula decimal, UTF-8 com BOM e todo campo entre aspas. */
const csvNum = (v) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? "" : String(arred2(Number(v))).replace(".", ","));
function baixarCsv(nome, linhas) {
  const csv = "\uFEFF" + linhas.map((l) => l.map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
  baixarArquivo(nome, csv, "text/csv;charset=utf-8");
}

/** Exporta o detalhamento do último cálculo em CSV: valor, base, redução, CBS, IBS e IS de cada item. */
function exportarCsv() {
  const c = estado.ultimoCalculo;
  if (!c?.resultado) return;
  const linhas = [["Item", "Descricao", "Codigo", "cClassTrib", "Valor", "Base CBS e IBS", "Reducao %", "CBS efetiva %", "CBS", "IBS", "IS", "Situacao"]];
  for (const i of c.resultado.itens) linhas.push([i.numero, i.descricao, i.codigo, i.cClassTrib, csvNum(i.valor), csvNum(i.vBC), csvNum(i.red), csvNum(i.pEfet),
    csvNum(i.cbs), csvNum(i.ibs), csvNum(i.is), (nomeEstado[i.estado] || [i.estado])[0]]);
  const t = c.resultado.tot;
  linhas.push(["", "TOTAL", "", "", csvNum(t.valor), "", "", "", csvNum(t.cbs), csvNum(t.ibs), csvNum(t.is), ""]);
  baixarCsv(`tributos-${c.data}.csv`, linhas);
}

/** Exporta a comparação de datas em CSV: base, CBS, IBS e IS de cada item nas duas datas e a diferença. */
function exportarComparacaoCsv() {
  const c = estado.ultimaComparacao;
  if (!c) { $("#cmp-status").className = "calc-status erro"; $("#cmp-status").textContent = "Compare as datas primeiro."; return; }
  const A = fmtData(c.a), B = fmtData(c.b);
  const linhas = [["Item", "Descricao", "Codigo", "cClassTrib", "Valor",
    `Base ${A}`, `CBS ${A}`, `IBS ${A}`, `IS ${A}`, `Base ${B}`, `CBS ${B}`, `IBS ${B}`, `IS ${B}`, "Diferenca nos tributos novos",
    `ICMS ou ISS ${A}`, `PIS/Cofins ${A}`, `IPI ${A}`, `ICMS ou ISS ${B}`, `PIS/Cofins ${B}`, `IPI ${B}`, "Diferenca em todos os tributos"]];
  // tributos antigos estimados de cada item; no Simples saem do DAS da nota inteira, e só o total tem valor
  const antigos = (t) => (t ? [csvNum(t.icms + t.difal + t.iss + t.st), csvNum(t.pc), csvNum(t.ipi)] : ["", "", ""]);
  const soma = (t) => t.icms + t.difal + t.iss + t.st + t.pc + t.ipi;
  const doItem = (t, n) => t.itens.find((x) => x?.numero === n);
  for (const ia of c.ra.itens) {
    const ib = c.rb.itens.find((x) => x.numero === ia.numero) || {};
    const ta = (ia.cbs || 0) + (ia.ibs || 0) + (ia.is || 0), tb = (ib.cbs || 0) + (ib.ibs || 0) + (ib.is || 0);
    linhas.push([ia.numero, ia.descricao, ia.codigo, ia.cClassTrib, csvNum(ia.valor),
      csvNum(ia.vBC), csvNum(ia.cbs), csvNum(ia.ibs), csvNum(ia.is), csvNum(ib.vBC), csvNum(ib.cbs), csvNum(ib.ibs), csvNum(ib.is), csvNum(tb - ta),
      ...antigos(doItem(c.ta, ia.numero)), ...antigos(doItem(c.tb, ia.numero)), (() => { const x = doItem(c.ta, ia.numero), y = doItem(c.tb, ia.numero);
        return x && y ? csvNum(soma(y) - soma(x) + (c.tb.teste ? 0 : tb) - (c.ta.teste ? 0 : ta)) : ""; })()]);
  }
  const ta = c.ra.tot, tb = c.rb.tot;
  linhas.push(["", "TOTAL", "", "", csvNum(ta.valor), "", csvNum(ta.cbs), csvNum(ta.ibs), csvNum(ta.is), "", csvNum(tb.cbs), csvNum(tb.ibs), csvNum(tb.is),
    csvNum((tb.cbs + tb.ibs + tb.is) - (ta.cbs + ta.ibs + ta.is)), ...antigos(c.ta), ...antigos(c.tb), csvNum(c.tb.total - c.ta.total)]);
  baixarCsv(`comparacao-${c.a}-${c.b}.csv`, linhas);
}

/** Exporta o "Antes e depois" em CSV: tributos de hoje e depois da reforma e o preço estimado de cada item. */
function exportarAntesDepoisCsv() {
  const itens = estado.ultimoAntesDepois;
  if (!itens) { $("#ad-status").className = "calc-status erro"; $("#ad-status").textContent = "Calcule o antes e depois primeiro."; return; }
  const linhas = [["Item", "Descricao", "Codigo", "Preco hoje", "PIS/Cofins hoje", "ICMS hoje", "IPI hoje", "Tributos hoje",
    "CBS depois", "IBS depois", "IS depois", "ICMS depois", "Tributos depois", "Preco estimado depois", "Erro"]];
  for (const x of itens) {
    linhas.push([x.n, x.it.descricao, x.it.codigo, csvNum(x.P), csvNum(x.antes.pc), csvNum(x.antes.icms), csvNum(x.antes.ipi), csvNum(x.antes.total),
      csvNum(x.depois.cbs), csvNum(x.depois.ibs), csvNum(x.depois.is), csvNum(x.depois.icms), csvNum(x.depois.total), csvNum(x.preco), x.erro?.detail || x.erro?.title || x.erro || ""]);
  }
  const soma = (f) => itens.reduce((a, x) => a + (x.erro ? 0 : f(x) || 0), 0);
  linhas.push(["", "TOTAL", "", csvNum(soma((x) => x.P)), csvNum(soma((x) => x.antes.pc)), csvNum(soma((x) => x.antes.icms)), csvNum(soma((x) => x.antes.ipi)),
    csvNum(soma((x) => x.antes.total)), csvNum(soma((x) => x.depois.cbs)), csvNum(soma((x) => x.depois.ibs)), csvNum(soma((x) => x.depois.is)),
    csvNum(soma((x) => x.depois.icms)), csvNum(soma((x) => x.depois.total)), csvNum(soma((x) => x.preco)), ""]);
  baixarCsv(`antes-e-depois-${$("#ad-data").value || "data"}.csv`, linhas);
}

/** Salva os itens da nota num arquivo JSON, para reabrir depois ou em outro computador. */
function exportarItens() {
  const dados = { formato: "calculadora-rtc-facil/itens@1", uf: $("#op-uf").value, municipio: $("#op-mun").value, data: dataOp(),
    emitente: emitente(), ufOrigem: $("#op-uf-orig").value, municipioOrigem: $("#op-mun-orig").value, cliente: $("#op-cliente").value, mercadoria: $("#op-mercadoria").value,
    itens: estado.itens.map(({ id, verOpcoes, ...resto }) => resto) };
  baixarArquivo("itens-nota.json", JSON.stringify(dados, null, 2), "application/json");
}

/** Abre itens de um JSON salvo por exportarItens(), de um JSON no formato da API oficial ou do XML de uma NF-e/NFC-e. */
async function importarItens(arquivo) {
  try {
    const conteudo = await arquivo.text();
    if (/^\s*</.test(conteudo)) { // XML de NF-e ou NFC-e
      if (await importarNfe(conteudo)) trocarAba("nfe");
      return;
    }
    const d = JSON.parse(conteudo);
    // aceita o formato desta ferramenta ou um JSON no formato da API oficial
    const itens = d.itens || [];
    estado.itens = itens.map((i) => i.cClassTrib && (i.ncm || i.nbs)
      ? novoItem({ tipo: i.nbs ? "nbs" : "ncm", codigo: i.ncm || i.nbs, cClassTrib: i.cClassTrib,
          valor: i.impostoSeletivo?.baseCalculo ?? i.baseCalculo ?? "", quantidade: i.quantidade ?? "", unidade: i.unidade || "UN",
          aliqIS: i.aliquotasNominais?.impostoSeletivo?.adValorem ?? "" })
      : novoItem(i));
    if (d.uf) { $("#op-uf").value = d.uf; await carregarMunicipios(d.uf, d.municipio); }
    if (d.emitente) aplicarEmitente(d.emitente);
    await definirOrigem(d.ufOrigem, d.municipioOrigem);
    if (d.cliente) $("#op-cliente").value = d.cliente;
    if (d.mercadoria) $("#op-mercadoria").value = d.mercadoria;
    if (d.data) $("#op-data").value = d.data;
    else if (d.dhFatoGerador) $("#op-data").value = d.dhFatoGerador.slice(0, 10);
    await aoMudarData();
  } catch (e) {
    alert("Não consegui ler o arquivo: " + e.message);
  }
}

/* ====================================================================== inicialização */
async function carregarExemplo(chave) {
  const ex = window.EXEMPLOS[chave];
  if (!ex) return;
  if (estado.itens.length && !confirm(`Substituir os ${estado.itens.length} itens atuais pelo exemplo "${ex.nome}"?`)) return;
  estado.itens = ex.itens.map(itemDeExemplo);
  if (ex.local) {
    $("#op-uf").value = ex.local.uf;
    await carregarMunicipios(ex.local.uf, ex.local.municipio);
    await definirOrigem("");
  }
  if (ex.emitente) aplicarEmitente(ex.emitente);
  padroesDaUf(); // antes do ISS do exemplo, que senão voltaria ao padrão do município
  if (ex.antesDepois?.iss !== undefined) $("#ad-iss").value = ex.antesDepois.iss;
  await aoMudarData();
}

/** Mostra a aba pedida e prepara o conteúdo dela com os itens atuais. */
function trocarAba(nome) {
  $$(".abas button").forEach((b) => b.setAttribute("aria-selected", b.dataset.aba === nome));
  $(`.abas button[data-aba="${nome}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  $$(".aba").forEach((s) => { s.hidden = s.id !== "aba-" + nome; });
  if (nome === "calcular") renderizarItens();
  if (nome === "consultar") { buscarClassificacao(); buscarNcm(); }
  if (nome === "comparar") renderizarPainelComparacao();
  if (nome === "antesdepois") renderizarAntesDepois();
  if (nome === "nfe") renderizarNfe();
}

/** Primeira carga, quando o motor fica pronto: UFs, municípios, relação NCM × classificação e dados salvos. */
async function iniciarApp() {
  const salvo = carregarSalvo();
  $("#op-data").value = salvo?.data || hoje();
  $("#cmp-a").value = salvo?.cmpA || hoje();
  $("#cmp-b").value = salvo?.cmpB || "2027-07-15";
  $("#ad-data").value = salvo?.adData || "2027-03-01";
  if (salvo?.adVendedor) $("#ad-vendedor").value = salvo.adVendedor;
  if (salvo?.adFabrica) $("#ad-fabrica").value = salvo.adFabrica;
  // até a 1.18 o padrão era sempre "fora"; só a escolha gravada com a UF (2.0 em diante) é restaurada
  if (salvo?.adIcmsBase && salvo.adIcmsBaseUf) { $("#ad-icms-base").value = salvo.adIcmsBase; $("#ad-icms-base").dataset.uf = salvo.adIcmsBaseUf; }
  // quem emite: versões até a 1.7 guardavam o regime só na aba Antes e depois (adRegime, snOpcao)
  const emSalvo = salvo?.emitente || (salvo?.adRegime ? {
    regime: salvo.adRegime === "simples" ? "simples" : salvo.adRegime === "3.65" ? "presumido" : "real", opcao: salvo.snOpcao || "dentro",
  } : null);
  aplicarEmitente(emSalvo);
  $("#sel-exemplo").innerHTML += Object.entries(window.EXEMPLOS).map(([k, e]) => `<option value="${k}">${esc(e.nome)}</option>`).join("");
  try {
    await carregarUfs();
    const uf = salvo?.uf || "SP";
    $("#op-uf").value = uf;
    await carregarMunicipios(uf, salvo?.mun || (uf === "SP" ? 3550308 : null));
    if (salvo?.cliente) $("#op-cliente").value = salvo.cliente;
    if (salvo?.mercadoria) $("#op-mercadoria").value = salvo.mercadoria;
    if (salvo?.issLocal) $("#ad-iss-local").value = salvo.issLocal;
    await definirOrigem(salvo?.ufOrig, salvo?.munOrig);
  } catch (e) {
    $("#calc-status").className = "calc-status erro";
    $("#calc-status").textContent = "Não consegui carregar as UFs: " + e.message;
  }
  if (salvo?.nfeRegra) estado.nfeRegra = salvo.nfeRegra;
  if (salvo?.nfe?.v === 3) estado.nfe = salvo.nfe; // notas guardadas por versões antigas não têm os campos novos: abra o XML de novo
  if (salvo?.itens?.length) {
    estado.itens = salvo.itens.map((i) => novoItem(i));
  }
  await carregarRelacao();
  await carregarAtividadesSN();
  await aoMudarData();
  listaNcm(dataOp()); // pré-carrega a lista de NCM para o autocompletar
}

/** Liga os botões e campos da página às funções acima. */
function ligarEventos() {
  $$(".abas button").forEach((b) => b.addEventListener("click", () => trocarAba(b.dataset.aba)));
  $("#chip-versao").addEventListener("click", () => trocarAba("ajuda"));
  $("#btn-zerar").addEventListener("click", () => {
    const n = estado.itens.length;
    $("#zerar-qtd").textContent = n === 1 ? "1 item" : `${n} itens`;
    $("#zerar-exportar").hidden = n === 0;
    $("#dlg-zerar").showModal();
  });
  $("#zerar-exportar").addEventListener("click", exportarItens);
  $$("[data-link]").forEach((b) => b.addEventListener("click", async () => {
    const url = await linkDaNota();
    $("#link-url").value = url;
    let copiou = false;
    try { await navigator.clipboard.writeText(url); copiou = true; } catch { /* sem permissão: a pessoa copia do campo */ }
    $("#link-msg").textContent = (copiou ? "Link copiado. " : "Copie o link abaixo. ") + "Quem abrir vê os mesmos itens, local, datas e ajustes.";
    $("#dlg-link").showModal();
    $("#link-url").select();
  }));
  $$("[data-imprimir]").forEach((b) => b.addEventListener("click", () => window.print()));
  window.addEventListener("beforeprint", () => {
    const aba = $(".abas button[aria-selected=true]")?.textContent || "";
    $("#cabecalho-impressao").textContent = `Calculadora RTC Fácil · ${aba} · ${new Date().toLocaleString("pt-BR")} · motor ${$("#chip-versao").textContent.replace(/^motor\s*/, "")}`;
  });
  $("#zerar-confirmar").addEventListener("click", zerarTudo);
  $("#op-data").addEventListener("change", aoMudarData);
  $("#op-uf").addEventListener("change", async () => { await carregarMunicipios($("#op-uf").value); await aoMudarOperacao(); });
  $("#op-mun").addEventListener("change", () => aoMudarOperacao());
  $("#op-uf-orig").addEventListener("change", async () => { await definirOrigem($("#op-uf-orig").value); await aoMudarOperacao(false); });
  for (const id of ["#op-mun-orig", "#op-cliente", "#op-mercadoria"]) $(id).addEventListener("change", () => aoMudarOperacao(false));
  $("#op-prop-ano").addEventListener("change", renderizarOperacao);
  for (const [id, tipo] of [["#op-prop-uf", "ibsUf"], ["#op-prop-mun", "ibsMun"], ["#op-prop-iss", "iss"]]) $(id).addEventListener("change", async (ev) => {
    const op = operacaoDaTela(), ano = $("#op-prop-ano").value;
    salvarLocal(tipo, tipo === "iss" ? municipioDoIss(op) : `${tipo === "ibsUf" ? op.ufD : op.munD}|${ano}`, ev.target.value);
    if (tipo === "iss") delete $("#ad-iss").dataset.mun;
    await aoMudarOperacao();
  });
  $("#ad-iss").addEventListener("change", (ev) => salvarLocal("iss", municipioDoIss(), ev.target.value));
  $("#ad-iss-local").addEventListener("change", () => { padroesDaUf(); renderizarAntesDepois(); salvar(); });
  $("#btn-linha-tempo").addEventListener("click", calcularLinhaDoTempo);
  $("#btn-add").addEventListener("click", () => {
    estado.itens.push(novoItem());
    renderizarItens();
    $$("#lista-itens .item").at(-1)?.querySelector("[data-c=descricao]")?.focus();
    salvar();
  });
  $("#sel-exemplo").addEventListener("change", async (ev) => { await carregarExemplo(ev.target.value); ev.target.value = ""; });
  $("#btn-limpar").addEventListener("click", () => {
    if (estado.itens.length && !confirm("Remover todos os itens?")) return;
    estado.itens = []; renderizarItens(); salvar();
  });
  $("#btn-exportar").addEventListener("click", exportarItens);
  $("#inp-importar").addEventListener("change", (ev) => { if (ev.target.files[0]) importarItens(ev.target.files[0]); ev.target.value = ""; });
  $("#btn-calcular").addEventListener("click", calcular);
  $("#btn-comparar").addEventListener("click", comparar);
  for (const sel of Object.values(ladosCmp)) $(sel).addEventListener("change", () => { renderizarPainelComparacao(); salvar(); });
  $("#btn-editar-nota").addEventListener("click", () => trocarAba("calcular"));
  $$("[data-ir]").forEach((b) => b.addEventListener("click", () => trocarAba(b.dataset.ir)));
  $("#btn-antesdepois").addEventListener("click", calcularAntesDepois);
  $("#ad-data").addEventListener("change", () => { renderizarAntesDepois(); salvar(); });
  for (const id of ["#ad-icms", "#ad-iss"]) $(id).addEventListener("change", () => { renderizarAntesDepois(); salvar(); });
  // quem emite a nota: vale em todas as abas
  for (const id of ["#em-regime", "#em-rbt12", "#em-ativ-prod", "#em-ativ-serv", "#em-fatorr", "#em-opcao", "#em-iss-retido"]) {
    $(id).addEventListener("change", aoMudarEmitente);
  }
  $("#ad-itens").addEventListener("input", (ev) => {
    const it = estado.itens.find((i) => String(i.id) === ev.target.dataset.id);
    if (!it) return;
    it["ad_" + ev.target.dataset.ad] = ev.target.type === "checkbox" ? (ev.target.checked ? "1" : "0") : ev.target.value;
    salvar();
  });
  $("#ad-restaurar").addEventListener("click", () => {
    for (const it of estado.itens) for (const k of Object.keys(it)) if (k.startsWith("ad_")) delete it[k];
    salvar(); renderizarAntesDepois();
  });
  for (const id of ["#ad-vendedor", "#ad-fabrica", "#ad-icms-base"]) $(id).addEventListener("change", () => { renderizarAntesDepois(); salvar(); });
  $("#cmp-is").addEventListener("input", (ev) => {
    const it = estado.itens.find((i) => String(i.id) === ev.target.dataset.is);
    if (it) { it.aliqIS = ev.target.value; salvar(); }
  });
  $("#btn-csv").addEventListener("click", exportarCsv);
  $("#btn-cmp-csv").addEventListener("click", exportarComparacaoCsv);
  $("#btn-ad-csv").addEventListener("click", exportarAntesDepoisCsv);
  $("#btn-imprimir").addEventListener("click", () => window.print());
  $("#btn-json").addEventListener("click", () => {
    const c = estado.ultimoCalculo || {};
    $("#json-env").textContent = JSON.stringify(c.enviado, null, 2);
    $("#json-rec").textContent = typeof c.recebido === "string" ? c.recebido : JSON.stringify(c.recebido, null, 2);
    $("#dlg-json").showModal();
  });
  $$("[data-copiar]").forEach((b) => b.addEventListener("click", async (ev) => {
    ev.preventDefault();
    try { await navigator.clipboard.writeText($("#" + b.dataset.copiar).textContent); b.textContent = "Copiado"; }
    catch { b.textContent = "Selecione e copie"; }
    setTimeout(() => { b.textContent = "Copiar"; }, 1500);
  }));
  let tBusca;
  $("#busca-ncm").addEventListener("input", () => { clearTimeout(tBusca); tBusca = setTimeout(buscarNcm, 200); });
  $("#busca-class").addEventListener("input", buscarClassificacao);
  $("#res-ncm").addEventListener("click", (ev) => {
    const ncm = ev.target.dataset?.add;
    if (!ncm) return;
    estado.itens.push(novoItem({ codigo: ncm, descricao: ev.target.closest("li").querySelector("span").firstChild.textContent.slice(0, 80) }));
    renderizarItens(); salvar();
    ev.target.textContent = "Adicionado";
  });
  $("#tab-detalhe").addEventListener("click", (ev) => {
    const tr = ev.target.closest("tr.clicavel");
    if (tr) { const m = $(`#tab-detalhe tr[data-m="${tr.dataset.n}"]`); m.hidden = !m.hidden; }
  });
  $("#btn-verificar").addEventListener("click", pedirAtualizacao);
  $("#btn-encerrar").addEventListener("click", encerrarCalculadora);
  $("#preparo-tentar").addEventListener("click", pedirAtualizacao);
  $("#preparo details").addEventListener("toggle", async (ev) => {
    if (!ev.target.open) return;
    try { $("#preparo-log").textContent = await (await fetch("/painel/log", { cache: "no-store" })).text(); } catch { /* sem log */ }
  });
  ligarEditor();
}

ligarEventos();
acompanharPainel();
