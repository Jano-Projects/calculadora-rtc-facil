/* Calculadora RTC Fácil — parâmetros legais que a base oficial da Receita ainda não traz.
 *
 * Toda conta de CBS, IBS e Imposto Seletivo é da calculadora oficial. Mas, para 2027 em diante, ela exige
 * alíquotas que a sua base ainda não tem, e a aba "Antes e depois" precisa dos tributos de hoje. Esses
 * números vêm de leis, resoluções e tabelas públicas que MUDAM. Por isso ficam todos aqui, num lugar só,
 * cada um com:
 *   - "fonte":        de onde veio (lei, artigo, resolução, data);
 *   - "conferido_em": quando alguém conferiu o valor na fonte;
 *   - "revisar_ate":  (quando faz sentido) até quando ele pode ficar sem nova conferência, e "motivo".
 *
 * COMO ATUALIZAR: mude o valor, a fonte e o "conferido_em"; se houver, adie o "revisar_ate". Depois rode
 *     python3 dev/conferir_parametros.py
 * que confere este arquivo, avisa o que venceu e acusa a documentação que ainda cita o valor antigo.
 * O teste diário do GitHub (workflow Motor oficial) roda a mesma conferência: um parâmetro vencido deixa
 * o teste vermelho, e o GitHub avisa por e-mail.
 *
 * O bloco entre PARAMETROS-INICIO e PARAMETROS-FIM é JSON puro (aspas duplas, sem comentários, sem vírgula
 * sobrando), para o script em Python conseguir lê-lo. Explicações vão nos campos "_sobre".
 */
"use strict";

const PARAMETROS = /* PARAMETROS-INICIO */ {
  "cbsReferencia": {
    "_sobre": "Alíquota de referência da CBS de cada ano, fixada pelo Senado por resolução até 15 de dezembro do ano anterior (LC 214/2025, arts. 347 a 349; o TCU calcula, o Senado fixa). Ano sem linha: a tela repete a do último ano fixado e escreve Estimativa. Quando o Senado fixar um ano novo, acrescente uma linha.",
    "prazo_senado": "12-15",
    "anos": {
      "2027": {
        "valor": 10.5,
        "fonte": "A referência foi fixada pelo Senado em 09/12/2026 (Projeto de Resolução 76/2026); o TCU tinha calculado 11,3%.",
        "conferido_em": "2026-12-10"
      }
    }
  },
  "reducaoCbs20272028": {
    "_sobre": "Em 2027 e 2028 a CBS cobrada é a referência menos este tanto de pontos, por causa do IBS de teste.",
    "valor": 0.1,
    "fonte": "LC 214/2025, art. 347",
    "conferido_em": "2026-12-10"
  },
  "ibs20272028": {
    "_sobre": "IBS de teste em 2027 e 2028, que a tela preenche porque a base oficial não traz.",
    "estadual": 0.05,
    "municipal": 0.05,
    "fonte": "Emenda Constitucional 132/2023 (ADCT, art. 127)",
    "conferido_em": "2026-12-10"
  },
  "impostoSeletivo": {
    "_sobre": "A base oficial marca o IS a partir de 01/01/2027, sem alíquota. A tela sugere as alíquotas dos produtos em que a lei leva a um número só e manda alíquota zero antes do início. ncm = expressão regular sobre o NCM sem pontos.",
    "inicio": "2027-02-02",
    "sugestoes": [
      { "ncm": "^22021000$", "valor": 2.6, "produto": "bebidas açucaradas" },
      { "ncm": "^2203", "valor": 4.2, "produto": "cerveja de malte" }
    ],
    "fonte": "MP 1.399/2026 (início pelo art. 19), incorporada ao PL 6.155/2026, aprovado pela Câmara em 09/12/2026 e enviado ao Senado",
    "conferido_em": "2026-12-10",
    "revisar_ate": "2027-01-31",
    "motivo": "confira se o Senado aprovou o PL 6.155/2026 (pacote fiscal) sem mudar as alíquotas e a data de início do IS; até 31/05/2027 o governo deve enviar a lei com as alíquotas de 2028"
  },
  "icmsModal": {
    "_sobre": "Alíquota geral (modal) do ICMS de cada UF, sem fundo de pobreza. Usada como padrão na aba Antes e depois.",
    "valores": {
      "AC": 19, "AL": 20.5, "AM": 20, "AP": 18, "BA": 20.5, "CE": 20, "DF": 20, "ES": 17, "GO": 19,
      "MA": 23, "MG": 18, "MS": 17, "MT": 17, "PA": 19, "PB": 20, "PE": 20.5, "PI": 22.5, "PR": 19.5,
      "RJ": 20, "RN": 20, "RO": 19.5, "RR": 20, "RS": 17, "SC": 17, "SE": 19, "SP": 18, "TO": 20
    },
    "padrao": 18,
    "mudancas": [
      { "uf": "MS", "valor": 19, "desde": "2027-03-11", "fonte": "Lei estadual 6.666, publicada em 11/12/2026, com efeitos após 90 dias" }
    ],
    "fcpGeral": { "RJ": 2, "AL": 1 },
    "fonte": "buscadorncm.com.br/icms",
    "conferido_em": "2026-11-16",
    "revisar_ate": "2027-01-31",
    "motivo": "os estados costumam mudar a alíquota modal na virada do ano"
  },
  "icmsBaseCbsIbs": {
    "_sobre": "Estados cujo fisco já respondeu que CBS e IBS entram na base do ICMS de 2027 em diante (em 2026, ficam fora). Nos outros, a tela começa com 'fora' e a pessoa escolhe. O tema está na Justiça.",
    "dentro": ["SP", "MG", "PR", "PE", "AL", "DF", "RS", "ES", "SC"],
    "fonte": "SP: Respostas à Consulta 32.931/2025, 33.083/2026 e 40.123/2026; MG: Consulta 20/2026; PR: Consulta 48/2026; ES: Parecer Normativo 770/2026; DF: aviso no DODF de 02/03/2026; SC: Ofício GABS/SEF 596/2026; PE, AL e RS: levantamentos de escritórios (dmgsa.com.br e comitetributariobrasileiro.org, 10 e 11/2026). Há disputa judicial em SP, com liminares concedidas e depois suspensas pelo TJSP",
    "conferido_em": "2026-12-17",
    "revisar_ate": "2027-01-31",
    "motivo": "confira se outros estados se manifestaram e se saiu lei ou decisão geral sobre CBS e IBS na base do ICMS"
  },
  "difal": {
    "_sobre": "Base do DIFAL na venda interestadual a consumidor final não contribuinte (LC 190/2022): os estados da lista usam base dupla (ICMS do destino por dentro); os outros, base única. Em 'divergem', as duas fontes consultadas discordam, e a tela avisa.",
    "baseDupla": ["BA", "GO", "MG", "MS", "PB", "PI", "PR", "TO"],
    "divergem": ["BA", "CE", "DF", "GO", "MT", "PB", "SP"],
    "fonte": "brasilnfe.com.br/conceitos-fiscais/difal (revisto em 12/2026), comparado com berga.app/ferramentas/calculadora-difal",
    "conferido_em": "2026-12-17",
    "revisar_ate": "2027-03-31",
    "motivo": "confirme na legislação dos estados em que as fontes divergem e veja se algum mudou a base em 2027"
  },
  "ibsEstimativa": {
    "_sobre": "Alíquota cheia (2033) estimada do IBS, estado + município, para 2029 em diante, até o Senado fixar a referência (LC 214/2025, arts. 361 a 365). parteEstadual é HIPÓTESE desta ferramenta, sem fonte oficial: só reparte o total entre estado e município, não muda a soma.",
    "total": 18.7,
    "parteEstadual": 0.85,
    "fonte": "estimativa da Resolução CGIBS 14/2026; a do Ministério da Fazenda, de 2024, era 17,7%",
    "conferido_em": "2026-12-17",
    "revisar_ate": "2027-08-31",
    "motivo": "veja se o Comitê Gestor ou o TCU publicaram estimativa nova, com a divisão entre estados e municípios"
  },
  "pisCofins": {
    "_sobre": "PIS/Cofins de hoje na aba Antes e depois (eles acabam em 2027).",
    "lucro_real": 9.25,
    "lucro_presumido": 3.65,
    "classificacoes_zero": ["200003", "200014"],
    "fonte": "Leis 10.637/2002 e 10.833/2003 (não cumulativo), Lei 9.718/1998 (cumulativo); alíquota zero da cesta básica e do hortifrúti pela Lei 10.925/2004",
    "conferido_em": "2026-11-16"
  },
  "monofasico": {
    "_sobre": "PIS/Cofins monofásico típico por NCM (alíquota somada, cobrada na indústria), padrão da aba Antes e depois.",
    "regras": [
      { "ncm": "^220[123]", "valor": 13, "produto": "bebidas frias", "fonte": "Lei 13.097/2015 (2,32% + 10,68%)" },
      { "ncm": "^(330[3-7]|3401(1190|2010)|96032100)", "valor": 12.5, "produto": "perfumaria e higiene", "fonte": "Lei 10.147/2000 (2,2% + 10,3%)" },
      { "ncm": "^300[34]", "valor": 12, "produto": "medicamentos", "fonte": "Lei 10.147/2000 (2,1% + 9,9%)" }
    ],
    "conferido_em": "2026-11-16"
  }
} /* PARAMETROS-FIM */;
