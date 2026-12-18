/* Ponte Jano: o Aprendiz comandando esta tela.
 *
 * O painel Java recebe o pedido do Aprendiz (canal 127.0.0.1 com token) e o entrega aqui por
 * /painel/ponte/proximo. Esta tela executa a ação como uma pessoa faria (preenche os campos, troca de aba,
 * calcula e destaca o resultado) e devolve a resposta por /painel/ponte/resposta.
 * Contrato: docs/referencia/ponte.md do Aprendiz. Usa as funções de app.js (carregado antes).
 */
"use strict";

const Ponte = (() => {
  const DATA = /^\d{4}-\d{2}-\d{2}$/;
  const MAX_OPCOES = 8;
  const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const fmtNcm = (n) => (n.length === 8 ? `${n.slice(0, 4)}.${n.slice(4, 6)}.${n.slice(6)}` : n);
  const limpo = (d) => semTags(d).replace(/^[-\s]+/, "").replace(/[:;.]\s*$/, "").trim();

  const ok = (mensagem, resultado = {}) => [200, { ok: true, mensagem, resultado }];
  const falha = (status, codigo, mensagem, extra = {}) => [status, { ok: false, erro: { codigo, mensagem, ...extra } }];

  /* ------------------------------------------------------------------ NCM pelo nome */
  /** NCMs de 8 dígitos com uma descrição que se entende sozinha ("Outros" ganha o nome da posição). */
  async function ncmsComNome(data) {
    const lista = await listaNcm(data);
    const porCodigo = new Map(lista.map((n) => [String(n.ncm).replace(/\D/g, ""), limpo(n.descricao)]));
    return [...porCodigo].filter(([c]) => c.length === 8).map(([codigo, desc]) => {
      // A lista do motor só tem os códigos de 8 dígitos; as posições e subposições vêm da relação do gerenciador.
      const grupo = (n) => relacao?.grupos?.[codigo.slice(0, n)] && limpo(relacao.grupos[codigo.slice(0, n)]);
      const niveis = [5, 6, 7].map(grupo).filter(Boolean);
      const pais = [grupo(4), ...niveis].filter(Boolean);
      const curta = desc.length < 25 && pais.length ? `${pais[pais.length - 1]} — ${desc}` : desc;
      // "propria": só o item e as subposições, sem a posição (4 dígitos, que lista tudo o que cabe nela) e sem
      // "não X" ("café não torrado" não deve responder a "café torrado").
      const propria = semAcento([...niveis, desc].join(" — ")).replace(/\bnao [a-z]+/g, " ");
      return { codigo, desc: curta, busca: semAcento([...pais, desc].join(" — ")), propria };
    });
  }

  /** Acha o NCM de um item: código (com ou sem pontos), escolha anterior ("1806.31.10 — ...") ou nome. */
  async function resolverItem(texto, data) {
    // A relação NCM × classificação e as classificações da data carregam em segundo plano ao abrir; um pedido
    // logo na abertura as espera, senão a classificação sugerida cairia no padrão (000001).
    if (!relacao) await carregarRelacao();
    if (!classificacoes.length) await carregarClassificacoes(dataOp());
    const ncms = await ncmsComNome(data);
    if (!ncms.length) return { erro: falha(500, "falha_execucao", "A lista de NCM ainda não carregou. Espere a calculadora terminar de preparar e peça de novo.") };
    const digitos = String(texto).replace(/\D/g, "");
    if (digitos.length === 8) {
      const achado = ncms.find((n) => n.codigo === digitos);
      return achado ? { ncm: achado } : { erro: falha(400, "parametro_invalido", `O NCM ${fmtNcm(digitos)} não existe ou não está vigente em ${fmtData(data)}.`, { campo: "item" }) };
    }
    const palavras = semAcento(texto).split(/[^a-z0-9]+/).filter((p) => p.length > 1);
    const temTodas = (txt) => palavras.every((p) => txt.includes(p));
    const proprios = ncms.filter((n) => temTodas(n.propria));
    const achados = proprios.length ? proprios : ncms.filter((n) => temTodas(n.busca));
    if (!achados.length) {
      return { erro: falha(400, "parametro_invalido", `Não achei NCM para "${texto}". Tente outro nome ou informe o código.`, { campo: "item" }) };
    }
    if (achados.length === 1) return { ncm: achados[0] };
    return {
      erro: falha(409, "ambiguo", `Achei ${achados.length} NCMs para "${texto}". Qual deles?`
        + (achados.length > MAX_OPCOES ? ` (mostrando ${MAX_OPCOES}; seja mais específico para ver outros)` : ""), {
        campo: "item",
        opcoes: achados.slice(0, MAX_OPCOES).map((n) => `${fmtNcm(n.codigo)} — ${n.desc}`),
      }),
    };
  }

  /* ------------------------------------------------------------------ ações */
  const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI",
    "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"];
  // "quem compra", nos termos que a pessoa usa → valor do campo da tela
  const CLIENTE = { "consumidor final": "final", consumidor: "final", "pessoa fisica": "final", empresa: "revenda",
    revenda: "revenda", uso: "uso" };
  const NOME_CLIENTE = { final: "consumidor final", revenda: "empresa, para revender", uso: "empresa, para uso ou consumo" };

  /** Origem, destino e quem compra, quando o pedido diz (2.1). Muda o painel "De onde sai e para onde vai". */
  async function aplicarOperacao(p) {
    const uf = (v) => String(v || "").trim().toUpperCase();
    const [ufO, ufD] = [uf(p.origem), uf(p.destino)];
    for (const [campo, v] of [["origem", ufO], ["destino", ufD]]) {
      if (v && !UFS.includes(v)) return { erro: falha(400, "parametro_invalido", `"${v}" não é a sigla de um estado.`, { campo }) };
    }
    const cliente = p.cliente ? CLIENTE[semAcento(p.cliente)] : null;
    if (p.cliente && !cliente) return { erro: falha(400, "parametro_invalido", "Quem compra: consumidor final, empresa ou uso.", { campo: "cliente" }) };
    const vendedor = p.quem_vende ? { industria: "industria", comercio: "comercio" }[semAcento(p.quem_vende)] : null;
    if (p.quem_vende && !vendedor) return { erro: falha(400, "parametro_invalido", "Quem vende: indústria ou comércio.", { campo: "quem_vende" }) };
    if (vendedor) { $("#ad-vendedor").value = vendedor; $("#ad-vendedor").dispatchEvent(new Event("change")); }
    if (!ufO && !ufD && !cliente) return {};
    // Só o destino: a origem continua a da tela (a empresa de quem usa). Só a origem: o destino continua.
    const origemAntes = operacaoDaTela().ufO;
    if (ufD && ufD !== $("#op-uf").value) { $("#op-uf").value = ufD; await carregarMunicipios(ufD); }
    const origem = ufO || origemAntes;
    await definirOrigem(origem === $("#op-uf").value ? "" : origem);
    if (cliente) $("#op-cliente").value = cliente;
    await aoMudarOperacao(true);
    return {};
  }

  /** "De SP para BA, consumidor final" ou "em São Paulo/SP": o local que a tela está usando. */
  function localDaTela() {
    const op = operacaoDaTela();
    const onde = op.ufO !== op.ufD ? `de ${op.ufO} para ${op.ufD}` : `dentro de ${op.ufD}`;
    return `${onde}, quem vende: ${vendeComercio() ? "comércio" : "indústria"}, quem compra: ${NOME_CLIENTE[op.cliente] || op.cliente}`;
  }

  /** Troca a nota pelo produto do pedido (guardando a anterior), com valor de R$ 100,00. */
  async function notaDoProduto(item, data) {
    const { ncm, erro } = await resolverItem(item, data);
    if (erro) return { erro };
    const sugeridas = classificacoesDoNcm(ncm.codigo, data);
    const cClassTrib = sugeridas.length ? sugeridas[0].codigo : "000001";
    if (estado.itens.length) Ponte.notaGuardada = estado.itens.map((i) => ({ ...i }));
    estado.itens = [novoItem({ descricao: ncm.desc.slice(0, 80), tipo: "ncm", codigo: ncm.codigo, cClassTrib, valor: 100, quantidade: 1 })];
    renderizarItens();
    const outras = sugeridas.length > 1 ? `\nUsei a classificação ${cClassTrib}; há ${sugeridas.length - 1} outra(s) possível(is) para este NCM. Confira na aba Calcular nota.` : "";
    return { ncm, cClassTrib, outras };
  }

  /** Antigos e novos de uma data, numa linha: "ICMS R$ 18,00, PIS/Cofins R$ 9,25 → CBS R$ 10,40...". */
  function linhaTodos(t) {
    const partes = (lista) => lista.filter(([, v]) => v > 0.004).map(([n, v]) => `${n} ${brl(v)}`).join(", ");
    const antigos = partes([["ICMS", t.icms], ["DIFAL", t.difal], ["ICMS-ST", t.st], ["ISS", t.iss], ["PIS/Cofins", t.pc], ["IPI", t.ipi]]);
    const novos = partes([["CBS", t.cbs], ["IBS", t.ibs], ["IS", t.is]]);
    if (!antigos && !novos) return "nenhum tributo sobre o consumo (R$ 0,00)";
    return `**${brl(t.total)}** em todos os tributos`
      + (antigos ? ` (antigos: ${antigos}` : " (")
      + (novos ? `${antigos ? "; " : ""}novos${t.teste ? ", de teste" : ""}: ${novos}` : "") + ")";
  }

  const tributosDe = (t) => ({ total: t.total, antigos: t.antigos, novos: t.novos, icms: t.icms, difal: t.difal, iss: t.iss,
    pis_cofins: t.pc, ipi: t.ipi, icms_st: t.st, cbs: t.cbs, ibs: t.ibs, is: t.is, teste: !!t.teste, simples: !!t.simples });

  async function compararTributacao(p) {
    const { item, data_1: d1, data_2: d2 } = p;
    if (!item) return falha(400, "parametro_ausente", "Falta o produto.", { campo: "item" });
    for (const [campo, d] of [["data_1", d1], ["data_2", d2]]) {
      if (!DATA.test(String(d || ""))) return falha(400, "parametro_invalido", "Data inválida.", { campo });
    }
    const local = await aplicarOperacao(p);
    if (local.erro) return local.erro;
    const nota = await notaDoProduto(item, d2);
    if (nota.erro) return nota.erro;
    const { ncm, cClassTrib, outras } = nota;
    $("#cmp-a").value = d1;
    $("#cmp-b").value = d2;
    estado.ultimaComparacao = null;
    trocarAba("comparar");
    await comparar();

    const r = estado.ultimaComparacao;
    if (!r || r.a !== d1 || r.b !== d2) {
      return falha(400, "falha_execucao", $("#cmp-status").textContent || "A comparação não terminou.");
    }
    destacar("#cmp-resultado");
    oferecerRestaurar();
    const t = (x) => x.tot;
    // destacado na nota: CBS e IBS (de teste ou não) e o IS, quando é desta venda (no comércio ele vem no custo)
    const destacado = (x) => arred2(x.cbs + x.ibs + x.is);
    const dif = arred2(destacado(r.tb) - destacado(r.ta));
    const difTodos = r.tb.total - r.ta.total;
    const linha = (d, x) => `${fmtData(d)}: ${linhaTodos(x)}`;
    return ok(
      `${ncm.desc} (NCM ${fmtNcm(ncm.codigo)}), valor líquido de R$ 100,00, ${localDaTela()}:\n`
      + `- ${linha(d1, r.ta)}\n- ${linha(d2, r.tb)}\n`
      + `Diferença em todos os tributos: **${difTodos > 0 ? "+" : ""}${brl(difTodos)}**`
      + ` (só no que a nota destaca de CBS, IBS e IS: ${dif > 0 ? "+" : ""}${brl(dif)}).${outras}\n`
      + (r.ta.antes || r.tb.antes ? "No comércio, o monofásico, o ICMS-ST e o Imposto Seletivo deste produto já vieram pagos pela indústria e não aparecem nesta venda; para vê-los, diga *quem vende: indústria* ou use a aba Antes e depois.\n" : "")
      + "Os tributos novos vêm da calculadora oficial; os antigos são estimados pela tela. O detalhe está na aba Comparar datas.",
      { ncm: ncm.codigo, cClassTrib, data_1: d1, data_2: d2, local: localDaTela(), tributos_1: t(r.ra).tributos, tributos_2: t(r.rb).tributos,
        diferenca: dif, todos_1: tributosDe(r.ta), todos_2: tributosDe(r.tb), diferenca_todos: difTodos },
    );
  }

  /** Ano a ano, de 2026 a 2033 (2.1): o produto do pedido, ou a nota da tela. */
  async function verAnoAAno(p) {
    const local = await aplicarOperacao(p);
    if (local.erro) return local.erro;
    let titulo = `A nota da tela (${estado.itens.length} ${estado.itens.length === 1 ? "item" : "itens"})`, outras = "";
    if (p.item) {
      const nota = await notaDoProduto(p.item, "2027-07-01");
      if (nota.erro) return nota.erro;
      titulo = `${nota.ncm.desc} (NCM ${fmtNcm(nota.ncm.codigo)}), valor líquido de R$ 100,00`;
      outras = nota.outras;
    }
    if (!estado.itens.length) return falha(400, "falha_execucao", "A nota está vazia. Diga o produto: *ano a ano do café de SP para BA*.");
    estado.linhaDoTempo = null;
    trocarAba("comparar");
    await calcularLinhaDoTempo();
    const anos = estado.linhaDoTempo;
    if (!anos) return falha(400, "falha_execucao", $("#cmp-status").textContent || "O ano a ano não terminou.");
    destacar("#linha-tempo");
    oferecerRestaurar();
    const linhas = anos.map((t) => `- ${t.ano}${t.estimado ? " (estimativa)" : ""}: ${linhaTodos(t)}`).join("\n");
    const embutidos = anos.some((t) => t.antes) ? "\nNo comércio, o monofásico, o ICMS-ST e o Imposto Seletivo deste produto já vieram pagos pela indústria e não aparecem nesta venda." : "";
    return ok(`${titulo}, ${localDaTela()}, em 1º de julho de cada ano:\n${linhas}${outras}${embutidos}\n`
      + "A CBS de 2028 em diante e o IBS de 2029 em diante ainda não foram fixados: os anos marcados servem para ver a direção, não para formar preço.",
    { local: localDaTela(), anos: anos.map((t) => ({ ano: t.ano, estimado: !!t.estimado, ...tributosDe(t) })) });
  }

  /** O que a conferência da NF-e aberta encontrou (2.1). Só lê, não muda nada. */
  async function resumirConferencia() {
    const n = estado.nfe, c = estado.nfeConferencia;
    if (!n) return ok("Não há NF-e aberta. Abra o XML na aba Conferir NF-e (ou use **Colar XML**) e peça de novo.", { aberta: false });
    trocarAba("nfe");
    if (!c) return ok("A NF-e está aberta, mas ainda não foi conferida: clique em **Conferir com a calculadora oficial** na aba Conferir NF-e.", { aberta: true, conferida: false });
    const conta = {};
    for (const l of c.linhas || []) conta[l.situacao] = (conta[l.situacao] || 0) + 1;
    const R = regrasDaNota(n);
    const nomes = { confere: "conferem", diverge: "divergem", erro: "com erro", "sem-destaque": "sem destaque", evento: "valor do Simples", "nao-se-aplica": "não se aplicam" };
    const placar = Object.entries(conta).map(([k, v]) => `${v} ${nomes[k] || k}`).join(", ");
    const problemas = (c.linhas || []).filter((l) => l.situacao === "diverge" || l.situacao === "erro").slice(0, 6)
      .map((l) => `- Item ${l.k}: ${l.erros.length ? l.erros[0] : l.div.join("; ")}`);
    const pontos = (c.pontos || []).filter((x) => x.nivel !== "info").slice(0, 6)
      .map((x) => `- ${x.nivel === "corrigir" ? "Corrigir" : "Confirmar"}: ${x.titulo}`);
    destacar("#nfe-resultado");
    return ok(`Conferência pelas regras de ${fmtData(R.data)}${R.simulada ? ` (simulação; a nota foi emitida em ${fmtData(R.emissao)})` : ""}: ${placar}.`
      + (problemas.length ? `\n${problemas.join("\n")}` : "")
      + (pontos.length ? `\n\nOutros pontos da nota:\n${pontos.join("\n")}` : "\n\nNenhum outro ponto a corrigir ou confirmar.")
      + "\n*Diverge* é um sinal para investigar: veja o valor oficial e o **Ver JSON** antes de concluir quem está errado.",
    { aberta: true, conferida: true, data_regras: R.data, simulada: !!R.simulada, situacoes: conta,
      pontos: (c.pontos || []).map((x) => ({ nivel: x.nivel, titulo: x.titulo })) });
  }

  async function consultarNcm(p) {
    const termo = String(p.termo || "").trim();
    if (termo.length < 2) return falha(400, "parametro_ausente", "Falta o nome do produto.", { campo: "termo" });
    const palavras = semAcento(termo).split(/[^a-z0-9]+/).filter((x) => x.length > 1);
    const achados = (await ncmsComNome(dataOp())).filter((n) => palavras.every((x) => n.busca.includes(x)));
    $("#busca-ncm").value = termo;
    trocarAba("consultar");
    destacar("#res-ncm");
    if (!achados.length) return ok(`Não achei NCM para "${termo}". Tente outro nome.`, { ncms: [] });
    const lista = achados.slice(0, MAX_OPCOES).map((n) => `- ${fmtNcm(n.codigo)} — ${n.desc}`).join("\n");
    return ok(`NCMs para "${termo}"${achados.length > MAX_OPCOES ? ` (${MAX_OPCOES} de ${achados.length})` : ""}:\n${lista}`,
      { ncms: achados.slice(0, MAX_OPCOES).map((n) => n.codigo) });
  }

  /** Ação de consulta: o que está na nota da tela e o resultado do último cálculo (só lê, não muda nada). */
  async function resumirNota() {
    const itens = estado.itens || [];
    const uf = $("#op-uf")?.value || "";
    const mun = $("#op-mun")?.selectedOptions[0]?.textContent || "";
    const data = $("#op-data")?.value || "";
    if (!itens.length) return ok("A nota da tela está vazia. Adicione itens na aba Calcular nota, ou peça uma comparação: *qual a diferença de imposto do café entre hoje e 01/03/2027*.", { itens: 0 });
    const valor = (v) => { const n = num(v); return n === null ? "sem valor" : brl(n); };
    const linhas = itens.slice(0, 15).map((i, n) => `- ${String(n + 1).padStart(2, "0")} ${i.descricao || "(sem descrição)"}`
      + ` (${i.tipo === "nbs" ? "NBS" : "NCM"} ${i.codigo || "?"}${i.cClassTrib ? ", classificação " + i.cClassTrib : ""}): ${valor(i.valor)}`);
    let texto = `Nota de ${data ? fmtData(data) : "data não informada"}${mun ? ` em ${mun}/${uf}` : ""}, com ${itens.length} ${itens.length === 1 ? "item" : "itens"}:\n`
      + linhas.join("\n") + (itens.length > 15 ? `\n- … e mais ${itens.length - 15}` : "");
    const c = estado.ultimoCalculo;
    if (c && c.resultado && c.resultado.tot) {
      const t = c.resultado.tot;
      texto += `\n\nÚltimo cálculo (${fmtData(c.data)}): tributos novos de **${brl(t.tributos)}** (CBS ${brl(t.cbs)}, IBS ${brl(t.ibs)}${t.is ? `, IS ${brl(t.is)}` : ""})`
        + (t.valor ? `, ${(t.tributos / t.valor * 100).toFixed(2).replace(".", ",")}% do valor dos itens` : "") + "."
        + (c.resultado.comErro ? ` **${c.resultado.comErro} item(ns) com erro ficaram fora do total**: veja a coluna Situação.` : "")
        + "\nSe você mudou a nota depois, calcule de novo para atualizar.";
    } else {
      texto += "\n\nA nota ainda não foi calculada: clique em **Calcular** na aba Calcular nota.";
    }
    trocarAba("calcular");
    return ok(texto, { itens: itens.length, calculado: !!(c && c.resultado) });
  }

  /** Item da nota a partir do NCM achado, com a classificação sugerida para a data. */
  function itemDoNcm(ncm, data, valor) {
    const sugeridas = classificacoesDoNcm(ncm.codigo, data);
    return { item: novoItem({ descricao: ncm.desc.slice(0, 80), tipo: "ncm", codigo: ncm.codigo,
      cClassTrib: sugeridas.length ? sugeridas[0].codigo : "000001", valor, quantidade: 1 }), sugeridas };
  }

  const numeroDe = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };

  /** Calcula a nota como está na tela (aba Calcular nota) e devolve o resumo. */
  async function calcularNotaDaTela() {
    if (!estado.itens.length) return falha(400, "falha_execucao", "A nota está vazia. Peça antes: adiciona o café na nota com valor 25,90.");
    trocarAba("calcular");
    estado.ultimoCalculo = null;
    await calcular();
    const st = $("#calc-status");
    if (!estado.ultimoCalculo || !estado.ultimoCalculo.resultado) {
      let msg = (st && st.textContent) || "O cálculo não terminou.";
      // Sem alíquota preenchida: diz onde informar, em vez de só repetir a validação.
      if (/alíquotas de CBS e IBS/.test(msg)) {
        msg += ` Para ${anoDe(dataOp())}, a base oficial não traz a alíquota de referência e não há estimativa para`
          + " o que falta: preencha o quadro de alíquotas na aba Calcular nota e peça *calcula a nota*.";
      }
      return falha(400, "falha_execucao", msg);
    }
    destacar("#calc-status");
    return resumirNota();
  }

  /** Calcula um produto numa data: troca a nota pelo item (guardando a anterior) e calcula. */
  async function calcularItem(p) {
    if (!p.item) return falha(400, "parametro_ausente", "Falta o produto.", { campo: "item" });
    if (!DATA.test(String(p.data || ""))) return falha(400, "parametro_invalido", "Data inválida.", { campo: "data" });
    const { ncm, erro } = await resolverItem(p.item, p.data);
    if (erro) return erro;
    if (estado.itens.length) Ponte.notaGuardada = estado.itens.map((i) => ({ ...i }));
    $("#op-data").value = p.data;
    await aoMudarData();   // classificações e alíquotas de referência da nova data, antes de montar o item
    estado.itens = [itemDoNcm(ncm, p.data, 100).item];
    renderizarItens();
    const r = await calcularNotaDaTela();
    if (r[0] === 200 && Ponte.notaGuardada) {
      oferecerRestaurar("#calc-status");
      r[1].mensagem += "\nA nota que estava na tela foi guardada: o botão **Restaurar a nota anterior**, ao lado do resultado, a devolve.";
    }
    return r;
  }

  /** Acrescenta um produto à nota da tela (não apaga os outros itens). */
  async function adicionarItem(p) {
    if (!p.item) return falha(400, "parametro_ausente", "Falta o produto.", { campo: "item" });
    const data = dataOp();
    const { ncm, erro } = await resolverItem(p.item, data);
    if (erro) return erro;
    const valor = numeroDe(p.valor) ?? 100;
    const { item, sugeridas } = itemDoNcm(ncm, data, valor);
    estado.itens.push(item);
    renderizarItens();
    salvar();
    trocarAba("calcular");
    destacar("#lista-itens");
    return ok(`Adicionei **${ncm.desc}** (NCM ${fmtNcm(ncm.codigo)}, classificação ${item.cClassTrib}) com valor ${brl(valor)}`
      + `${numeroDe(p.valor) ? "" : " (valor padrão: diga o valor na frase, como *com valor 25,90*)"}. A nota tem agora ${estado.itens.length} ${estado.itens.length === 1 ? "item" : "itens"}.`
      + (sugeridas.length > 1 ? ` Há ${sugeridas.length - 1} outra(s) classificação(ões) possível(is): confira na nota.` : "")
      + "\nPara calcular, peça: calcula a nota.", { itens: estado.itens.length, ncm: ncm.codigo });
  }

  const ACOES = { comparar_tributacao: compararTributacao, consultar_ncm: consultarNcm, resumir_nota: resumirNota,
    calcular_item: calcularItem, adicionar_item: adicionarItem, calcular_nota: calcularNotaDaTela,
    ver_ano_a_ano: verAnoAAno, resumir_conferencia: resumirConferencia };

  async function executar(textoPedido) {
    let pedido;
    try { pedido = JSON.parse(textoPedido); } catch { return falha(400, "pedido_invalido", "JSON inválido."); }
    const acao = ACOES[pedido && pedido.acao];
    if (!acao) return falha(400, "acao_desconhecida", "Ação não declarada.");
    try {
      const [status, corpo] = await acao(pedido.parametros || {});
      return [status, { id_pedido: pedido.id_pedido ?? null, ...corpo }];
    } catch (e) {
      return falha(500, "falha_execucao", "Erro na calculadora: " + e.message);
    }
  }

  /* ------------------------------------------------------------------ na tela */
  function destacar(sel) {
    const el = $(sel);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.remove("ponte-destaque");
    void el.offsetWidth; // reinicia a animação
    el.classList.add("ponte-destaque");
  }

  function oferecerRestaurar(onde = "#cmp-status") {
    if (!Ponte.notaGuardada) return;
    const st = $(onde);
    $("#ponte-restaurar")?.remove();
    const n = Ponte.notaGuardada.length;
    st.insertAdjacentHTML("beforeend", ` <button type="button" class="chip" id="ponte-restaurar">Restaurar a nota anterior (${n} ${n === 1 ? "item" : "itens"})</button>`);
    $("#ponte-restaurar").addEventListener("click", () => {
      estado.itens = Ponte.notaGuardada;
      Ponte.notaGuardada = null;
      renderizarItens();
      salvar();
      trocarAba("calcular");
    }, { once: true });
  }

  /* ------------------------------------------------------------------ escuta do painel */
  // Identifica esta tela. Ao recarregar ou fechar, ela avisa o painel: a espera dela que ainda estiver aberta
  // lá devolve à fila o pedido que chegar, em vez de entregá-lo a uma tela que já não existe.
  const TELA = Math.random().toString(36).slice(2, 10);
  addEventListener("pagehide", () => navigator.sendBeacon("/painel/ponte/saindo?tela=" + TELA));

  async function escutar() {
    for (;;) {
      try {
        const r = await fetch("/painel/ponte/proximo?tela=" + TELA, { cache: "no-store" });
        if (r.status === 200) {
          const { interno, pedido } = await r.json();
          const [status, corpo] = await executar(pedido);
          await fetch(`/painel/ponte/resposta?interno=${encodeURIComponent(interno)}&status=${status}`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo),
          });
        } else if (r.status !== 204) {
          await new Promise((ok) => setTimeout(ok, 5000));
        }
      } catch {
        await new Promise((ok) => setTimeout(ok, 5000)); // painel encerrado ou reiniciando
      }
    }
  }

  const PAGINA_DO_APRENDIZ = "https://github.com/Jano-Projects/aprendiz-dev/releases/latest";

  /** Sem o Aprendiz: explica o que é e oferece instalar (a calculadora baixa o instalador oficial e o abre)
   *  ou a página para baixar. Na primeira abertura sem o Aprendiz, a mesma janela aparece uma vez sozinha. */
  function oferecerAprendiz(estado, primeiraVez) {
    const dlg = document.createElement("dialog");
    dlg.className = "dlg dlg-estreito";
    dlg.innerHTML = `<form method="dialog" class="dlg-topo"><strong>O Aprendiz não está instalado</strong>
        <button class="btn btn-sec" value="fechar">Fechar</button></form>
      <div class="dlg-corpo">
        <p>O <strong>Aprendiz</strong> é o assistente do Projeto Jano: executa os seus pedidos aqui na calculadora
        (<em>compara o café entre hoje e 01/03/2027</em>, <em>adiciona o chocolate na nota</em>) e tira dúvidas sobre
        a reforma, em português e sem internet. É gratuito e roda só neste computador.</p>
        <p class="aprendiz-situacao" role="status"></p>
        <p class="aprendiz-botoes" style="display:flex;gap:8px;flex-wrap:wrap"></p>
        <details><summary>Já instalei e ele não aparece</summary><p>Abra o Aprendiz uma vez pelo menu do sistema e
        tente de novo. Procurei o aviso de instalação dele em:</p><pre></pre></details>
      </div>`;
    dlg.querySelector("pre").textContent = (estado.procurei || []).join("\n");
    const situacao = dlg.querySelector(".aprendiz-situacao");
    const botoes = dlg.querySelector(".aprendiz-botoes");
    const botao = (texto, classe, acao) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn " + classe; b.textContent = texto;
      b.addEventListener("click", acao);
      botoes.append(b);
      return b;
    };
    if (estado.pode_instalar) {
      const instalar = botao("Instalar o Aprendiz", "", async () => {
        instalar.disabled = true;
        try { await fetch("/painel/ponte/instalar-assistente", { method: "POST" }); } catch { /* o acompanhamento avisa */ }
        acompanhar();
      });
    }
    botao("Baixar pela página", "btn-sec", () => window.open(PAGINA_DO_APRENDIZ, "_blank", "noopener"));
    if (primeiraVez) {
      botao("Não perguntar de novo", "btn-sec", () => {
        try { localStorage.setItem("aprendiz-nao-oferecer", "1"); } catch { /* sem armazenamento: só fecha */ }
        dlg.close();
      });
    }
    async function acompanhar() {
      for (;;) {
        let e = {};
        try { e = await (await fetch("/painel/ponte/assistente", { cache: "no-store" })).json(); } catch { /* tenta de novo */ }
        const inst = e.instalacao || {};
        situacao.textContent = inst.mensagem || "Instalando...";
        trabalhando(situacao, true);
        if (e.disponivel || inst.estado === "pronto" || inst.estado === "falhou") trabalhando(situacao, false);
        if (e.disponivel || inst.estado === "pronto") {
          situacao.textContent = e.disponivel ? "Pronto: o Aprendiz está instalado. Clique em Perguntar ao Aprendiz."
            : inst.mensagem;
          return;
        }
        if (inst.estado === "falhou") {
          botoes.querySelectorAll("button")[0].disabled = false;
          return;
        }
        await new Promise((ok) => setTimeout(ok, 2000));
      }
    }
    dlg.addEventListener("close", () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  }

  /** Na primeira abertura sem o Aprendiz, oferece instalar uma vez (depois, só pelo botão). */
  async function oferecerNaPrimeiraVez() {
    try {
      if (localStorage.getItem("aprendiz-nao-oferecer") || localStorage.getItem("aprendiz-oferecido")) return;
      const estado = await (await fetch("/painel/ponte/assistente", { cache: "no-store" })).json();
      if (estado.disponivel !== false || estado.oferecer === false) return;
      localStorage.setItem("aprendiz-oferecido", "1");
      oferecerAprendiz(estado, true);
    } catch { /* sem painel ou sem armazenamento: o botão continua oferecendo */ }
  }

  /** Botão "Perguntar ao Aprendiz" no topo, sempre visível (sem o Aprendiz, ele explica como obter). */
  async function mostrarBotao() {
    const b = document.createElement("button");
    b.className = "chip chip-aprendiz";
    b.id = "btn-aprendiz";
    b.title = "Abre o Aprendiz ao lado. Peça, por exemplo: compara o imposto do café entre hoje e 01/03/2027";
    b.textContent = "Perguntar ao Aprendiz";
    b.addEventListener("click", async () => {
      let estado = {};
      try { estado = await (await fetch("/painel/ponte/assistente", { cache: "no-store" })).json(); } catch { /* segue: o abrir avisa */ }
      if (estado.disponivel === false) { oferecerAprendiz(estado, false); return; }
      b.disabled = true;
      b.textContent = "Abrindo o Aprendiz...";
      try {
        const r = await fetch("/painel/ponte/abrir-assistente", { method: "POST" });
        if (!r.ok) {
          const corpo = await r.json().catch(() => ({}));
          window.alert(corpo.erro || "Não consegui abrir o Aprendiz.");
        }
      } catch {
        window.alert("O painel da calculadora não respondeu.");
      } finally {
        setTimeout(() => { b.disabled = false; b.textContent = "Perguntar ao Aprendiz"; }, 3000);
      }
    });
    $("#btn-zerar").before(b);
  }

  return { iniciar() { mostrarBotao(); escutar(); setTimeout(oferecerNaPrimeiraVez, 4000); }, notaGuardada: null, resolverItem, executar };
})();

Ponte.iniciar();
