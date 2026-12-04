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
  async function compararTributacao(p) {
    const { item, data_1: d1, data_2: d2 } = p;
    if (!item) return falha(400, "parametro_ausente", "Falta o produto.", { campo: "item" });
    for (const [campo, d] of [["data_1", d1], ["data_2", d2]]) {
      if (!DATA.test(String(d || ""))) return falha(400, "parametro_invalido", "Data inválida.", { campo });
    }
    const { ncm, erro } = await resolverItem(item, d2);
    if (erro) return erro;

    const sugeridas = classificacoesDoNcm(ncm.codigo, d2);
    const cClassTrib = sugeridas.length ? sugeridas[0].codigo : "000001";
    // A nota atual fica guardada: um clique em "Restaurar" a devolve.
    if (estado.itens.length) Ponte.notaGuardada = estado.itens.map((i) => ({ ...i }));
    estado.itens = [novoItem({ descricao: ncm.desc.slice(0, 80), tipo: "ncm", codigo: ncm.codigo, cClassTrib, valor: 100, quantidade: 1 })];
    renderizarItens();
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
    const dif = t(r.rb).tributos - t(r.ra).tributos;
    const linha = (d, x) => `${fmtData(d)}: ${brl(t(x).tributos)} (CBS ${brl(t(x).cbs)}, IBS ${brl(t(x).ibs)}${t(x).is ? `, IS ${brl(t(x).is)}` : ""})`;
    const outras = sugeridas.length > 1 ? `\nUsei a classificação ${cClassTrib}; há ${sugeridas.length - 1} outra(s) possível(is) para este NCM. Confira na aba Calcular nota.` : "";
    return ok(
      `${ncm.desc} (NCM ${fmtNcm(ncm.codigo)}), item de R$ 100,00:\n`
      + `- ${linha(d1, r.ra)}\n- ${linha(d2, r.rb)}\n`
      + `Diferença: ${dif > 0 ? "+" : ""}${brl(dif)} nos tributos novos.${outras}\n`
      + "O detalhe está na aba Comparar datas.",
      { ncm: ncm.codigo, cClassTrib, data_1: d1, data_2: d2, tributos_1: t(r.ra).tributos, tributos_2: t(r.rb).tributos, diferenca: dif },
    );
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
      // De 2029 em diante a calculadora não estima o IBS: diz onde informar, em vez de só repetir a validação.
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
    calcular_item: calcularItem, adicionar_item: adicionarItem, calcular_nota: calcularNotaDaTela };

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
