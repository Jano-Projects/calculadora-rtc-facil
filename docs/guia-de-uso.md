# Guia de uso

> Antes de usar os resultados, leia os [pontos de atenção](pontos-de-atencao.md). Para entender CBS, IBS, Imposto Seletivo e o cronograma, veja [entenda a reforma](entenda-a-reforma.md).

## A tela

| Aba | Para que serve |
|---|---|
| **Calcular nota** | Montar uma nota com seus itens e calcular CBS, IBS e Imposto Seletivo. |
| **Comparar datas** | Calcular a mesma nota em duas datas, com os tributos antigos e os novos lado a lado, ou ano a ano de 2026 a 2033. |
| **Antes e depois** | Comparar a carga de hoje (PIS/Cofins, ICMS/ISS, IPI) com a de depois da reforma (CBS, IBS, IS e o ICMS/ISS que fica), com o preço estimado. |
| **Conferir NF-e** | Abrir o XML de uma NF-e ou NFC-e, conferir CBS, IBS e Imposto Seletivo destacados contra a calculadora oficial e levar os itens para as outras abas. |
| **Consultar códigos** | Procurar NCM por código ou descrição e ver as classificações tributárias vigentes. |
| **Ajuda** | Manual completo dentro da tela (o que é, como usar, o que cada número significa e de onde vem, como funciona), versão em uso, atualização, registro técnico, API (Swagger) e o botão **Encerrar a calculadora**. |

## Abrir e fechar

- **Instalada:** abra **Calculadora RTC** no Menu Iniciar ou no menu de aplicativos. Para fechar, feche as abas: ela se encerra sozinha 20 minutos depois. Para fechar na hora, use **Encerrar a calculadora** (aba *Ajuda*) ou o atalho *Encerrar a Calculadora RTC* do menu.
- **Portátil:** `iniciar.bat` ou `bash iniciar.sh`. Feche a janela do terminal para encerrar.
- Abrir de novo com a calculadora aberta não cria uma segunda cópia: só abre outra aba na mesma.

Veja os detalhes de instalação no [README](../README.md#como-usar).

## O que vale em todas as abas e o que é de cada aba

| Dado | Onde vale |
|---|---|
| Itens da nota (inclusive a alíquota estimada do Imposto Seletivo de cada item) | Em todas as abas |
| UF e município | Em todas as abas |
| Quem emite a nota (regime regular ou Simples Nacional, receita, atividade, ISS retido, CBS e IBS dentro ou fora do DAS) | Em todas as abas |
| Data | Só na aba onde foi escolhida: o cálculo tem uma data, a comparação tem duas |
| Alíquotas de CBS e IBS (2027 em diante) | Só na aba onde foram preenchidas |
| NF-e aberta | Os itens, a data e o local vão para todas as abas; a conferência fica na aba *Conferir NF-e* |

Na tela, esses dados aparecem com os selos **vale em todas as abas** e **só nesta aba**.

## Operação

- **Data da operação**: define as regras aplicadas. Na API ela corresponde ao campo `dhFatoGerador`.
  - **2026**: ano de teste. CBS de 0,9% e IBS de 0,1%, compensados com PIS/Cofins. As alíquotas vêm da base oficial, e a calculadora **não aceita** alíquotas informadas.
  - **A partir de 2027**: a calculadora oficial **exige** que as alíquotas sejam informadas, e o resultado aparece como *cálculo simulado*. Desde a versão 1.7.2 (e ainda na 1.7.3), a base oficial não traz alíquotas de referência para esses anos. Por isso a tela preenche as alíquotas, **sempre dizendo de onde vêm**: CBS de 10,4% em 2027 (a referência de 10,5% fixada pelo Senado em 09/12/2026, menos 0,1 ponto), a mesma como **estimativa** em 2028 até o Senado fixar a do ano, e IBS de 0,05% + 0,05% em 2027 e 2028, fixados pela Emenda Constitucional 132. De 2029 em diante o IBS é uma **estimativa** (18,7% de alíquota cheia, em degraus), ou a alíquota própria que você informar para o estado e o município. Se a Receita voltar a publicar referências, elas passam a ser usadas automaticamente.
- **Destino** (UF e município): onde o bem é entregue ou o serviço é prestado. É o lugar do IBS.
- **Origem** (UF e município): de quem vende. É o lugar do ICMS e, em regra, do ISS. Se for outro estado, aparecem **Quem compra** (revenda, uso ou consumo, consumidor final) e **Mercadoria** (nacional ou importada), que definem a alíquota interestadual e o DIFAL.
- **Alíquotas próprias**: ISS do município e IBS do estado e do município por ano. Ficam guardadas neste navegador, por local (*Começar do zero* as apaga).

## Quem emite a nota

O regime de quem vende muda a nota. Escolha no painel **Quem emite a nota**, que vale em todas as abas:

- **Regime regular, lucro real ou presumido:** a nota destaca CBS e IBS pela calculadora oficial do regime regular (o lucro real ou presumido só muda os tributos de hoje na aba *Antes e depois*).
- **Simples Nacional:** aparecem os campos do Simples:
  - **Receita bruta dos últimos 12 meses (RBT12):** a mesma que o PGDAS usa no mês. Define a faixa e a alíquota efetiva: (RBT12 × alíquota da faixa − parcela a deduzir) ÷ RBT12.
  - **Atividade dos produtos** (NF-e: 01 a 04, Anexos I e II) e **atividade dos serviços** (NFS-e: 07 a 14, Anexos III, IV e V). A lista vem da calculadora oficial do Simples. Na atividade 09 aparece o **fator "r"**: com 28% ou mais, o serviço vai para o Anexo III; abaixo, para o V.
  - **CBS e IBS de 2027 em diante:** *dentro do DAS* (padrão) ou *por fora*, pelo regime regular.
  - **ISS retido pelo tomador:** a parte do ISS sai do DAS, e a CBS e o IBS usam o par de alíquotas sem redistribuição do ISS.
  - O resumo embaixo mostra, para cada anexo usado, a faixa, a alíquota efetiva do DAS e as alíquotas de CBS e IBS dentro do DAS na data do cálculo.

Com o Simples, cada aba muda assim:

| Data | Nota (cupom) | DAS desta nota |
|---|---|---|
| 2026 | Sem CBS e sem IBS: o teste não vale para o Simples (LC 214/2025, art. 348, III, "c"). O cupom mostra, como referência, o que uma empresa do regime regular destacaria. | Receita × alíquota efetiva, dividido entre IRPJ, CSLL, PIS e Cofins, CPP, ICMS ou ISS (e IPI no Anexo II) |
| 2027 em diante, dentro do DAS | CBS e IBS do Simples, calculados pela **calculadora oficial do Simples Nacional**: base × alíquota efetiva de cada um. Na NFS-e a alíquota vai com 2 casas decimais. | O mesmo total: a parte que era PIS/Cofins vira CBS e um pouco de IBS |
| 2027 em diante, por fora | CBS e IBS cheios, pela calculadora do regime regular (o quadro de alíquotas volta a aparecer) | Sem as partes de CBS e IBS |

Exemplo: serviço de R$ 10.027,50 de uma empresa no Anexo III, 1ª faixa (6%). Em 2026, CBS e IBS zero e DAS de R$ 601,66 (IRPJ 24,07, CSLL 21,06, PIS e Cofins 93,86, CPP 261,12, ISS 201,55). Em 2027, a NFS-e destaca CBS de R$ 93,26 (0,93%) e IBS de R$ 1,00 (0,01%), e o DAS continua em R$ 601,65. O carregamento de exemplo *Serviço de uma microempresa do Simples Nacional* monta esse caso.

Acima de R$ 3,6 milhões (sublimite), ICMS, ISS e IBS saem do DAS e são pagos pelo regime regular (a tela pede as alíquotas para calcular o IBS). Acima de R$ 4,8 milhões a empresa deixa o Simples, e a tela calcula como regime regular. O MEI não está coberto. Se a calculadora oficial do Simples não estiver instalada, a tela calcula pelas mesmas regras, como estimativa (situação *Estimado*), e avisa.

## Itens

| Campo | O que informar |
|---|---|
| Descrição | Só para você se orientar. Não é enviada à calculadora. |
| Tipo | **Produto** (código NCM, 8 dígitos) ou **Serviço** (código NBS, 9 dígitos). |
| NCM / NBS | Digite os primeiros dígitos para ver sugestões. Abaixo do campo aparece a descrição oficial. |
| Classificação tributária | O `cClassTrib`. Define o tratamento, por exemplo `000001` tributação integral, `200003` cesta básica (redução de 100%) ou `200035` higiene e limpeza (redução de 60%). O CST é preenchido automaticamente. Veja como escolher logo abaixo. |
| Valor | Valor do item (base de cálculo). |
| Quantidade e unidade | Opcionais para a maioria dos itens. |
| Imposto Seletivo % (a partir de 2027) | Aparece só nos produtos sujeitos ao IS (bebidas açucaradas e alcoólicas, cigarros, veículos...), mesmo com a data em 2026, porque é usado na comparação com 2027. As alíquotas de 2027 estão na MP 1.399/2026 e variam por produto: veja a [tabela](entenda-a-reforma.md#imposto-seletivo-em-2027). Refrigerantes e bebidas açucaradas (NCM 2202.10.00) já vêm com 2,6%, e cervejas de malte (2203) com 4,2%; nos outros produtos, informe a alíquota. Para datas de 1º de janeiro a 1º de fevereiro de 2027, o IS entra com **zero**, porque pela MP ele só é cobrado a partir de 2 de fevereiro, e um aviso aparece ao lado do botão *Calcular*. |

### Como escolher a classificação tributária

Ao digitar o NCM, aparecem abaixo do item as **classificações vinculadas a esse NCM na base oficial**. Cada uma traz o percentual de redução e o trecho do anexo da LC 214 que a justifica, por exemplo *Anexo I, item 1: Arroz das subposições 1006.20…*. Clique na que corresponde à sua operação.

- **Um NCM pode ter várias opções.** O arroz, por exemplo, aparece na cesta básica (Anexo I), no fornecimento de alimentos (Anexo VII) e em insumos agropecuários (Anexo IX). A escolha depende de quem vende, para quem e para quê. Na venda comum ao consumidor, costuma ser o Anexo I.
- **NCM sem benefício vinculado:** a tela já escolhe `000001` (tributação integral) e avisa. Mude só se a operação tiver outro tratamento, como imunidade ou exportação.
- **Benefícios que não dependem do NCM** (medicamentos registrados na Anvisa, compras governamentais, exportação…) não aparecem nas sugestões. Escolha-os na lista.
- **Classificação que não vale para o NCM:** se você escolher uma classificação com lista própria de NCMs e o item não estiver nela, a tela avisa antes de calcular. Se mesmo assim enviar, a calculadora devolve o erro **REG-011** naquele item e calcula os outros normalmente.

Na dúvida, confira o `cClassTrib` na NF-e do fornecedor ou com o contador.

A relação NCM × classificação é extraída do banco da versão instalada da calculadora oficial. Ela se atualiza sozinha junto com o motor.

### Exemplos prontos

- **Cesta básica completa**: 22 itens em São Paulo/SP, incluindo hortifrúti (Anexo XV) e óleo de soja (Anexo VII, redução de 60%).
- **Compras do dia a dia (com Imposto Seletivo)**: 12 itens com tributação cheia, itens de higiene com redução e bebidas sujeitas ao IS.
- **Serviços de uma empresa do lucro presumido**: 3 serviços (NBS), o caso em que a troca do PIS/Cofins de 3,65% pela CBS mais pesa. Bom para testar a aba *Antes e depois*.
- **Exemplo da documentação oficial**: o mesmo caso do repositório da Receita, em Porto Alegre/RS.

### Salvar e abrir

**Salvar itens** gera um arquivo `.json` com a nota. **Abrir itens ou NF-e** aceita esse arquivo, um JSON no formato da API oficial e o XML de uma NF-e ou NFC-e (nesse caso, a tela vai para a aba *Conferir NF-e*). Os itens também ficam salvos no navegador entre um uso e outro.

### Copiar link

**Copiar link** gera um endereço com a nota inteira dentro dele: itens, local, datas, alíquotas e ajustes do *Antes e depois*. Quem abrir o link numa Calculadora RTC Fácil vê a mesma nota. Os dados não passam por nenhum servidor, porque vão no próprio endereço, e a pessoa precisa ter a ferramenta rodando no computador dela. Se ela usar outra porta, basta trocar o número depois de `localhost:`. A NF-e aberta não vai no link.

### Imprimir ou salvar PDF

As abas *Comparar datas*, *Antes e depois* e *Conferir NF-e* têm o botão **Imprimir ou salvar PDF**. A impressão tira botões e campos de edição e põe no topo a data e a versão do motor. No *Antes e depois*, o quadro **Premissas deste cálculo** registra as hipóteses usadas. Para gerar PDF, escolha "Salvar como PDF" na janela de impressão do navegador.

### Ver ano a ano

Em *Comparar datas*, **Ver ano a ano (2026 a 2033)** calcula a mesma venda em 1º de julho de cada ano da transição, com a origem e o destino escolhidos, e marca os anos que dependem de estimativa.

### Regras usadas na conferência de NF-e

| Opção | Data das regras |
|---|---|
| **Automático** | A de emissão. Em nota de homologação com alíquotas de um ano seguinte, o primeiro dia útil dele (04/01/2027). Nota de produção fica sempre na emissão, com um aviso |
| **Data de emissão** | Sempre a da nota |
| **Outra data** | A que você escolher |

A escolha vale para a nota aberta e para o lote. O resultado traz todos os tributos da nota, os pontos a corrigir ou confirmar e a mesma venda pelas regras de 2026 e pelas de depois.

### Baixar planilha (CSV)

Todas as abas de resultado têm **Baixar planilha (CSV)**, que abre no Excel ou no LibreOffice (separador `;`, vírgula decimal):

| Aba | Uma linha por item, com |
|---|---|
| *Calcular nota* | valor, base de CBS e IBS, redução, alíquota efetiva da CBS, CBS, IBS, Imposto Seletivo e situação; e o total |
| *Comparar datas* | base, CBS, IBS, Imposto Seletivo, ICMS ou ISS, PIS/Cofins e IPI em cada data e as diferenças; e o total |
| *Antes e depois* | preço de hoje, PIS/Cofins, ICMS, IPI e o total de hoje; CBS, IBS, Imposto Seletivo, ICMS e o total de depois; e o preço estimado |
| *Conferir NF-e* | base, CBS, IBS e Imposto Seletivo da nota e da calculadora oficial, situação e o que diverge (no lote, também um CSV com uma nota por linha) |

### Começar do zero

O botão **Começar do zero**, no alto da tela, apaga tudo o que a calculadora guardou neste navegador e recarrega a página:

| É apagado | Continua como está |
|---|---|
| Itens da nota | Motor de cálculo oficial instalado |
| Data, UF e município da operação | Relação de NCM e classificações |
| Datas e alíquotas da aba Comparar datas | Arquivos que você já salvou |
| Ajustes da aba Antes e depois (preço de fábrica, regime, ICMS, monofásico, ST) | |

Antes de apagar, a janela mostra quantos itens existem e oferece **Salvar os itens antes**. O botão **Limpar**, ao lado de *Adicionar item*, é diferente: tira só os itens e mantém as outras escolhas.

Se a tela travar por causa de dados antigos e o botão não responder, abra o endereço com `?limpar` no final, por exemplo `http://localhost:8090/?limpar`. O efeito é o mesmo.

## Resultado

- **Cupom**: total dos itens, CBS, IBS, Imposto Seletivo e o total de tributos novos, com a carga em % do valor.
- **Detalhamento por item**: redução aplicada, alíquota efetiva da CBS, valores e situação de cada item. **Clique numa linha** para ver a *memória de cálculo* oficial, ou seja, o texto da calculadora explicando a conta.
- **Situação**:
  - *Calculado*: cálculo normal.
  - *Simulado*: usou alíquotas informadas (2027 em diante).
  - *Erro nos dados*: o item não entrou no total. O motivo aparece logo abaixo da linha.
  - No Simples: *Simples: sem destaque* (2026), *Estimado* (calculadora do Simples indisponível) e *Não calculado* (atividade que não vale para o documento).
- **DAS desta nota** (só no Simples): a parte da guia que esta nota gera, tributo por tributo, com o anexo, a faixa e a alíquota efetiva.
- **Baixar planilha (CSV)**: abre no Excel ou no LibreOffice (separador `;`).
- **Ver JSON**: mostra exatamente o que foi enviado e recebido da calculadora oficial. Serve para conferir integrações e para homologação de ERP.

## Comparar datas

Mostra **todos os tributos** da mesma nota em duas datas, antigos e novos, sobre o mesmo valor líquido: o que sai, o que fica e o que entra. Usa os itens, a origem e o destino da aba *Calcular nota*. O resumo da nota aparece no topo, com um botão para voltar e editar. As datas e as alíquotas são próprias desta aba: para datas a partir de 2027, os campos de CBS e IBS aparecem ao lado da data, já preenchidos (com estimativa, quando a base oficial não tem o valor). Se algum item paga Imposto Seletivo, aparece também o quadro **Imposto Seletivo**, com a alíquota de cada um (a da MP, quando a tela a conhece, ou a que você informou). O mesmo valor fica guardado no item. Se uma das datas cair entre 1º de janeiro e 1º de fevereiro de 2027, o IS dela entra com zero e a tela avisa.

**Simples Nacional:** cada cartão mostra também o DAS da nota, e o terceiro cartão vira **Diferença no DAS**. Entre 2026 e 2027, dentro do DAS, ela é zero: a CBS destacada em 2027 é a parte da guia que antes era PIS/Cofins.

**Atenção ao interpretar**: o quadro mostra os tributos antigos e os novos. Os novos vêm da calculadora oficial; os antigos são estimados sobre o mesmo valor líquido. Em 2027 a CBS **substitui** o PIS e a Cofins: olhe a linha *Todos os tributos*, e não só a dos novos.

**Pelo Aprendiz:** com o Aprendiz instalado, o botão *Perguntar ao Aprendiz* no topo abre o assistente ao lado. Peça, por exemplo, *qual a diferença de imposto entre hoje e 01/03/2027*: ele pergunta o produto, acha o NCM (mostra as opções se houver mais de um), monta a nota com um item de R$ 100,00 e compara as duas datas aqui. A nota anterior fica guardada, e o botão *Restaurar a nota anterior* a devolve. *Qual o ncm do café* procura o código na aba Consultar códigos. Outros pedidos: Sobre a nota que está na tela, pergunte *quanto deu de imposto?*, *quais os itens da nota?*, *quais alíquotas estão sendo usadas?*, *qual a data da nota?* ou *qual o número da nf-e aberta?*: a resposta vem da tela, sem mudar nada.
- *compara o imposto da cerveja de SP para BA entre hoje e 01/03/2027, para consumidor final*: muda origem, destino e quem compra antes de comparar, e responde com os tributos antigos e os novos das duas datas. *Quem vende: indústria* (ou *comércio*) também vale.
- *mostra o ano a ano do café*: a mesma venda de 2026 a 2033, com os anos de estimativa marcados.
- *resume a conferência da nota*: a situação dos itens da NF-e aberta e os outros pontos a corrigir ou confirmar.

## Antes e depois

Esta aba responde "quanto pago hoje, quanto vou pagar e o que muda de lugar". Ela usa os itens e o local da aba *Calcular nota* e trata o **Valor** de cada item como o **preço de venda de hoje**, com os tributos atuais embutidos.

1. **Cenários.** *Antes* usa as regras de 2026, na data de hoje. *Depois* é a data que você escolher, de 2027 em diante, e traz o mesmo quadro de alíquotas de CBS e IBS da comparação.
2. **Tributos atuais.**
   - **Quem vende:** *comércio* (varejo ou atacado) ou *indústria/importador*. No comércio, IPI, Imposto Seletivo, PIS/Cofins monofásico e ICMS-ST chegam **embutidos no custo**, calculados sobre o **preço de fábrica** (padrão: 60% do preço de venda).
   - **Regime de quem vende:** vem do painel *Quem emite a nota* (aba *Calcular nota*): lucro real (PIS/Cofins não cumulativo, 9,25%), lucro presumido (cumulativo, 3,65%) ou **Simples Nacional**. Veja [Simples Nacional](#simples-nacional) abaixo.
   - **ICMS e ISS:** o ICMS vem com a alíquota geral do estado em 2026, e o ISS dos serviços com 5%.
   - **ICMS de 2027 em diante:** CBS e IBS fora da base (padrão, como em 2026) ou dentro da base (se os estados incluírem).
   - **Tabela por item:** PIS/Cofins %, monofásico (marcador e %), ICMS/ISS %, FCP %, ICMS-ST (marcador) e IPI %. Ajuste o que for diferente: ICMS reduzido da cesta básica no seu estado, IPI da TIPI, FCP.
3. **Resultado.**
   - **Cartões:** a carga de hoje, a de depois e o preço estimado.
   - **Tributos sobre o consumo do produto:** separa o que é **destacado nesta venda** do que vem **embutido no custo**.
   - **Migra:** o PIS/Cofins virando CBS, e o IPI virando Imposto Seletivo ou zero.
   - **Fica:** o ICMS/ISS, que continua até 2028 e cai de 2029 a 2032.
   - **Composição do preço:** barras com o valor sem tributos e cada tributo, hoje e depois.
   - **Tabela por item:** todos os valores lado a lado. Os embutidos no custo aparecem em itálico.

### Simples Nacional

O regime vem do painel **Quem emite a nota**, na aba *Calcular nota* (veja [Quem emite a nota](#quem-emite-a-nota)). No Simples, a tela usa a alíquota efetiva e a partilha do DAS das tabelas da LC 214/2025, pela faixa da receita dos últimos 12 meses e pelo anexo da atividade (produtos e serviços podem estar em anexos diferentes), ano a ano.

O campo de preço de fábrica vira **Custo das compras**, porque a empresa do Simples não aproveita crédito do que compra. O PIS/Cofins e o ICMS que o fornecedor pagou ficam no custo dela. De 2027 em diante, dentro do DAS, a CBS e o IBS do fornecedor também ficam.

| | Hoje | Dentro do DAS (2027 e 2028) | Por fora |
|---|---|---|---|
| PIS/Cofins | Parte do DAS (Anexo I, 1ª faixa: 15,50% da guia) | Vira CBS (15,33%) e IBS (0,17%) dentro da guia | CBS e IBS cheios, com crédito do que comprar |
| ICMS ou ISS | Parte do DAS (Anexo I: 34% da guia) | Continua no DAS | Continua no DAS |
| Crédito do cliente empresa | Não se aplica | Só a parte de CBS e IBS paga no DAS (Anexo I, 1ª faixa: 0,62% da venda) | A CBS e o IBS cheios |

O resultado ganha o quadro **Simples Nacional: CBS e IBS dentro ou fora do DAS**, com as duas opções lado a lado. Ele mostra o preço, o crédito que um cliente empresa aproveita e o custo para esse cliente depois de descontar o crédito. Em geral, recolher dentro do DAS deixa o preço menor para o consumidor final, e recolher por fora deixa a compra mais barata para clientes empresa. Veja o [ponto de atenção 17](pontos-de-atencao.md#17-simples-nacional-dentro-ou-fora-do-das-é-uma-decisão-com-o-contador).

Os tributos novos vêm da calculadora oficial. Os atuais são **estimativas** a partir das alíquotas da tela. Antes de usar os números, leia as premissas no fim da aba, os pontos de atenção [14](pontos-de-atencao.md#14-antes-e-depois-é-uma-estimativa-com-premissas), [15](pontos-de-atencao.md#15-a-cbs-e-o-ibs-podem-entrar-na-base-do-icms-a-partir-de-2027) e [16](pontos-de-atencao.md#16-o-total-não-é-a-carga-tributária-completa-do-produto), e o guia de [tributos e bases](tributos-e-bases.md).

## Conferir NF-e

Abra o XML de uma NF-e (modelo 55) ou NFC-e (modelo 65), com ou sem o protocolo de autorização. Ou clique em **Colar XML** (aceita o texto copiado da tela do navegador) ou em **Usar uma nota de exemplo**. O XML é lido no navegador e não sai do computador.

**O que vai para as outras abas.** Cada item da nota vira um item da nota da tela, com descrição, NCM, classificação tributária, quantidade e valor (produto + frete + seguro + outras despesas − desconto). A data das regras (veja abaixo) vira a data da operação. O destino é, nesta ordem, o município do IBS declarado na nota, o endereço de entrega, o estabelecimento (retirada no balcão), o destinatário ou, sem ele, o emitente (NFC-e). A origem é o emitente, e quem compra vem dos indicadores da nota. Em *Calcular nota* e *Comparar datas*, a base de CBS e IBS de cada item é o valor sem ICMS, DIFAL, ISS e PIS/Cofins. No *Antes e depois*, cada item já chega com os tributos de hoje que a nota traz: ICMS, FCP, PIS/Cofins (incluindo o monofásico, pelo CST 04), substituição tributária e IPI. O **CRT** do emitente ajusta o painel *Quem emite a nota*: CRT 1, 2 ou 4 leva ao Simples (o 2, excesso de sublimite, com a receita acima de R$ 3,6 milhões); CRT 3, ao regime regular (lucro presumido se o PIS for de 0,65%). Uma nota do Simples de 2027 em diante com CBS destacada no grupo IBSCBS indica que o emitente optou por recolher por fora.

**A conferência.** Para cada item, a calculadora oficial:

1. monta a base de CBS e IBS e a do Imposto Seletivo com os valores da própria nota, pelas regras da data escolhida. Por exemplo, o ICMS sai da base até 2032, o PIS/Cofins só em 2026 e o Imposto Seletivo entra de 2027 em diante;
2. calcula CBS, IBS e Imposto Seletivo com o CST e a classificação tributária da nota;
3. a tela compara com o que a nota destacou.

As alíquotas usadas são as de **referência** para a data das regras, não as da nota, para mostrar se a nota usou a alíquota certa. Elas podem ser alteradas no quadro *Regras usadas na conferência*. Com data anterior a 2 de fevereiro de 2027, o Imposto Seletivo é conferido com alíquota zero.

| Situação | Significado |
|---|---|
| **Confere** | Base, CBS, IBS e Imposto Seletivo iguais, com até 1 centavo de diferença (a calculadora oficial arredonda cada valor uma vez só, e um sistema emissor que arredonde no fim pode ficar 1 centavo diferente). |
| **Diverge** | Algum valor ou a classificação é diferente. A linha de baixo mostra o que diverge, com o valor da nota e o oficial. |
| **Erro** | A calculadora oficial recusou o item, por exemplo com uma classificação que não vale para o NCM ou para o tipo de documento. A linha de baixo mostra o código e a mensagem. |
| **Sem destaque** | A nota não traz o grupo de CBS e IBS. A tela mostra o que a calculadora oficial calcularia. |
| **Valor do Simples** | Emitente do Simples, de 2027 em diante, dentro do DAS. A CBS e o IBS do Simples não vão no grupo IBSCBS da nota, e sim no Evento de Tributação do Simples Nacional (tpEvento 412140, NT 2026.005). A tela mostra o que a calculadora oficial do Simples calcula para o evento, com a receita e a atividade do painel. Acima do sublimite (CRT 2), o IBS da nota é do regime regular e é conferido. |
| **Não se aplica** | Emitente do Simples em 2026, ou MEI: não há CBS e IBS a conferir. Se a nota destacou, aparece *Diverge*. |

O resultado traz também:

- **Todos os tributos da nota**, antigos e novos, com a situação de cada um na data;
- **Outros pontos da nota**: totais, valor líquido, ICMS, DIFAL, PIS/Cofins, IPI e cobrança. *Corrigir* é regra publicada; *Confirmar* depende do fiscal. Essas conferências são desta tela, não da calculadora oficial;
- **Tributos antigos e novos, lado a lado**: a mesma venda pelas regras de 2026 e pelas da data. Se a nota não traz PIS/Cofins ou IPI de 2026, informe as alíquotas no quadro.

**Baixar planilha (CSV)** gera a conferência numa planilha (separador `;`), e **Ver JSON** mostra exatamente o que foi enviado e recebido da calculadora oficial. É útil para homologar o cálculo de um sistema emissor: emita notas de teste, abra os XMLs aqui e veja onde o sistema diverge da calculadora oficial.

### Grupos específicos

Além da base e dos valores, a conferência compara os grupos específicos de cada item: diferimento, devolução de tributo, redução de alíquota, tributação regular, compra governamental, crédito presumido, monofasia, estorno de crédito e ajuste de competência. Um campo diferente, ou um grupo que a calculadora oficial calcula e a nota não traz, conta como divergência. Um grupo que só a nota traz (a calculadora oficial não calcula, por exemplo, devolução de tributo) aparece embaixo do item como "sem cálculo da calculadora oficial para comparar" e não conta como divergência. Notas de compra governamental (grupo `gCompraGov` da identificação) e itens com tributação regular são calculados com esses dados.

### Várias notas de uma vez

**Conferir várias notas** recebe vários XMLs de uma vez, ou um arquivo `.zip` com eles (até 500 notas por lote; arquivos que não são `.xml` dentro do `.zip` são ignorados). Cada nota é conferida como acima, mas com a data da coluna *Regras* (a de emissão, a não ser em simulações ou se você escolheu outra data), o **próprio** local e, de 2027 em diante, as alíquotas de referência da base oficial para aquela data e aquele local (as alíquotas digitadas no quadro *Regras usadas na conferência* não valem para o lote). Em notas do Simples, o CRT de cada nota decide o regime, e a receita dos últimos 12 meses e a atividade vêm do painel *Quem emite a nota*. O painel e os itens da tela não mudam.

O resumo mostra quantas notas conferem, divergem ou têm item recusado pela calculadora oficial, e uma linha por arquivo com o número, a emissão, o emitente e os totais de CBS e IBS da nota e da calculadora oficial. A nota fica com a pior situação entre os seus itens. Um arquivo que não é NF-e ou NFC-e, ou uma nota repetida (mesma chave de acesso), aparece como *Não conferida*, com o motivo. **Ver itens** abre a nota no quadro de uma nota só, já com a conferência item por item.

Os dois botões de planilha geram um CSV com **um item por linha** (com o arquivo, a chave, o número e o emitente em cada linha, para filtrar e somar) ou com **uma nota por linha** (totais e quantidade de itens divergentes). O lote não fica salvo no navegador: as notas são de terceiros e podem ser muitas.

## Acesso pela rede (por exemplo, de fora de uma máquina virtual)

Inicie com `--rede` e acesse `http://IP-DA-MAQUINA:8090` de outro computador. O terminal mostra um **código de acesso** de 6 dígitos (por exemplo, `Código de acesso para os outros computadores da rede: 019 572`); o outro computador pede esse código uma vez e depois abre a calculadora normalmente, até ela ser fechada. O código muda a cada abertura, e quem usa o próprio computador não precisa dele.

Algumas coisas só funcionam no computador em que a calculadora está aberta: **encerrar**, **procurar atualização** e ver o **registro**. Cinco códigos errados seguidos de um mesmo endereço bloqueiam esse endereço por um minuto (o tempo dobra a cada novo bloqueio). Mesmo assim, prefira usar `--rede` em redes de confiança (sua casa, uma VM no seu computador).
