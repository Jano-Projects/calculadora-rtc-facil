/* Calculadora RTC Fácil — itens da nota, requisição à calculadora oficial, resposta e a aba Calcular nota.
 * Faz parte da tela: os arquivos web/*.js são carregados em ordem pelo index.html e dividem o mesmo escopo global
 * (sem build). Veja a ordem em web/index.html. */
"use strict";

/* ====================================================================== editor de itens */
/** Item vazio da nota, com um id único na sessão (usado para ligar o item ao seu elemento na tela). */
function novoItem(dados = {}) {
  return {
    descricao: "", tipo: "ncm", codigo: "", cClassTrib: "", valor: "", quantidade: "", unidade: "UN", aliqIS: "",
    ...dados,
    id: estado.seq++,
  };
}

/** Converte uma linha de web/exemplos.js ([descrição, código, cClassTrib, valor, qtd, unidade, IS %, tipo]) em item. */
function itemDeExemplo([descricao, codigo, cClassTrib, valor, quantidade, unidade, aliqIS, tipo]) {
  return novoItem({
    descricao, codigo, cClassTrib, valor, quantidade: quantidade ?? "", unidade: unidade || "UN",
    aliqIS: aliqIS ?? "", tipo: tipo || "ncm",
  });
}

/** Redesenha a lista de itens a partir de estado.itens, reaproveitando o HTML do <select> entre itens iguais. */
function renderizarItens() {
  const lista = $("#lista-itens");
  lista.innerHTML = "";
  $("#itens-vazio").hidden = estado.itens.length > 0;
  const opcoesPorItem = new Map();
  estado.itens.forEach((it, i) => {
    const el = $("#tpl-item").content.firstElementChild.cloneNode(true);
    el.dataset.id = it.id;
    $(".item-num", el).textContent = String(i + 1).padStart(2, "0");
    for (const campo of $$("[data-c]", el)) {
      const c = campo.dataset.c;
      if (c === "cClassTrib") {
        const sug = it.tipo === "ncm" ? classificacoesDoNcm(it.codigo, dataOp()) : [];
        const chave = it.cClassTrib + "|" + sug.map((x) => x.codigo).join(",");
        if (!opcoesPorItem.has(chave)) opcoesPorItem.set(chave, opcoesClassificacao(it.cClassTrib, sug));
        campo.innerHTML = opcoesPorItem.get(chave);
      }
      campo.value = it[c] ?? "";
    }
    atualizarRotulosItem(el, it);
    lista.appendChild(el);
    atualizarDescricaoCodigo(el, it);
  });
  renderizarOperacao(); // a linha do ISS só aparece quando há serviço
}

/** Ajusta o rótulo e o tamanho do campo de código: NCM (mercadoria, 8 dígitos) ou NBS (serviço, 9 dígitos). */
function atualizarRotulosItem(el, it) {
  $(".rot-codigo", el).textContent = it.tipo === "nbs" ? "NBS (9 dígitos)" : "NCM (8 dígitos)";
  $("[data-c=codigo]", el).maxLength = it.tipo === "nbs" ? 9 : 8;
}

/* ---------------------------------------------------------------- Imposto Seletivo (IS)
 * A base oficial marca o IS a partir de 01/01/2027, mas deixa a alíquota em branco: quem usa precisa informá-la.
 * A MP 1.399/2026 (art. 19) fixou as alíquotas de 2027 e determinou que elas só produzem efeitos a partir de
 * 02/02/2027. Entre 01/01 e 01/02/2027 a calculadora oficial ainda exige o grupo do IS; esta tela o envia com
 * alíquota zero, que é o que a MP determina, e avisa. */
const INICIO_IS = PARAMETROS.impostoSeletivo.inicio;
const SUGESTOES_IS = PARAMETROS.impostoSeletivo.sugestoes.map((x) => ({ ...x, re: new RegExp(x.ncm) }));

/** Alíquota do IS sugerida para o NCM (web/parametros.js), nos casos em que a lei leva a uma alíquota só, sem
 *  depender de teor alcoólico, porte do produtor, cilindrada ou eficiência do veículo. São sugestões: o campo
 *  continua editável e, se a base oficial trouxer a alíquota, ela é usada no lugar desta. */
function sugestaoIS2027(ncm) {
  return SUGESTOES_IS.find((x) => x.re.test(ncm))?.valor ?? null;
}
/** "bebidas açucaradas 2,6%, cerveja de malte 4,2%": os exemplos das sugestões, para os textos de ajuda. */
const exemplosIS = () => SUGESTOES_IS.map((x) => `${x.produto} ${pct(x.valor, 1)}`).join(", ");
/** "2 de fevereiro de 2027": o início do IS por extenso. */
const inicioISExtenso = () => new Date(INICIO_IS + "T12:00").toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });

/** Data usada para saber se o produto paga Imposto Seletivo: o IS só existe a partir de 2027. */
const dataReferenciaIS = (d) => (anoDe(d) >= ANO_ALIQ_OBRIGATORIA ? d : `${ANO_ALIQ_OBRIGATORIA}-01-01`);

/** Detalhe do NCM na base oficial se ele paga Imposto Seletivo na data (ou em 2027, para datas anteriores); senão, null. */
async function pagaImpostoSeletivo(ncm, data) {
  if (!/^\d{8}$/.test(ncm)) return null;
  const det = await detalheNcm(ncm, dataReferenciaIS(data));
  return det && det.tributadoPeloImpostoSeletivo ? det : null;
}

/** Depois de digitar o código: mostra a descrição do NCM, atualiza as classificações sugeridas e, se o produto
 *  paga Imposto Seletivo, mostra o campo do IS já preenchido quando houver alíquota oficial ou sugerida. */
async function atualizarDescricaoCodigo(el, it) {
  const desc = $(".desc-codigo", el);
  const caixaIS = $(".caixa.is", el);
  desc.textContent = "";
  caixaIS.hidden = true;
  renderizarAssistente(el, it);
  if (it.tipo !== "ncm" || !/^\d{8}$/.test(it.codigo)) return;
  const d = dataOp();
  const select = $("[data-c=cClassTrib]", el);
  if (document.activeElement !== select) select.innerHTML = opcoesClassificacao(it.cClassTrib, classificacoesDoNcm(it.codigo, d));
  const lista = await listaNcm(d);
  const achado = lista.find((n) => n.ncm === it.codigo);
  desc.textContent = achado ? semTags(achado.descricao) : "NCM não encontrado nesta data";
  // O campo do IS aparece sempre que o produto paga IS (mesmo com a data em 2026): ele é usado nas datas de 2027 em diante
  const det = await pagaImpostoSeletivo(it.codigo, d);
  if (det) {
    caixaIS.hidden = false;
    // Ordem de preferência: o que a pessoa digitou > alíquota da base oficial > sugestão pela MP 1.399/2026
    if (it.aliqIS === "") {
      const oficial = det.aliquotaAdValorem !== null && det.aliquotaAdValorem !== undefined ? det.aliquotaAdValorem : null;
      const sugerida = oficial ?? sugestaoIS2027(it.codigo);
      if (sugerida !== null) {
        it.aliqIS = sugerida;
        $("[data-c=aliqIS]", el).value = it.aliqIS;
        salvar();
      }
    }
    caixaIS.title = anoDe(d) < ANO_ALIQ_OBRIGATORIA
      ? "Não entra no cálculo desta data (o Imposto Seletivo começa em 2027), mas é usado na aba Comparar datas."
      : d < INICIO_IS
        ? `Pela MP 1.399/2026, o Imposto Seletivo só é cobrado a partir de ${inicioISExtenso()}: nesta data ele entra com alíquota zero.`
        : `Alíquota do Imposto Seletivo do produto. Para 2027, veja a MP 1.399/2026 (ex.: ${exemplosIS()}).`;
  }
}

/** Mostra, abaixo do item, as classificações que a base oficial vincula ao NCM, e avisa sobre combinações inválidas. */
function renderizarAssistente(el, it) {
  const box = $(".assistente-class", el);
  box.innerHTML = "";
  if (it.tipo !== "ncm") {
    if (/^\d{9}$/.test(it.codigo) && !it.cClassTrib) box.innerHTML = `<p>Para serviços, escolha a classificação na lista. Em geral, <code>000001</code> (tributação integral) quando não há benefício.</p>`;
    return;
  }
  if (!/^\d{8}$/.test(it.codigo)) return;
  if (!relacao) {
    box.innerHTML = `<p>Sugestões automáticas indisponíveis nesta instalação. Escolha a classificação na lista.</p>`;
    return;
  }
  const d = dataOp();
  const sug = classificacoesDoNcm(it.codigo, d);
  const integral = classificacao("000001");
  const botao = (codigo, titulo, detalhe, dica) => `<button type="button" class="sug" data-class="${esc(codigo)}" aria-pressed="${it.cClassTrib === codigo}" title="${esc(dica || "")}">
      <code>${esc(codigo)}</code>${esc(titulo)}${detalhe}</button>`;
  let html = "";
  const escolhida = sug.find((s) => s.codigo === it.cClassTrib);
  if (escolhida && !it.verOpcoes) {
    // já escolheu uma classificação vinculada: só confirma, sem ocupar espaço
    const a = escolhida.anexos[0];
    html += `<p class="ok-class">✓ ${esc(it.cClassTrib)} está vinculada a este NCM${a ? ` (Anexo ${esc(a.numero)}, item ${esc(a.item)})` : ""}.
      <button type="button" class="link-btn" data-ver-opcoes>${sug.length > 1 ? `Ver as outras ${sug.length - 1} opções` : "Ver detalhes"}</button></p>`;
  } else if (sug.length) {
    html += `<p>Classificações vinculadas a este NCM na base oficial. Escolha a que corresponde à sua operação:</p><div class="sugs">`;
    for (const s of sug) {
      const c = classificacao(s.codigo);
      const red = c.reducao ? ` <span class="red">redução de ${pct(c.reducao, 0)}</span>` : "";
      const a = s.anexos[0];
      const anexo = a ? `<span class="anexo">Anexo ${esc(a.numero)}, item ${esc(a.item)}: ${esc(a.texto.length > 110 ? a.texto.slice(0, 110) + "…" : a.texto)}</span>` : "";
      html += botao(s.codigo, c.descricao, red + anexo, s.anexos.map((x) => `Anexo ${x.numero}, item ${x.item}: ${x.texto}`).join("\n"));
    }
    if (integral) html += botao("000001", "Tributação integral", `<span class="anexo">quando a operação não se enquadra em nenhum benefício acima</span>`);
    html += `</div>`;
  } else if (integral) {
    if (!it.cClassTrib) {
      it.cClassTrib = "000001";
      const sel = $("[data-c=cClassTrib]", el);
      sel.innerHTML = opcoesClassificacao("000001");
      salvar();
    }
    html += `<p class="${it.cClassTrib === "000001" ? "ok-class" : ""}">Este NCM não tem benefício vinculado na base oficial, então o normal é <code>000001</code> (tributação integral). Mude só se a operação tiver outro tratamento, por exemplo imunidade ou exportação.</p>`;
  }
  // classificação escolhida que exige uma lista de NCMs da qual este não faz parte → a calculadora recusa (REG-011)
  if (it.cClassTrib && relacao.comLista.has(it.cClassTrib) && !sug.some((s) => s.codigo === it.cClassTrib)) {
    html += `<p class="alerta-class">A classificação ${esc(it.cClassTrib)} vale só para os NCMs listados no anexo dela, e este NCM não está na lista. A calculadora vai recusar o item (erro REG-011).</p>`;
  }
  box.innerHTML = html;
}

/** Item de estado.itens correspondente a um elemento .item da tela. */
function itemDoElemento(el) {
  return estado.itens.find((i) => String(i.id) === el.dataset.id);
}

/** Eventos da lista de itens (delegação: um ouvinte para todos os itens): digitação, troca de tipo ou de
 *  classificação, clique numa sugestão e remoção. */
function ligarEditor() {
  const lista = $("#lista-itens");
  lista.addEventListener("input", (ev) => {
    const el = ev.target.closest(".item");
    const c = ev.target.dataset.c;
    if (!el || !c) return;
    const it = itemDoElemento(el);
    it[c] = ev.target.value;
    ev.target.closest(".caixa")?.classList.remove("invalida");
    if (c === "codigo") {
      ev.target.value = it.codigo = ev.target.value.replace(/\D/g, "");
      sugerirNcm(ev.target, it);
      atualizarDescricaoCodigo(el, it);
    }
    salvar();
  });
  lista.addEventListener("change", (ev) => {
    const el = ev.target.closest(".item");
    if (!el) return;
    const it = itemDoElemento(el);
    if (ev.target.dataset.c === "tipo") {
      it.tipo = ev.target.value;
      atualizarRotulosItem(el, it);
      atualizarDescricaoCodigo(el, it);
    }
    if (ev.target.dataset.c === "cClassTrib") renderizarAssistente(el, it);
    salvar();
  });
  lista.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-ver-opcoes]")) {
      const el = ev.target.closest(".item");
      const it = itemDoElemento(el);
      it.verOpcoes = true;
      renderizarAssistente(el, it);
      return;
    }
    const sug = ev.target.closest(".sug");
    if (sug) {
      const el = sug.closest(".item");
      const it = itemDoElemento(el);
      it.cClassTrib = sug.dataset.class;
      it.verOpcoes = false;
      const select = $("[data-c=cClassTrib]", el);
      select.innerHTML = opcoesClassificacao(it.cClassTrib, classificacoesDoNcm(it.codigo, dataOp()));
      select.closest(".caixa").classList.remove("invalida");
      renderizarAssistente(el, it);
      salvar();
      return;
    }
    if (!ev.target.classList.contains("remover")) return;
    const el = ev.target.closest(".item");
    estado.itens = estado.itens.filter((i) => String(i.id) !== el.dataset.id);
    renderizarItens();
    salvar();
  });
  lista.addEventListener("focusout", () => setTimeout(() => { if (!document.activeElement?.closest("#sugestoes")) fecharSugestoes(); }, 150));
}

/* ---------------------------------------------------------------- autocompletar NCM */
let sugestaoAlvo = null;
/** Autocompletar do NCM: lista até 40 códigos que começam com o que foi digitado. */
async function sugerirNcm(input, it) {
  if (it.tipo !== "ncm" || input.value.length < 2) return fecharSugestoes();
  const lista = await listaNcm(dataOp());
  const q = input.value;
  const achados = lista.filter((n) => n.ncm.startsWith(q)).slice(0, 40);
  if (!achados.length || (achados.length === 1 && achados[0].ncm === q)) return fecharSugestoes();
  mostrarSugestoes(input, achados, (n) => {
    input.value = n.ncm;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (!it.descricao) {
      const el = input.closest(".item");
      it.descricao = semTags(n.descricao).replace(/^[-\s]+/, "").slice(0, 80);
      $("[data-c=descricao]", el).value = it.descricao;
    }
    fecharSugestoes();
    salvar();
  });
}

/** Caixa flutuante de sugestões, posicionada logo abaixo do campo. */
function mostrarSugestoes(input, achados, escolher) {
  const box = $("#sugestoes");
  const r = input.getBoundingClientRect();
  box.style.left = window.scrollX + r.left + "px";
  box.style.top = window.scrollY + r.bottom + 4 + "px";
  box.innerHTML = achados.map((n, i) => `<div role="option" data-i="${i}"><code>${esc(n.ncm)}</code>${esc(semTags(n.descricao))}</div>`).join("");
  box.hidden = false;
  sugestaoAlvo = { input, achados, escolher, sel: -1 };
  box.onmousedown = (ev) => {
    const d = ev.target.closest("[data-i]");
    if (d) { ev.preventDefault(); escolher(achados[Number(d.dataset.i)]); }
  };
}
function fecharSugestoes() { $("#sugestoes").hidden = true; sugestaoAlvo = null; }
document.addEventListener("keydown", (ev) => {
  if (!sugestaoAlvo || $("#sugestoes").hidden) return;
  const s = sugestaoAlvo, itens = $$("#sugestoes [data-i]");
  if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
    ev.preventDefault();
    s.sel = Math.max(0, Math.min(itens.length - 1, s.sel + (ev.key === "ArrowDown" ? 1 : -1)));
    itens.forEach((d, i) => d.setAttribute("aria-selected", i === s.sel));
    itens[s.sel]?.scrollIntoView({ block: "nearest" });
  } else if (ev.key === "Enter" && s.sel >= 0) {
    ev.preventDefault();
    s.escolher(s.achados[s.sel]);
  } else if (ev.key === "Escape") fecharSugestoes();
});

/* ====================================================================== montagem da requisição */
/** Arredonda para 2 casas (centavos), meio para cima. EPSILON corrige casos como 1.005 → 1.01. */
const arred2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Valida os itens e devolve o JSON no formato da calculadora oficial (POST /calculadora/regime-geral).
 *
 *  Estrutura enviada (os nomes são os da API oficial):
 *    { id, versao, dhFatoGerador, uf, municipio, itens: [ { numero, ncm|nbs, cst, cClassTrib, baseCalculo,
 *      quantidade?, unidade?, aliquotasNominais?, impostoSeletivo? } ] }
 *  - Até 2026 as alíquotas vêm da base oficial e "aliquotasNominais" não é enviado.
 *  - De 2027 em diante a API exige "aliquotasNominais" (CBS, IBS estadual, IBS municipal) e marca o
 *    resultado como CALCULO_SIMULADO.
 *  - Produto com IS: envia-se o grupo "impostoSeletivo" com a base e o valor do IS, e NÃO a base de CBS/IBS;
 *    a calculadora oficial monta essa base como base do IS + IS (o IS entra na base da CBS e do IBS).
 *
 *  opcoes: { aliquotas, bases, aliqIS, uf, municipio } — usadas pelas abas Comparar e Antes e depois,
 *  que trocam as alíquotas, as bases ou o local sem mexer no que está na tela.
 *  Devolve { erros, avisos, operacao }: com erros a operação não deve ser enviada; avisos são só informativos. */
async function montarOperacao(data, opcoes = {}) {
  const ano = anoDe(data);
  const erros = [];
  const avisos = [];
  let liquidos = 0;
  let aliq = null;
  if (ano >= ANO_ALIQ_OBRIGATORIA) {
    aliq = opcoes.aliquotas || {
      cbs: num($("#aliq-cbs").value), ibsEstadual: num($("#aliq-ibsuf").value), ibsMunicipal: num($("#aliq-ibsmun").value),
    };
    if (aliq.cbs === null || aliq.ibsEstadual === null || aliq.ibsMunicipal === null) erros.push("Informe as alíquotas de CBS e IBS (obrigatórias a partir de 2027).");
  }
  const itens = [];
  for (const [i, it] of estado.itens.entries()) {
    const n = i + 1;
    const rot = `Item ${n}${it.descricao ? " (" + it.descricao + ")" : ""}`;
    const tam = it.tipo === "nbs" ? 9 : 8;
    if (!new RegExp(`^\\d{${tam}}$`).test(it.codigo)) erros.push(`${rot}: o ${it.tipo.toUpperCase()} deve ter ${tam} dígitos.`);
    if (!/^\d{6}$/.test(it.cClassTrib)) erros.push(`${rot}: escolha a classificação tributária.`);
    if (num(it.valor) === null || num(it.valor) < 0) erros.push(`${rot}: informe o valor.`);
    // A aba "Antes e depois" envia bases calculadas (valor sem os tributos atuais); as outras usam o valor digitado
    // Item de NF-e: a base é o valor sem ICMS e PIS/Cofins (it.liq), enquanto o valor não for mudado à mão. No Simples, a base é a receita.
    const daNfe = !opcoes.bases && it.liq !== undefined && num(it.valor) === it.liqDe && !emiteSimples();
    const valor = opcoes.bases ? opcoes.bases[i] : daNfe ? it.liq : num(it.valor);
    if (daNfe && it.liq !== it.liqDe) liquidos++;
    const qtd = num(it.quantidade);
    if (qtd !== null && qtd <= 0) erros.push(`${rot}: a quantidade deve ser maior que zero.`);

    const item = { numero: n, cst: cstDe(it.cClassTrib), cClassTrib: it.cClassTrib };
    item[it.tipo] = it.codigo;
    item.baseCalculo = valor;
    if (qtd !== null) { item.quantidade = qtd; item.unidade = it.unidade || "UN"; }

    if (aliq) {
      item.aliquotasNominais = { cbs: aliq.cbs, ibsEstadual: aliq.ibsEstadual, ibsMunicipal: aliq.ibsMunicipal };
      if (it.tipo === "ncm" && /^\d{8}$/.test(it.codigo)) {
        const det = await pagaImpostoSeletivo(it.codigo, data);
        if (det) {
          let a = opcoes.aliqIS ? opcoes.aliqIS[i] : num(it.aliqIS);
          if (a === null && det.aliquotaAdValorem !== null && det.aliquotaAdValorem !== undefined) a = Number(det.aliquotaAdValorem);
          if (a === null) a = sugestaoIS2027(it.codigo);
          if (data < INICIO_IS) {
            // MP 1.399/2026, art. 19: o IS só produz efeitos a partir de 02/02/2027. A calculadora oficial exige o
            // grupo do IS desde 01/01/2027; mandamos alíquota zero para que ela calcule CBS e IBS sem o IS.
            if (a) avisos.push(`${rot}: o Imposto Seletivo só é cobrado a partir de 2 de fevereiro de 2027 (MP 1.399/2026, art. 19). Nesta data ele entrou com alíquota zero.`);
            a = 0;
          }
          if (a === null) {
            erros.push(`${rot}: este produto paga Imposto Seletivo a partir de 2027. Informe a alíquota no campo "Imposto Seletivo %" do item (para 2027, veja a MP 1.399/2026: ${exemplosIS()}...).`);
          } else if (valor !== null) {
            const imposto = arred2(valor * a / 100);
            delete item.baseCalculo; // a calculadora soma base do IS + IS para chegar à base de CBS/IBS
            item.impostoSeletivo = {
              cst: "000", cClassTrib: "000001", baseCalculo: valor, impostoInformado: imposto,
              ...(qtd !== null ? { quantidade: qtd, unidade: it.unidade || "UN" } : {}),
            };
            item.aliquotasNominais.impostoSeletivo = { adValorem: a };
          }
        }
      }
    }
    itens.push(item);
  }
  if (liquidos) {
    const msg = "Itens da NF-e: CBS e IBS calculados sobre o valor sem ICMS e PIS/Cofins.";
    if (avisos.length) avisos[0] = `${msg} ${avisos[0]}`; else avisos.push(msg);
  }
  if (!itens.length) erros.push("Adicione pelo menos um item.");
  const uf = opcoes.uf || $("#op-uf").value, mun = Number(opcoes.municipio || $("#op-mun").value);
  if (!mun) erros.push("Escolha o município.");
  return {
    erros,
    avisos,
    operacao: {
      id: "calc-rtc-facil-" + Date.now(),
      versao: "1.0.0",
      dhFatoGerador: `${data}T12:00:00-03:00`,
      municipio: mun,
      uf,
      itens,
    },
  };
}

/* ====================================================================== interpretação da resposta */
/** Número de um campo da resposta (que pode vir ausente). */
const n2 = (v) => Number(v || 0);

/** Lê a resposta da calculadora oficial e devolve, por item: base (vBC), alíquota e valor da CBS, valor do IBS
 *  (estadual + municipal), IS, redução, alíquota efetiva, memória de cálculo e erros; e os totais da nota.
 *  Caminhos na resposta: objetos[].tribCalc.IBSCBS.gIBSCBS.{vBC, gCBS, gIBSUF, gIBSMun, vIBS} e objetos[].tribCalc.IS.
 *  Desde a versão oficial 1.7.2, cada total é a soma dos valores exibidos nos itens (sem diferença de centavos). */
function interpretar(resposta, operacao) {
  const itens = (resposta.objetos || []).map((o) => {
    const env = operacao.itens.find((i) => i.numero === o.nObj) || {};
    const orig = estado.itens[o.nObj - 1] || {};
    const ibscbs = o.tribCalc?.IBSCBS;
    const g = ibscbs?.gIBSCBS || {};
    const is = o.tribCalc?.IS;
    const memorias = [];
    for (const m of [is?.memoriaCalculo, g.gCBS?.memoriaCalculo, g.gIBSUF?.memoriaCalculo, g.gIBSMun?.memoriaCalculo]) if (m && !memorias.includes(m)) memorias.push(m);
    const valor = env.impostoSeletivo ? n2(env.impostoSeletivo.baseCalculo) : n2(env.baseCalculo);
    return {
      numero: o.nObj,
      descricao: orig.descricao || "",
      codigo: env.ncm || env.nbs || "",
      cClassTrib: env.cClassTrib,
      valor,
      estado: o.estadoItem || (ibscbs || is ? "CALCULADO" : "—"),
      erros: o.erros || [],
      vBC: n2(g.vBC),
      pCBS: n2(g.gCBS?.pCBS),
      red: n2(g.gCBS?.gRed?.pRedAliq),
      pEfet: g.gCBS?.gRed ? n2(g.gCBS.gRed.pAliqEfet) : n2(g.gCBS?.pCBS),
      cbs: n2(g.gCBS?.vCBS),
      ibs: n2(g.vIBS ?? (n2(g.gIBSUF?.vIBSUF) + n2(g.gIBSMun?.vIBSMun))),
      is: n2(is?.vIS),
      pIS: is ? n2(is.pIS) : null,
      memorias,
    };
  });
  const soma = (k) => arred2(itens.reduce((a, i) => a + (i.erros.length ? 0 : i[k]), 0));
  const tot = { valor: soma("valor"), cbs: soma("cbs"), ibs: soma("ibs"), is: soma("is") };
  const t = resposta.total?.tribCalc;
  if (t?.IBSCBSTot) {
    tot.cbs = n2(t.IBSCBSTot.gCBS?.vCBS ?? tot.cbs);
    tot.ibs = n2(t.IBSCBSTot.gIBS?.vIBS ?? tot.ibs);
  }
  if (t?.ISTot) tot.is = n2(t.ISTot.vIS);
  tot.tributos = arred2(tot.cbs + tot.ibs + tot.is);
  return { itens, tot, comErro: itens.filter((i) => i.erros.length).length };
}

/** Situação de cada item na resposta oficial → texto e cor do selo. CALCULO_SIMULADO = usou alíquotas informadas. */
const nomeEstado = {
  CALCULADO: ["Calculado", "ok"], CALCULO_SIMULADO: ["Simulado", "sim"], INCONSISTENCIA_ENTRADA: ["Erro nos dados", "erro"],
  NAO_IMPLEMENTADO: ["Não implementado", "erro"], FALHA_TECNICA: ["Falha técnica", "erro"],
  // calculadora oficial do Simples Nacional e estados próprios desta tela
  NAO_CALCULADO: ["Não calculado", "erro"], ESTIMADO: ["Estimado", "sim"], SIMPLES_SEM_TESTE: ["Simples: sem destaque", "sim"],
};
const selo = (e) => { const [t, c] = nomeEstado[e] || [e, ""]; return `<span class="selo ${c}">${esc(t)}</span>`; };

/* ====================================================================== feedback de espera */
/** Liga ou desliga o "trabalhando" de uma linha de status (1.13): um círculo girando ao lado do texto, para
 *  um cálculo demorado não parecer travado. O botão da ação já fica desabilitado enquanto isso. */
function trabalhando(st, ligado) {
  if (!st) return;
  st.classList.toggle("trabalhando", ligado);
  st.setAttribute("aria-busy", ligado ? "true" : "false");
}

/* ====================================================================== calcular */
/** Botão Calcular: calcula a nota pelo regime de quem emite (calcularNota, em simples.js: regime regular pela
 *  rota de observabilidade, que devolve também a memória de cálculo; Simples pela calculadora do Simples) e mostra
 *  o cupom e o detalhamento. */
async function calcular() {
  const st = $("#calc-status");
  const btn = $("#btn-calcular");
  $$(".caixa.invalida").forEach((c) => c.classList.remove("invalida"));
  st.className = "calc-status";
  st.textContent = "Calculando...";
  trabalhando(st, true);
  btn.disabled = true;
  try {
    const data = dataOp();
    const { erros, avisos, resultado, enviado, recebido, aviso } = await calcularNota(data);
    if (erros.length) {
      st.className = "calc-status erro";
      st.textContent = erros[0] + (erros.length > 1 ? ` (+${erros.length - 1} pendência${erros.length > 2 ? "s" : ""})` : "");
      marcarInvalidos();
      return;
    }
    estado.ultimoCalculo = { enviado, recebido, resultado, aviso, data };
    renderizarCupom(estado.ultimoCalculo);
    renderizarDetalhe(resultado);
    st.textContent = resultado.comErro ? `${resultado.comErro} item(ns) com erro — veja o detalhamento.` : "Pronto.";
    if (avisos.length) st.textContent += " " + avisos[0] + (avisos.length > 1 ? ` (o mesmo vale para mais ${avisos.length - 1} item(ns))` : "");
    if (resultado.comErro) st.className = "calc-status erro";
  } catch (e) {
    st.className = "calc-status erro";
    st.textContent = e.message;
    estado.ultimoCalculo = { enviado: null, recebido: e.corpo || e.message };
  } finally {
    trabalhando(st, false);
    btn.disabled = false;
  }
}

/** Marca em vermelho os campos que impediram o cálculo. */
function marcarInvalidos() {
  for (const el of $$("#lista-itens .item")) {
    const it = itemDoElemento(el);
    const tam = it.tipo === "nbs" ? 9 : 8;
    if (!new RegExp(`^\\d{${tam}}$`).test(it.codigo)) $("[data-c=codigo]", el).closest(".caixa").classList.add("invalida");
    if (!/^\d{6}$/.test(it.cClassTrib)) $("[data-c=cClassTrib]", el).closest(".caixa").classList.add("invalida");
    if (num(it.valor) === null) $("[data-c=valor]", el).closest(".caixa").classList.add("invalida");
    const cis = $(".caixa.is", el);
    if (!cis.hidden && num(it.aliqIS) === null) cis.classList.add("invalida");
  }
}

/** Cupom-resumo: valor dos itens, CBS, IBS, IS e a proporção dos tributos novos sobre o valor. */
function renderizarCupom({ resultado: r, data, aviso }) {
  const uf = $("#op-uf").value;
  const mun = $("#op-mun").selectedOptions[0]?.textContent || "";
  const t = r.tot;
  const carga = t.valor ? (t.tributos / t.valor) * 100 : 0;
  const sn = r.modo && r.modo.startsWith("sn-");
  const rotCbs = r.modo === "sn-dentro" ? "CBS (Simples, no DAS)" : "CBS (federal)";
  const rotIbs = r.modo === "sn-dentro" ? "IBS (Simples, no DAS)" : "IBS (estado + município)";
  const fonte = r.modo === "sn-dentro"
    ? (r.itens.some((i) => i.estado === "ESTIMADO") ? "CBS e IBS estimados pelas tabelas da LC 214/2025 (calculadora do Simples indisponível)" : "Calculado pela calculadora oficial do Simples Nacional (Receita Federal)")
    : r.modo === "sn-2026" ? "Simples Nacional: sem CBS e IBS em 2026" : "Calculado pela calculadora oficial da Receita Federal";
  const linhas = r.itens.map((i) => `
    <div class="linha"><span>${String(i.numero).padStart(2, "0")} ${esc((i.descricao || i.codigo).slice(0, 22))}</span><span>${brl(i.valor)}</span></div>`).join("");
  $("#cupom").className = "cupom";
  $("#cupom").innerHTML = `
    <h2>SIMULAÇÃO DE TRIBUTOS</h2>
    <p class="sub">${esc(mun)} / ${esc(uf)} — ${new Date(data + "T12:00").toLocaleDateString("pt-BR")}</p>
    <hr>${linhas}<hr>
    <div class="linha"><span>Valor dos itens</span><span>${brl(t.valor)}</span></div>
    <div class="linha cbs"><span>${rotCbs}</span><span>${brl(t.cbs)}</span></div>
    <div class="linha"><span>${rotIbs}</span><span>${brl(t.ibs)}</span></div>
    ${t.is || anoDe(data) >= 2027 ? `<div class="linha is"><span>Imposto Seletivo</span><span>${brl(t.is)}</span></div>` : ""}
    <hr>
    <div class="linha total"><span>Tributos novos</span><span>${brl(t.tributos)}</span></div>
    <div class="carga">${pct(carga)} do valor dos itens</div>
    ${!sn && (aviso || r.itens.some((i) => i.estado === "CALCULO_SIMULADO")) ? `<p class="alerta">Cálculo simulado: usa alíquotas informadas, ainda não definitivas.</p>` : ""}
    ${r.comErro ? `<p class="alerta erro">${r.comErro} item(ns) não entraram no total por erro nos dados.</p>` : ""}
    ${blocoDasCupom(r, data)}
    <p class="sub">${fonte}</p>`;
  $("#cupom-acoes").hidden = false;
}

/** Tabela por item; clicar numa linha mostra a memória de cálculo devolvida pela calculadora oficial. */
function renderizarDetalhe(r) {
  const tab = $("#tab-detalhe");
  const temIS = r.itens.some((i) => i.is || i.pIS !== null);
  let html = `<thead><tr><th>#</th><th>Item</th><th>Código</th><th>cClassTrib</th><th class="n">Valor</th>
    <th class="n">Redução</th><th class="n">CBS efetiva</th><th class="n">CBS</th><th class="n">IBS</th>${temIS ? '<th class="n">IS</th>' : ""}<th>Situação</th></tr></thead><tbody>`;
  for (const i of r.itens) {
    html += `<tr class="clicavel" data-n="${i.numero}" title="Clique para ver a memória de cálculo">
      <td>${i.numero}</td><td>${esc(i.descricao)}</td><td>${esc(i.codigo)}</td><td>${esc(i.cClassTrib)}</td>
      <td class="n">${brl(i.valor)}</td><td class="n">${i.erros.length ? "—" : pct(i.red)}</td>
      <td class="n">${i.erros.length ? "—" : pct(i.pEfet)}</td><td class="n">${brl(i.cbs)}</td><td class="n">${brl(i.ibs)}</td>
      ${temIS ? `<td class="n">${i.pIS !== null ? brl(i.is) : "—"}</td>` : ""}<td>${selo(i.estado)}</td></tr>
      <tr class="memoria" data-m="${i.numero}" hidden><td></td><td colspan="${temIS ? 10 : 9}">
        ${i.erros.map((e) => `<p class="erro-item"><strong>${esc(e.code || "")} ${esc(e.title || "")}</strong> — ${esc(e.detail || "")}</p>`).join("")}
        ${i.memorias.map((m) => `<p>${esc(m)}</p>`).join("") || (i.erros.length ? "" : "<p>Sem memória de cálculo.</p>")}
      </td></tr>`;
  }
  const t = r.tot;
  html += `</tbody><tfoot><tr><td></td><td colspan="3">Total</td><td class="n">${brl(t.valor)}</td><td></td><td></td>
    <td class="n">${brl(t.cbs)}</td><td class="n">${brl(t.ibs)}</td>${temIS ? `<td class="n">${brl(t.is)}</td>` : ""}<td></td></tr></tfoot>`;
  tab.innerHTML = html;
  r.itens.filter((i) => i.erros.length).forEach((i) => { tab.querySelector(`tr[data-m="${i.numero}"]`).hidden = false; });
  $("#detalhe-itens").hidden = false;
}
