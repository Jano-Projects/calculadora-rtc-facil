/* Calculadora RTC Fácil — front-end (JavaScript puro, sem build).
 * Conversa com a calculadora oficial pelo proxy local: /api/calculadora/...
 * e com o gerenciador local: /painel/... */
"use strict";

// Endereços: /api/** é repassado pelo gerenciador local (app/CalculadoraRTC.java) ao motor oficial;
// /painel/** é respondido pelo próprio gerenciador (estado do motor, log, relação NCM × classificação).
const API = "/api/calculadora";
// A partir deste ano a calculadora oficial exige que as alíquotas de CBS e IBS sejam informadas (aliquotasNominais).
const ANO_ALIQ_OBRIGATORIA = 2027;
// Atalhos de DOM e de formatação usados no arquivo inteiro.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v, casas = 2) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }) + "%";
const num = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
const hoje = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD no fuso local
const anoDe = (d) => Number(String(d).slice(0, 4));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Descrição do NCM sem as marcações HTML do banco oficial: o navegador lê o HTML num documento à parte (que não
// executa nada nem carrega imagens) e devolve só o texto, já com &amp; e outras entidades convertidas.
// É só limpeza de exibição: o que vai para innerHTML continua passando por esc().
const leitorHtml = new DOMParser();
const semTags = (s) => (s ? leitorHtml.parseFromString(String(s), "text/html").body.textContent || "" : "");

/** Estado da tela em memória. Os itens da nota são a fonte única: as abas Comparar, Antes e depois
 *  e Conferir NF-e leem e gravam a mesma lista. Tudo o que importa é salvo no navegador por salvar(). */
const estado = {
  itens: [],
  ufs: [],
  ultimoCalculo: null, // { enviado, recebido, resultado }
  seq: 1,
};
const cache = new Map(); // respostas de dados abertos

/* ====================================================================== armazenamento local */
/** Grava no localStorage os itens, o local, as datas e os ajustes das abas. Não há servidor: os dados
 *  ficam só neste navegador. Chamado depois de cada alteração. */
const salvar = () => {
  if (zerando) return;
  try {
    localStorage.setItem("calc-rtc", JSON.stringify({
      itens: estado.itens.map(({ verOpcoes, ...i }) => i), data: $("#op-data").value, uf: $("#op-uf").value, mun: $("#op-mun").value,
      cmpA: $("#cmp-a").value, cmpB: $("#cmp-b").value, adData: $("#ad-data").value,
      adVendedor: $("#ad-vendedor").value, adFabrica: $("#ad-fabrica").value, adIcmsBase: $("#ad-icms-base").value, adIcmsBaseUf: $("#ad-icms-base").dataset.uf || "",
      ufOrig: $("#op-uf-orig").value, munOrig: $("#op-mun-orig").value, cliente: $("#op-cliente").value, mercadoria: $("#op-mercadoria").value, issLocal: $("#ad-iss-local").value, nfeRegra: estado.nfeRegra || null,
      emitente: emitente(),
      nfe: estado.nfe || null,
    }));
  } catch { /* navegador sem armazenamento: segue sem salvar */ }
};
/* Começar do zero: apaga tudo o que esta tela guardou no navegador e recarrega.
 * Também funciona abrindo a página com ?limpar (útil se dados antigos travarem a tela). */
function zerarTudo() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("calc-rtc")) localStorage.removeItem(k);
  } catch { /* sem armazenamento: nada a apagar */ }
  zerando = true;
  location.replace(location.pathname);
}
/* ---------------------------------------------------------------- link da nota (dados dentro do próprio endereço) */
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
/** Comprime ("c") ou descomprime ("d") com deflate-raw, para o link da nota caber no endereço. */
async function comprimir(texto, sentido) {
  const fluxo = new Blob([texto]).stream().pipeThrough(sentido === "c" ? new CompressionStream("deflate-raw") : new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}
/** Monta o link que leva a nota inteira no próprio endereço (depois do #, que o navegador não envia a servidor). */
async function linkDaNota() {
  salvar();
  const dados = JSON.parse(localStorage.getItem("calc-rtc") || "{}");
  delete dados.nfe; delete dados.nfeRegra; // a NF-e pode ser grande e tem dados de terceiros: não vai no link
  const json = JSON.stringify(dados);
  const corpo = typeof CompressionStream === "function" ? "z" + b64url(await comprimir(json, "c")) : "j" + b64url(new TextEncoder().encode(json));
  return `${location.origin}${location.pathname}#nota=${corpo}`;
}
/** Abre uma nota recebida por link: grava os dados no navegador e recarrega a página limpa. */
async function abrirLinkDaNota() {
  const m = location.hash.match(/^#nota=([zj])([A-Za-z0-9_-]+)$/);
  if (!m) return;
  try {
    const bytes = deB64url(m[2]);
    const json = m[1] === "z" ? new TextDecoder().decode(await comprimir(bytes, "d")) : new TextDecoder().decode(bytes);
    const dados = JSON.parse(json);
    const atual = carregarSalvo();
    if (atual?.itens?.length && !confirm(`Abrir a nota do link (${dados.itens?.length || 0} itens) no lugar dos ${atual.itens.length} itens atuais?`)) {
      history.replaceState(null, "", location.pathname); return;
    }
    localStorage.setItem("calc-rtc", JSON.stringify({ ...dados, nfe: null }));
  } catch {
    alert("Este link de nota está incompleto ou corrompido.");
  }
  zerando = true; // recarrega sem regravar o estado antigo
  location.replace(location.pathname);
}

let zerando = false; // impede que um salvar() pendente regrave os dados durante o recarregamento
if (new URLSearchParams(location.search).has("limpar")) zerarTudo();
if (location.hash.startsWith("#nota=")) abrirLinkDaNota();

/** Lê o que salvar() gravou; null se não houver nada ou se os dados estiverem corrompidos. */
const carregarSalvo = () => {
  try { return JSON.parse(localStorage.getItem("calc-rtc") || "null"); } catch { return null; }
};

/* ====================================================================== chamadas */
/** Chama a calculadora oficial (pelo proxy local) e devolve { corpo, cabecalhos }. Em erro HTTP, lança um Error
 *  com a mensagem já traduzida por mensagemDeErro() e o corpo original em e.corpo.
 *  opcoes.caminhoCompleto: endereço fora de /api/calculadora (o motor do Simples Nacional, em /api-simples). */
async function api(caminho, { caminhoCompleto, ...opcoes } = {}) {
  const r = await fetch(caminhoCompleto || API + caminho, {
    ...opcoes,
    headers: { Accept: "application/json", ...(opcoes.body ? { "Content-Type": "application/json" } : {}), ...(opcoes.headers || {}) },
  });
  const texto = await r.text();
  let corpo = null;
  try { corpo = texto ? JSON.parse(texto) : null; } catch { corpo = texto; }
  if (!r.ok) {
    const e = new Error(mensagemDeErro(corpo, r.status));
    e.status = r.status; e.corpo = corpo;
    throw e;
  }
  return { corpo, cabecalhos: r.headers };
}

/** Transforma a resposta de erro da API oficial (formato "problem+json": title, detail, campos) em texto legível. */
function mensagemDeErro(corpo, status) {
  if (corpo && typeof corpo === "object") {
    const partes = [corpo.title, corpo.detail].filter(Boolean);
    const campos = corpo.fields || corpo.campos || corpo.errors || corpo.objects;
    if (Array.isArray(campos)) campos.forEach((c) => partes.push((c.name || c.pointer || c.campo || "") + " " + (c.userMessage || c.detail || c.message || c.mensagem || "")));
    if (partes.length) return partes.join(" — ");
  }
  if (status === 503) return "O motor de cálculo ainda está sendo preparado. Aguarde alguns instantes.";
  return `Erro ${status} ao falar com a calculadora.`;
}

/** Consulta os "dados abertos" da calculadora oficial (UFs, municípios, NCMs, classificações, alíquotas)
 *  guardando a promessa em cache: a mesma pergunta não vai duas vezes ao motor. */
async function dadoAberto(caminho) {
  if (cache.has(caminho)) return cache.get(caminho);
  const p = api("/dados-abertos" + caminho).then((r) => r.corpo).catch((e) => { cache.delete(caminho); throw e; });
  cache.set(caminho, p);
  return p;
}

/** Data da operação escolhida na aba Calcular nota (AAAA-MM-DD); hoje, se estiver vazia. */
const dataOp = () => $("#op-data").value || hoje();

/* ====================================================================== status do painel / motor */
let jaIniciouApp = false;
/** Consulta o gerenciador a cada poucos segundos: mostra a tela de espera enquanto o motor é instalado ou
 *  atualizado e inicia a aplicação quando ele fica pronto. */
async function acompanharPainel() {
  let s;
  try {
    s = await (await fetch("/painel/status", { cache: "no-store" })).json();
  } catch {
    if (encerrada) return; // encerrada pelo botão: a mensagem já está na tela
    mostrarPreparo({ estado: "erro", mensagem: "Não foi possível falar com a calculadora. Ela pode ter sido encerrada: pela janela do terminal, pelo botão Encerrar ou sozinha, depois de um tempo sem nenhuma aba aberta. Abra-a de novo pelo ícone ou pelo iniciar." });
    setTimeout(acompanharPainel, 4000);
    return;
  }
  atualizarChip(s);
  if (s.pronto) {
    $("#preparo").hidden = true;
    if (!jaIniciouApp) { jaIniciouApp = true; iniciarApp(); }
    setTimeout(acompanharPainel, s.atualizando ? 5000 : 60000);
  } else {
    mostrarPreparo(s);
    setTimeout(acompanharPainel, 2000);
  }
}

/** Tela de espera (primeira instalação) ou de erro, com o log da instalação quando a pessoa abre os detalhes. */
async function mostrarPreparo(s) {
  const p = $("#preparo");
  p.hidden = false;
  p.classList.toggle("erro", s.estado === "erro");
  $("#preparo h1").textContent = s.estado === "erro" ? "Não foi possível preparar a calculadora" : "Preparando a calculadora";
  $("#preparo-msg").textContent = s.mensagem || "Preparando...";
  $("#preparo-tentar").hidden = s.estado !== "erro";
  if ($("#preparo details").open) {
    try { $("#preparo-log").textContent = await (await fetch("/painel/log", { cache: "no-store" })).text(); } catch { /* sem log */ }
  }
}

/** Selo no topo com a versão do motor oficial em uso e o aviso de versão nova ou de falha na atualização. */
function atualizarChip(s) {
  const chip = $("#chip-versao");
  chip.className = "chip";
  let texto, titulo;
  if (s.atualizando) {
    chip.classList.add("atualizando");
    texto = "atualizando motor...";
    titulo = s.mensagem;
  } else if (s.pronto) {
    const nova = s.versaoDisponivel && s.versaoInstalada && s.versaoDisponivel !== s.versaoInstalada;
    chip.classList.add(nova || s.erroAtualizacao ? "erro" : "ok");
    texto = "motor oficial " + (s.versaoInstalada || "?") + (nova ? " (nova: " + s.versaoDisponivel + ")" : "");
    titulo = s.erroAtualizacao ? "Última atualização falhou: " + s.erroAtualizacao
      : s.ultimaVerificacao ? "Verificado em " + s.ultimaVerificacao : "";
  } else {
    texto = "preparando...";
    titulo = s.mensagem;
  }
  chip.textContent = texto;
  chip.title = titulo || "";
  // aba Ajuda: tempo do encerramento automático (só quando aberta pelo ícone) e pasta dos arquivos baixados
  $("#ajuda-minutos").textContent = s.encerraSemUso ? `${s.encerraSemUso} minutos` : "alguns minutos";
  if (s.pastaDados) $("#ajuda-pasta").innerHTML = `Os arquivos baixados e gerados (Java, calculadora oficial e registros) ficam em <code>${esc(s.pastaDados)}</code>. Apagar essa pasta faz tudo ser baixado e preparado de novo na próxima abertura.`;
  $("#ajuda-status").textContent = s.pronto
    ? `Em uso: calculadora oficial versão ${s.versaoInstalada}. Mais recente publicada: ${s.versaoDisponivel || "não verificado"}${s.ultimaVerificacao ? " (verificado em " + s.ultimaVerificacao + ")" : ""}.`
      + (s.atualizacaoAutomatica ? ` Atualização automática ligada (a cada ${s.horasEntreVerificacoes} h).` : " Atualização automática desligada.")
      + (s.erroAtualizacao ? " Última tentativa falhou: " + s.erroAtualizacao : "")
      + (s.simples ? (s.simples.pronto ? ` Calculadora do Simples Nacional: versão ${s.simples.versaoInstalada}${s.simples.versaoDisponivel ? ` (mais recente: ${s.simples.versaoDisponivel})` : ""}.`
        : ` Calculadora do Simples Nacional: ${s.simples.mensagem || s.simples.estado}`) : "")
    : s.mensagem;
}

/** Pede ao gerenciador que procure e instale agora a versão mais recente da calculadora oficial. */
const SO_NESTE_COMPUTADOR = "Esta tela foi aberta de outro computador da rede. Encerrar e atualizar a calculadora só funcionam no computador em que ela está aberta.";

/** Botão "Encerrar a calculadora" (aba Ajuda): desliga o painel e o motor oficial neste computador. */
let encerrada = false;
async function encerrarCalculadora() {
  if (!confirm("Encerrar a calculadora? Os itens continuam guardados neste navegador. Para usar de novo, abra pelo ícone.")) return;
  try {
    const r = await fetch("/painel/encerrar", { method: "POST" });
    // Acessada de outro computador (--rede): só quem está no computador da calculadora pode encerrá-la.
    if (r.status === 403) { alert(SO_NESTE_COMPUTADOR); return; }
  } catch { /* já estava encerrando */ }
  encerrada = true;
  mostrarPreparo({ estado: "ok", mensagem: "A calculadora foi encerrada. Pode fechar esta aba." });
  $("#preparo h1").textContent = "Calculadora encerrada";
}

async function pedirAtualizacao() {
  const r = await fetch("/painel/atualizar", { method: "POST" });
  if (r.status === 403) { alert(SO_NESTE_COMPUTADOR); return; }
  if (r.status === 409) alert("A atualização automática está desligada (o painel foi iniciado com --sem-atualizacao, --versao ou --api-externa).");
  setTimeout(acompanharPainel, 1000);
}

/* ====================================================================== operação: data, UF, município */
/** Preenche a lista de UFs com os dados abertos da base oficial. */
async function carregarUfs() {
  estado.ufs = await dadoAberto("/ufs");
  estado.ufs.sort((a, b) => a.sigla.localeCompare(b.sigla));
  $("#op-uf").innerHTML = estado.ufs.map((u) => `<option value="${esc(u.sigla)}">${esc(u.sigla)} — ${esc(u.nome)}</option>`).join("");
  $("#op-uf-orig").innerHTML = `<option value="">Mesmo local do destino</option>` + $("#op-uf").innerHTML;
}

// Capital de cada UF (código IBGE): município que a tela escolhe ao trocar de estado
const CAPITAL = {AC: 1200401, AL: 2704302, AP: 1600303, AM: 1302603, BA: 2927408, CE: 2304400, DF: 5300108, ES: 3205309, GO: 5208707, MA: 2111300, MT: 5103403, MS: 5002704, MG: 3106200, PA: 1501402, PB: 2507507, PR: 4106902, PE: 2611606, PI: 2211001, RJ: 3304557, RN: 2408102, RS: 4314902, RO: 1100205, RR: 1400100, SC: 4205407, SP: 3550308, SE: 2800308, TO: 1721000};
/** Preenche os municípios da UF (o código IBGE do município define o IBS municipal). */
async function carregarMunicipios(uf, selecionar, campo = "#op-mun") {
  const lista = await dadoAberto("/ufs/municipios?siglaUf=" + encodeURIComponent(uf));
  lista.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const sel = $(campo);
  sel.innerHTML = lista.map((m) => `<option value="${m.codigo}">${esc(m.nome)}</option>`).join("");
  if (!selecionar && CAPITAL[uf]) sel.value = String(CAPITAL[uf]);
  if (selecionar && lista.some((m) => String(m.codigo) === String(selecionar))) sel.value = String(selecionar);
}

/** Frase que explica em que fase da transição a data cai (teste em 2026, CBS cheia em 2027, transição do IBS
 *  de 2029 a 2032, sistema completo em 2033) e a classe de cor correspondente. */
function textoFase(data) {
  const ano = anoDe(data);
  if (ano < 2026) return ["Antes de 2026 a CBS e o IBS ainda não existem.", ""];
  if (ano === 2026) return ["2026 é o ano de teste: CBS de 0,9% e IBS de 0,1%, compensados com PIS/Cofins. As alíquotas vêm da base oficial.", ""];
  if (ano < 2029) return [`${ano}: a CBS substitui o PIS e a Cofins, e começa o Imposto Seletivo${data < INICIO_IS ? ` (só em ${inicioISExtenso()})` : ""}. O IBS ainda é simbólico (0,1%).`, "f2027"];
  if (ano < 2033) return [`${ano}: transição — o IBS sobe aos poucos enquanto ICMS e ISS diminuem.`, "f2027"];
  return [`${ano}: sistema novo completo. ICMS e ISS deixam de existir.`, "f2027"];
}

/** Ao trocar a data: atualiza a fase, as classificações vigentes e as alíquotas de referência do quadro. */
async function aoMudarData() {
  const d = dataOp();
  const [txt, cls] = textoFase(d);
  const f = $("#op-fase");
  f.textContent = txt;
  f.className = "fase " + cls;
  $("#cons-data").textContent = new Date(d + "T12:00").toLocaleDateString("pt-BR");
  $("#bloco-aliquotas").hidden = !precisaAliquotas(d);
  await Promise.allSettled([carregarClassificacoes(d), preencherAliquotasReferencia(true)]);
  padroesDaUf();
  renderizarItens();
  renderizarEmitente();
  renderizarOperacao();
  salvar();
}

/** Busca as alíquotas de referência da base oficial para a data e o local. */
async function aliquotasReferencia(data, uf, mun) {
  const u = estado.ufs.find((x) => x.sigla === uf);
  const [cbs, ibsuf, ibsmun] = await Promise.all([
    dadoAberto(`/aliquota-uniao?data=${data}`),
    u ? dadoAberto(`/aliquota-uf?codigoUf=${u.codigo}&data=${data}`) : null,
    dadoAberto(`/aliquota-municipio?codigoMunicipio=${mun}&data=${data}`),
  ].map((p) => Promise.resolve(p).catch(() => null)));
  const valor = (a) => {
    if (!a) return null;
    const ref = num(a.aliquotaReferencia), prop = num(a.aliquotaPropria);
    if (prop === null) return ref;
    if (a.formaAplicacao === "SUBSTITUICAO") return prop;
    if (a.formaAplicacao === "ACRESCIMO") return (ref || 0) + prop;
    if (a.formaAplicacao === "DECRESCIMO") return (ref || 0) - prop;
    return ref;
  };
  const ref = { cbs: valor(cbs), ibsEstadual: valor(ibsuf), ibsMunicipal: valor(ibsmun) };
  // alíquotas que vieram da base oficial e diferem da estimativa que esta ferramenta usaria
  ref.divergentes = [];
  if (anoDe(data) >= ANO_ALIQ_OBRIGATORIA) {
    for (const k of ["cbs", "ibsEstadual", "ibsMunicipal"]) {
      const e = k === "cbs" || anoDe(data) < 2029 ? ESTIMATIVAS(anoDe(data))[k] : undefined;
      if (ref[k] && e !== undefined && Math.abs(ref[k] - e) > 0.0001) ref.divergentes.push({ k, oficial: ref[k], estimativa: e });
    }
  }
  // A partir da versão 1.7.2 a base oficial não traz mais alíquotas de referência de 2027 em diante
  // (por isso a API passou a exigir que sejam informadas). Sem referência, usamos uma estimativa marcada.
  const estimadas = [];
  const ano = anoDe(data);
  // alíquota própria do estado ou do município, informada pela pessoa (2029 em diante): vale sobre a estimativa
  const proprias = ibsProprio(uf, mun, ano);
  ref.proprias = ["ibsEstadual", "ibsMunicipal"].filter((k) => proprias[k] !== undefined);
  for (const k of ref.proprias) ref[k] = proprias[k];
  for (const k of ["cbs", "ibsEstadual", "ibsMunicipal"]) {
    if (ano >= ANO_ALIQ_OBRIGATORIA && !ref[k] && !ref.proprias.includes(k)) {
      const e = ESTIMATIVAS(ano)[k];
      ref[k] = e ?? null;
      if (e !== undefined) estimadas.push(k);
    }
  }
  ref.estimadas = estimadas;
  ref.faltando = ["cbs", "ibsEstadual", "ibsMunicipal"].filter((k) => ref[k] === null);
  return ref;
}

/** Alíquota de referência da CBS de cada ano e a redução de 2027 e 2028: em web/parametros.js, com a fonte.
 *  Para um ano sem referência fixada, a tela usa a do último ano fixado e avisa que é estimativa. */
const CBS_REFERENCIA = PARAMETROS.cbsReferencia.anos;
const REDUCAO_CBS_2027_2028 = PARAMETROS.reducaoCbs20272028.valor;
/** Referência da CBS no ano: { valor, ano de onde veio, fixada (true) ou estimada a partir do último ano fixado }. */
function referenciaCbs(ano) {
  const anos = Object.keys(CBS_REFERENCIA).map(Number).sort((a, b) => a - b);
  const deOnde = CBS_REFERENCIA[ano] ? ano : (anos.filter((a) => a <= ano).pop() ?? anos[0]);
  return { valor: CBS_REFERENCIA[deOnde].valor, ano: deOnde, fixada: deOnde === ano, fonte: CBS_REFERENCIA[deOnde].fonte };
}
/** Alíquotas usadas quando a base oficial não tem a de referência.
 *  CBS: a referência do ano (CBS_REFERENCIA), menos 0,1 ponto em 2027 e 2028.
 *  IBS 2027–2028: 0,05% estadual + 0,05% municipal, fixados pela Emenda Constitucional 132 (ADCT, art. 127). */
const ESTIMATIVAS = (ano) => {
  const ref = referenciaCbs(ano).valor;
  return {
    cbs: ano <= 2028 ? Math.round((ref - REDUCAO_CBS_2027_2028) * 100) / 100 : ref,
    ...(ano <= 2028 ? { ibsEstadual: PARAMETROS.ibs20272028.estadual, ibsMunicipal: PARAMETROS.ibs20272028.municipal } : ibsEstimado(ano)),
  };
};
const NOMES_ALIQ = { cbs: "CBS", ibsEstadual: "IBS estadual", ibsMunicipal: "IBS municipal" };

/** Frase sobre a origem da CBS preenchida fora da base oficial (fixada pelo Senado ou estimada). */
function origemCbs(ano) {
  const r = referenciaCbs(ano);
  const reduzida = ano <= 2028 ? `, menos ${String(REDUCAO_CBS_2027_2028).replace(".", ",")} ponto em 2027 e 2028 (LC 214, art. 347)` : "";
  return r.fixada
    ? ` CBS de ${pct(ESTIMATIVAS(ano).cbs, 1)}: alíquota de referência de ${pct(r.valor, 1)} para ${ano}${reduzida}. ${r.fonte}`
    : ` CBS de ${pct(ESTIMATIVAS(ano).cbs, 1)} (estimativa): a referência de ${ano} ainda não foi fixada pelo Senado; usamos a de ${r.ano}, de ${pct(r.valor, 1)}${reduzida}.`;
}

/** Texto explicando de onde vieram as alíquotas preenchidas. */
function notaAliquotas(ref, d) {
  const partes = [];
  if (ref.estimadas.length) {
    const ano = anoDe(d);
    // Os valores de 2027 e 2028 são de lei (CBS fixada pelo Senado, IBS pela EC 132): só não estão na base oficial.
    // É estimativa quando a CBS do ano ainda não foi fixada e a tela repete a do último ano fixado.
    const estimativa = (ref.estimadas.includes("cbs") && !referenciaCbs(ano).fixada) || (ano >= 2029 && ref.estimadas.some((k) => k !== "cbs"));
    partes.push(`<strong>${estimativa ? "Estimativa" : "Fora da base oficial"}:</strong> a base oficial não traz alíquota de referência de ${ano} para ${ref.estimadas.map((k) => NOMES_ALIQ[k]).join(", ")}.`
      + (ref.estimadas.includes("cbs") ? origemCbs(ano) : "")
      + (ref.estimadas.some((k) => k !== "cbs") && ano >= 2029 ? ` IBS: ${ano >= 2033 ? "alíquota cheia" : `${(ano - 2028) * 10}% da alíquota cheia`} estimada em ${pct(PARAMETROS.ibsEstimativa.total, 1)} (${PARAMETROS.ibsEstimativa.fonte}); a divisão entre estado e município é hipótese desta ferramenta.`
        : ref.estimadas.some((k) => k !== "cbs") ? ` IBS de ${pct(PARAMETROS.ibs20272028.estadual)} + ${pct(PARAMETROS.ibs20272028.municipal)}, fixado pela Emenda Constitucional 132 para 2027 e 2028.` : ""));
  }
  if (ref.proprias?.length) partes.push(`<strong>Alíquota própria:</strong> ${ref.proprias.map((k) => NOMES_ALIQ[k]).join(" e ")} como você informou para este local.`);
  if (ref.faltando.length) partes.push(`<strong>Informe ${ref.faltando.map((k) => NOMES_ALIQ[k]).join(" e ")}:</strong> ainda não há valor publicado para ${anoDe(d)}.`);
  if (!ref.estimadas.length && !ref.faltando.length && !ref.proprias?.length) partes.push(`Preenchidas com as alíquotas de referência da base oficial para ${new Date(d + "T12:00").toLocaleDateString("pt-BR")}.`);
  if (ref.divergentes.length) {
    partes.push(`<strong>Atenção:</strong> ${ref.divergentes.map((x) => `a base oficial traz ${NOMES_ALIQ[x.k]} de ${pct(x.oficial, 2)}`).join(", ")},`
      + ` diferente da estimativa que esta ferramenta usaria (${ref.divergentes.map((x) => pct(x.estimativa, 2)).join(", ")}). Vale a oficial.`);
  }
  return partes.join(" ") + " Altere se quiser simular outro cenário.";
}

/** Preenche o quadro de alíquotas da aba Calcular nota. Com forcar = true, sobrescreve o que a pessoa digitou. */
async function preencherAliquotasReferencia(forcar) {
  const d = dataOp();
  if (anoDe(d) < ANO_ALIQ_OBRIGATORIA) return;
  const a = await aliquotasReferencia(d, $("#op-uf").value, $("#op-mun").value);
  for (const [id, v] of [["#aliq-cbs", a.cbs], ["#aliq-ibsuf", a.ibsEstadual], ["#aliq-ibsmun", a.ibsMunicipal]]) {
    if (forcar || $(id).value === "") $(id).value = v ?? "";
  }
  $("#aliq-nota").innerHTML = notaAliquotas(a, d);
}

/* ====================================================================== classificações e NCM */
let classificacoes = []; // [{codigo, descricao, cst, cstDescricao, reducao}]
/** Carrega as classificações tributárias (cClassTrib) vigentes na data, agrupadas pelo CST, com o percentual de
 *  redução de cada uma. O cClassTrib (6 dígitos) diz o tratamento do item: integral, redução de 30%/60%, alíquota
 *  zero, imunidade etc.; os 3 primeiros dígitos são o CST. */
async function carregarClassificacoes(data) {
  const [lista, detalhes] = await Promise.all([
    dadoAberto("/situacoes-tributarias/cbs-ibs?data=" + data),
    dadoAberto("/classificacoes-tributarias/cbs-ibs?data=" + data).catch(() => []),
  ]);
  const det = new Map((detalhes || []).map((d) => [d.codigo, d]));
  const out = [];
  for (const sit of lista || []) {
    for (const c of sit.classificacoesTributarias || []) {
      const d = det.get(c.codigo) || {};
      out.push({ codigo: c.codigo, descricao: c.descricao, cst: sit.codigo, cstDescricao: sit.descricao,
        reducao: d.possuiPercentualReducao ? num(d.percentualReducaoCbs) : null });
    }
  }
  out.sort((a, b) => a.codigo.localeCompare(b.codigo));
  classificacoes = out;
}
/** Dados da classificação tributária pelo código, entre as vigentes carregadas. */
const classificacao = (codigo) => classificacoes.find((c) => c.codigo === codigo);

/* ---------------------------------------------------------------- relação NCM × classificação (base oficial)
 * Gerada pelo gerenciador a partir do banco da versão instalada (tabela NCM_APLICAVEL + anexos da LC 214).
 * regras: [id, prefixoNcm, cClassTrib, inicio, fim, idAnexo]; excecoes: [idRegra, prefixoNcm, inicio, fim];
 * grupos: {códigoDe4a7Dígitos: descrição} das posições e subposições (a Ponte acha o NCM pelo nome com elas) */
let relacao = null;
/** Lê a relação NCM × classificação que o gerenciador extraiu do banco oficial. Sem ela, a tela funciona sem sugestões. */
async function carregarRelacao() {
  try {
    const r = await fetch("/painel/ncm-classificacoes", { cache: "no-cache" });
    if (!r.ok) return;
    const d = await r.json();
    const excecoes = new Map();
    for (const [id, ncm, ini, fim] of d.excecoes || []) {
      if (!excecoes.has(id)) excecoes.set(id, []);
      excecoes.get(id).push({ ncm, ini, fim });
    }
    relacao = { regras: d.regras || [], excecoes, anexos: d.anexos || {}, grupos: d.grupos || {},
      comLista: new Set((d.regras || []).map((r) => r[2])) };
  } catch { relacao = null; }
}
/** Vigência como na base oficial: início e fim inclusivos; fim vazio = ainda vigente. Datas como texto AAAA-MM-DD. */
const vigente = (data, ini, fim) => (!ini || ini <= data) && (!fim || fim >= data);

/** Classificações às quais o NCM está vinculado na data, com o item do anexo que justifica. */
function classificacoesDoNcm(ncm, data) {
  if (!relacao || !/^\d{8}$/.test(ncm)) return [];
  const porCodigo = new Map();
  for (const [id, prefixo, codigo, ini, fim, anexo] of relacao.regras) {
    if (!ncm.startsWith(prefixo) || !vigente(data, ini, fim)) continue;
    const exc = relacao.excecoes.get(id) || [];
    if (exc.some((e) => ncm.startsWith(e.ncm) && vigente(data, e.ini, e.fim))) continue;
    const a = relacao.anexos[String(anexo)];
    if (!porCodigo.has(codigo)) porCodigo.set(codigo, { codigo, anexos: [] });
    if (a) porCodigo.get(codigo).anexos.push({ numero: a[0], item: a[1], texto: a[2] });
  }
  // só o que existe para CBS/IBS nesta data
  return [...porCodigo.values()].filter((s) => classificacao(s.codigo)).sort((x, y) => x.codigo.localeCompare(y.codigo));
}

/** HTML do <select> de classificações: primeiro as vinculadas ao NCM (sugeridas), depois todas, agrupadas por CST. */
function opcoesClassificacao(selecionada, sugeridas = []) {
  const grupos = new Map();
  if (sugeridas.length) grupos.set("sug", { rotulo: "Vinculadas a este NCM na base oficial", itens: sugeridas.map((s) => classificacao(s.codigo)) });
  for (const c of classificacoes) {
    if (!grupos.has(c.cst)) grupos.set(c.cst, { rotulo: `CST ${c.cst} — ${c.cstDescricao}`, itens: [] });
    grupos.get(c.cst).itens.push(c);
  }
  let marcada = false;
  let html = `<option value="">Escolha a classificação...</option>`;
  if (selecionada && !classificacoes.some((c) => c.codigo === selecionada)) {
    html += `<option value="${esc(selecionada)}" selected>${esc(selecionada)} (não vigente nesta data)</option>`;
  }
  for (const g of grupos.values()) {
    html += `<optgroup label="${esc(g.rotulo)}">` + g.itens.map((c) => {
      const sel = c.codigo === selecionada && !marcada;
      if (sel) marcada = true;
      return `<option value="${esc(c.codigo)}"${sel ? " selected" : ""}>${esc(c.codigo)} · ${esc(c.descricao)}</option>`;
    }).join("") + "</optgroup>";
  }
  return html;
}

/** CST da classificação: vem da base; se a classificação não estiver carregada, são os 3 primeiros dígitos. */
const cstDe = (cClassTrib) => (classificacoes.find((c) => c.codigo === cClassTrib) || {}).cst || String(cClassTrib || "").slice(0, 3);

/** Todos os NCMs vigentes na data (para o autocompletar). */
async function listaNcm(data) {
  return dadoAberto("/ncm/vigentes?data=" + data).catch(() => []);
}
/** Detalhe de um NCM na data: descrição e se paga Imposto Seletivo (com a alíquota, quando a base tiver). */
async function detalheNcm(ncm, data) {
  return dadoAberto(`/ncm?ncm=${encodeURIComponent(ncm)}&data=${data}`).catch(() => null);
}
