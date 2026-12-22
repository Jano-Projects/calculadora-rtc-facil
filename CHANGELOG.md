# Mudanças

## 2.2.0 — 2026-12-22

O Aprendiz passa a responder perguntas sobre a nota que está na tela, com os números dela.

### Ponte Jano (Aprendiz)

- **Resultado do cálculo**: *quanto deu de imposto?*, *qual o total da nota?*, *qual o imposto do item 2?* mostram o último cálculo, por item e no total, e avisam se a nota mudou depois dele.
- **Itens da nota**: *quais os itens da nota?*, *qual o ncm do item 1?*, *qual a classificação do item 2?*. Antes, a pergunta sobre o NCM do item procurava um produto chamado "item 1".
- **Alíquotas em uso**: *quais alíquotas estão sendo usadas?* mostra a CBS, o IBS e o Imposto Seletivo da nota e de onde vêm (base oficial, lei, estimativa ou mudadas por você).
- **Operação**: *qual a data da nota?*, *de onde sai e para onde vai a nota?*, *quem compra?*.
- **Última comparação** e **dados da NF-e aberta**: *qual foi o resultado da comparação?*, *qual o número da nf-e aberta?*, *quem é o emitente da nota?*.
- Essas perguntas só leem a tela: não calculam de novo nem mudam a nota. Precisam do **Aprendiz 2.28** para serem entendidas de qualquer jeito que se pergunte; nas versões anteriores, os pedidos como *mostra o resultado* e *mostra as alíquotas* já funcionam.

## 2.1.0 — 2026-12-18

O Aprendiz passa a receber da calculadora os números da tela, e não só um resumo.

### Ponte Jano (Aprendiz)

- **Comparar datas pelo Aprendiz** responde com os **tributos antigos e os novos** das duas datas (ICMS, DIFAL, ISS, PIS/Cofins, IPI, CBS, IBS e Imposto Seletivo) e a diferença em todos eles. O pedido pode dizer **origem, destino, quem compra e quem vende**: *compara a cerveja de SP para BA entre hoje e 01/03/2027, para consumidor final*.
- **Ver ano a ano** pelo Aprendiz: *mostra o ano a ano do café*, de 2026 a 2033, com os anos de estimativa marcados.
- Origem, destino e quem compra pela frase precisam do **Aprendiz 2.25**; as versões anteriores continuam funcionando, com o local que está na tela.
- **Resumo da conferência** pelo Aprendiz: *resume a conferência da nota* diz quantos itens conferem e divergem, o motivo de cada divergência e os outros pontos a corrigir ou confirmar.

### Corrigido

- *Comparar datas* e *Ver ano a ano* com **Quem vende: comércio** somavam o Imposto Seletivo na venda do comércio. O Seletivo é cobrado uma vez só, na indústria, e chega embutido no custo, como o monofásico e o ICMS-ST: agora não aparece como destacado na venda do comércio.
- Pontos de atenção 15 e 16 e a ajuda de *Antes e depois* contradiziam a 2.0: CBS e IBS na base do ICMS seguem a posição do estado de origem (e não ficam sempre fora), e o DIFAL pago por quem vende entra no total (só o do comprador fica fora).

## 2.0.0 — 2026-12-17

A calculadora passa a mostrar **todos os tributos**, antigos e novos, com as regras da data certa e do lugar certo: de estado para estado, de município para município, de 2026 a 2033.

### Antigos e novos, lado a lado

- **Comparar datas** e **Conferir NF-e** mostram o que sai, o que fica e o que entra, sobre o mesmo valor líquido: ICMS, DIFAL, ISS, PIS/Cofins e IPI de um lado, CBS, IBS e Imposto Seletivo do outro, com a soma de cada grupo. O CSV da comparação ganha essas colunas.
- **Ver ano a ano (2026 a 2033)**, em *Comparar datas*: a mesma venda em cada ano da transição.

### De onde sai e para onde vai

- O painel do local passa a ter **origem e destino**, por estado e município, e diz de quem é cada tributo.
- **ICMS**: alíquota geral do estado na data, ou interestadual de 4%, 7% ou 12%. **DIFAL** na venda a consumidor final, com base única ou dupla conforme o estado, e aviso quando ele é do comprador.
- **ISS** do município de quem presta (ou da prestação, nas exceções da LC 116). **IBS** do estado e do município de destino.
- **Alíquotas próprias**: o ISS de um município e o IBS de um estado ou município, de 2029 em diante, ficam guardados no navegador e voltam quando o local é escolhido.
- **Leis estaduais já sancionadas** entram na data certa: o ICMS de MS passa de 17% para 19% em 11/03/2027 (Lei 6.666/2026).
- Ao trocar de estado, a tela escolhe a capital, e não a primeira cidade do alfabeto.

### Conferir NF-e

- **Regras usadas na conferência.** Uma nota de teste pode ser emitida hoje com os parâmetros de 2027. A tela reconhece isso pelas alíquotas: em nota de **homologação**, confere pelo primeiro dia útil do ano das alíquotas (04/01/2027) e mostra ao lado o resultado pela emissão. Em nota de **produção**, a data nunca muda sozinha, só aparece um aviso. Dá para escolher outra data, que vale também para o lote.
- **Todos os tributos da nota** num quadro só, com base, alíquota, valor e a situação de cada um na data: em teste, vigente, em transição ou extinto.
- **Outros pontos da nota**: vItem, vNFTot, vNF, valor líquido (NT 2026.008), totais, PIS/Cofins e IPI fora de hora, conta do ICMS, alíquota interestadual, DIFAL ausente ou que não fecha, CBS e IBS na base do ICMS e valor cobrado. *Corrigir* é regra publicada; *Confirmar* depende do fiscal.
- **Local do IBS** pela LC 214/2025, art. 11: o município declarado na nota, o endereço de entrega, a retirada no balcão ou o destinatário, nesta ordem.
- **Colar XML**: aceita o texto copiado da tela do navegador, com os "-" que ele acrescenta, e recusa texto com grupos recolhidos.
- **Lote**: colunas *Regras* e *Outros pontos*; um arquivo com várias notas (enviNFe) é separado.

### O que muda nos seus resultados

- **CBS e IBS na base do ICMS** de 2027 em diante: o padrão segue a posição conhecida do fisco do estado de origem (SP, MG, PR, PE, AL, DF, RS, ES e SC incluem; o tema está na Justiça). Antes, era sempre "fora". Dá para trocar em *Antes e depois*.
- **IBS de 2029 em diante** vem preenchido com uma estimativa marcada: 18,7% de alíquota cheia (Resolução CGIBS 14/2026), em degraus de 10% ao ano. Antes, ficava em branco.
- **RJ e AL**: o fundo de pobreza cobrado sobre quase tudo entra no padrão do ICMS.
- Uma NF-e guardada no navegador por versão anterior não é reaberta: abra o XML de novo.

### Correções

- Itens vindos de NF-e eram calculados em *Calcular nota* e *Comparar datas* sobre o valor do produto **com** ICMS e PIS/Cofins. Agora a base é o valor sem eles, como na nota.
- O PIS/Cofins zerado de uma nota com regras de 2027 era lido, em *Antes e depois*, como se fosse o de hoje. Agora vale o padrão do regime.
- As notas da release ainda citavam o instalador `.exe`, e `SECURITY.md` dizia que o `--rede` era sem senha. O instalador é `.msi` desde a 1.9.2, e a rede pede código desde a 1.16.0.

### Documentação e testes

- README, guia de uso, perguntas frequentes, diferenças, tributos e bases, pontos de atenção e a aba *Ajuda* revistos, com telas novas.
- Exemplos e notas de teste refeitos com empresas inventadas, CNPJs de dígito inválido e cidades genéricas.
- Teste com o motor oficial: os cenários da Receita passam a ser calculados como NF-e (modelo 55), e os que a calculadora oficial não calcula para NF-e são pulados, com o motivo.
- Por dentro: arquivos novos `web/tributos.js` e `web/locais.js`.

### O que ainda não cobre

ICMS por produto (benefícios, reduções e substituição tributária de cada estado), tabela nacional de ISS, Zona Franca de Manaus, importação e exportação. Veja o [ponto de atenção 20](https://github.com/Jano-Projects/calculadora-rtc-facil/blob/main/docs/pontos-de-atencao.md#20-estado-para-estado-e-município-para-município-o-que-a-tela-não-sabe).

## 1.18.0 — 2026-12-16

- **Conferência de NF-e: grupos específicos do IBS e da CBS.** Além da base e dos valores, a conferência compara campo a campo os grupos de diferimento, devolução de tributo, redução de alíquota, tributação regular, compra governamental, crédito presumido, monofasia, estorno de crédito, ajuste de competência e crédito presumido da ZFM.
  - Um campo diferente, ou um grupo que a calculadora oficial calcula e a nota não traz, conta como divergência.
  - Um grupo que só a nota traz aparece como "sem cálculo da calculadora oficial para comparar", sem divergir.
  - A operação enviada à calculadora passa a levar a compra governamental (`ide/gCompraGov`) e a tributação regular (`gTribRegular`) da nota.
  - Os CSVs da conferência e do lote trazem esses detalhes.
- **Testes com XMLs públicos.** `dev/baixar_xml_publicos.sh` baixa os XMLs de teste da calculadora oficial e as notas de exemplo do sped-nfe, que não entram no repositório.
  - O teste de tela abre as notas públicas e confere a comparação com o XML que a própria calculadora gera.
  - No workflow do motor oficial, o teste calcula os cenários de teste dela (diferimento, redução, monofasia, tributação regular, compras governamentais), monta notas com o XML gerado por ela e exige "confere"; com um valor mudado, exige divergência.

- Por dentro: `web/app.js` (quase 1.900 linhas) foi dividido por assunto em `app.js` (base da tela), `itens.js` (itens, requisição, resposta e a aba Calcular nota), `comparar.js` (Comparar datas e Antes e depois) e `inicio.js` (Consultar, arquivos e inicialização). Os arquivos continuam sem build e dividem o mesmo escopo, na ordem do `index.html`. Para quem usa, nada muda.

## 1.17.1 — 2026-12-15

- **Correção (lote de NF-e):** com várias notas conferidas ao mesmo tempo, o motor às vezes fechava uma conexão reaproveitada, e a nota aparecia como *Não conferida* ("header parser received no bytes"). O painel agora repete a conta uma vez numa conexão nova (os cálculos não mudam nada no motor), o lote tenta de novo uma nota quando o motor responde 502/503, e são conferidas duas notas por vez, não três.

## 1.17.0 — 2026-12-15

- **Conferir várias notas de uma vez.** Na aba *Conferir NF-e*, o botão novo **Conferir várias notas** recebe vários XMLs, ou um `.zip` com eles (até 500 notas), e confere todas com a calculadora oficial, várias por vez. Cada nota usa a própria data, o próprio local e, de 2027 em diante, as alíquotas de referência da base oficial; o CRT de cada nota decide o regime, sem mexer no painel nem nos itens da tela. O resumo mostra quantas notas conferem, divergem ou têm item recusado, com os totais de CBS e IBS da nota e da calculadora oficial; arquivos que não são NF-e e notas repetidas aparecem com o motivo. **Ver itens** abre uma nota com a conferência item por item, e dois CSVs trazem o lote com um item por linha ou uma nota por linha. O `.zip` é aberto pelo próprio navegador, e nada sai do computador. O lote não fica salvo no navegador.
- **Planilha (CSV) em todas as abas de resultado.** *Comparar datas* (base, CBS, IBS e Imposto Seletivo nas duas datas e a diferença) e *Antes e depois* (tributos de hoje, de depois e o preço estimado) ganham **Baixar planilha (CSV)**. O CSV de *Calcular nota* passa a trazer a base de CBS e IBS de cada item, e o da conferência de uma nota passa a pôr todos os campos entre aspas, como os outros (antes, uma descrição com `;` podia deslocar as colunas).
- Teste de tela: confere um lote com XML solto, `.zip`, nota repetida e arquivo inválido, os CSVs do lote, da comparação e do antes e depois.
- Por dentro: a conferência de uma nota virou funções que não mexem na tela (`conferenciaRegular` e `conferenciaSimples`, em `web/nfe.js`), usadas pela nota aberta e pelo lote.

## 1.16.2 — 2026-12-15

- Teste da calculadora oficial (GitHub Actions): as dependências do Maven baixadas ficam guardadas **mesmo quando o teste falha**. Antes, o cache só era salvo quando o teste passava; depois de uma falha, a execução seguinte baixava tudo de novo do Maven Central e podia esbarrar outra vez no limite de pedidos (HTTP 429). Cada execução guarda o seu cache e a seguinte começa do mais recente. Nada muda para quem usa a calculadora.

## 1.16.1 — 2026-12-14

- **Espelho do Maven Central quando o central recusa.** Ao instalar ou atualizar a calculadora oficial, o repositório central do Maven às vezes responde HTTP 429 (excesso de pedidos), sobretudo em redes que saem por um endereço só e nas máquinas do GitHub: o teste do Windows da 1.16.0 falhou assim, depois de 5 tentativas em 7 minutos. Agora o `maven-wrapper.jar` é tentado na mesma hora no espelho do Google Cloud Storage (cópia fiel do central), e, depois de uma recusa, o Maven e as dependências também vêm dele. O registro diz de onde cada coisa veio. `CALC_RTC_ESPELHO_MAVEN` troca o espelho; `-` desliga.

## 1.16.0 — 2026-12-14

- **Código de acesso para usar pela rede.** Com `--rede`, a calculadora não fica mais aberta para qualquer computador da rede: o terminal mostra um código de 6 dígitos, que muda a cada abertura, e quem vem de outro computador o digita uma vez numa página simples antes de usar. Cinco códigos errados seguidos de um mesmo endereço bloqueiam esse endereço por um minuto, e o tempo dobra a cada novo bloqueio. Quem usa o próprio computador continua sem código.
- **Encerrar, atualizar e ver o registro só no próprio computador**, mesmo com `--rede` e com o código. Antes, qualquer um na rede podia encerrar a calculadora pelo botão da aba Ajuda. Na tela aberta de outro computador, esses botões explicam por que não funcionam.
- Documentação: o guia de uso, as perguntas frequentes, os pontos de atenção e *Como funciona* explicam o acesso pela rede. A solução de problemas e a comparação *Instalada × portátil* ainda falavam do instalador `.exe`, que virou `.msi` na 1.9.2.

## 1.15.0 — 2026-12-10

- **Valores legais num lugar só.** As alíquotas e datas que a base oficial ainda não traz (CBS de referência de cada ano, IBS de teste, início e alíquotas sugeridas do Imposto Seletivo) e os tributos de hoje da aba *Antes e depois* (ICMS de cada estado, PIS/Cofins, monofásico) saem do meio do código e vão para `web/parametros.js`. Cada valor tem a fonte e a data em que foi conferido; os que mudam com frequência têm também uma data para nova conferência. Os textos de ajuda que citam esses valores passam a ser montados a partir do arquivo.
- **Aviso automático quando um valor vence.** `dev/conferir_parametros.py` acusa a CBS do ano seguinte que faltou depois do prazo do Senado (15/12), o parâmetro que passou da data de nova conferência e o texto (README, ajuda da tela, documentação) que ainda cita a CBS antiga. O teste diário do GitHub roda essa conferência e, se algo vencer, abre o aviso *Parâmetros legais para revisar*. Hoje ele já marca para 31/01/2027 a conferência do Imposto Seletivo (o pacote fiscal que incorporou a MP 1.399/2026 ainda está no Senado) e da tabela de ICMS.
- Nada muda nas contas nem na tela: os valores são os mesmos da 1.14.0.
- Guia de desenvolvimento com o passo a passo para atualizar um valor legal.

## 1.14.0 — 2026-12-10

Revisão contra as publicações do governo até 10/12/2026.

- **CBS de 2027 pela alíquota fixada pelo Senado.** Em 09/12/2026, o Senado aprovou o Projeto de Resolução 76/2026, que fixa a alíquota de referência da CBS de 2027 em **10,5%** (o TCU tinha calculado 11,3%). A tela passa a preencher **10,4%** em 2027 (a referência menos 0,1 ponto, LC 214, art. 347), e o quadro de alíquotas diz que o valor está fora da base oficial e de onde ele vem.
- **2028 em diante, marcado como estimativa.** O Senado fixa a referência a cada ano. Enquanto um ano não tem a sua, a tela repete a do último ano fixado (10,4% em 2028, 10,5% de 2029 em diante) e escreve *Estimativa* no quadro.
- **Pronto para os próximos anos.** A referência de cada ano fica numa tabela (`CBS_REFERENCIA` em `web/app.js`), com a fonte ao lado: quando o Senado fixar a de 2028, basta uma linha nova. Se a calculadora oficial passar a trazer a alíquota, vale a dela, e o quadro avisa se for diferente.
- A NF-e de exemplo (aba *Conferir NF-e*) foi refeita com CBS de 10,4%; o item 3 continua com o erro proposital na base.
- Ajuda da tela, README e documentação (entenda a reforma, pontos de atenção, perguntas frequentes, guia de uso, como funciona) atualizados.

## 1.13.1 — 2026-12-07

- **Instalar o Aprendiz, mais seguro** (o mesmo ajuste feito no JasperLivre após alertas do CodeQL): o instalador baixado é gravado com um nome fixo, escolhido pela calculadora, e não com o nome que vem da resposta do GitHub; é esse nome que entra no comando que abre o instalador. E o download só é aceito da página de versões do próprio Aprendiz. O SHA-256 continua conferido antes.

## 1.13.0 — 2026-12-04

- **Feedback das ações demoradas**: enquanto calcula a nota, compara as duas datas, calcula os cenários antes/depois, confere uma NF-e ou instala o Aprendiz, a linha de status mostra um círculo girando ao lado do texto (*Calculando…*, *Conferindo…*) até terminar. O botão da ação continua desabilitado nesse tempo.

## 1.12.2 — 2026-12-04

- O código volta a compilar sem avisos no Java 25 (o comentário de documentação da Ponte tinha ficado solto, o que o Java 25 acusa).
- O teste de tela desliga a oferta de instalar o Aprendiz antes de abrir a página: com o motor oficial, ela aparecia e cobria a tela do teste.

## 1.12.1 — 2026-12-04

- A oferta de instalar o Aprendiz na primeira abertura não aparece com motor externo (`--api-externa`, usado no desenvolvimento e nos testes automáticos): a janela cobria a tela e reprovava o teste de tela da Verificação. Para quem usa a calculadora, nada muda.

## 1.12.0 — 2026-12-04

- **Instalar o Aprendiz pela própria calculadora.** Na primeira abertura sem o Aprendiz, uma janela explica o que ele faz e oferece **Instalar o Aprendiz** (uma vez só; depois, pelo botão **Perguntar ao Aprendiz**). A calculadora baixa da página de versões do Aprendiz o instalador do sistema (.msi no Windows, .deb no Debian/Ubuntu, .rpm no Fedora), confere o SHA-256 publicado e abre o instalador oficial: no Windows, o Windows Installer pede o administrador; no Linux, o sistema pede a senha. Ao terminar, o botão já abre o Aprendiz. Sem internet ou em outro sistema, a janela oferece a página para baixar.

## 1.11.2 — 2026-12-04

- **Instalação do motor oficial mais resistente ao HTTP 429**: o Maven Wrapper (o primeiro arquivo baixado para compilar a calculadora oficial) é procurado antes no repositório local do Maven (`~/.m2/repository`), e a cópia baixada fica guardada lá. No teste diário do GitHub, cujo cache já guarda essa pasta, ele deixa de ser baixado do repositório central a cada execução; foi lá que o teste do Fedora falhou por excesso de pedidos.

## 1.11.1 — 2026-12-04

- **Pedido do Aprendiz logo depois de recarregar a página não se perde mais.** A tela avisa o painel quando é recarregada ou fechada, e o pedido que chegaria à tela antiga vai para a nova. Antes, o primeiro pedido nos 20 segundos seguintes podia ficar sem resposta.
- *calcula o café em 01/07/2027* logo ao abrir a calculadora espera as classificações da data: o item recebe a classificação sugerida para o NCM (o café, 200003), e não a padrão (000001).
- De 2029 em diante, quando falta a alíquota do IBS (a base oficial não traz e não há estimativa), a resposta ao Aprendiz diz onde preencher, em vez de só repetir a validação.

## 1.11.0 — 2026-12-04

- **O Aprendiz edita e calcula a nota da tela**:
  - *adiciona o chocolate na nota com valor 12,50* (ou *inclui o 0901.21.00 na nota*) acrescenta o item, com a classificação sugerida para o NCM, sem apagar os outros;
  - *calcula a nota* calcula a nota como está na tela;
  - *calcula o café em 01/07/2027* calcula um item na data, já com as alíquotas de referência de CBS e IBS. A nota que estava na tela fica guardada e volta pelo botão **Restaurar a nota anterior**.
- A busca do NCM pelo nome considera as posições e subposições da nomenclatura: *café torrado* acha os NCMs de café torrado (0901.21.00 e 0901.22.00), e não só o que tem as duas palavras na própria descrição (a chicória). As descrições vêm do banco oficial, junto com a relação NCM × classificação.
- *resume a nota* mostra o valor de cada item corretamente (R$ 25,90 aparecia como R$ 259,00).

## 1.10.0 — 2026-12-04

- **O Aprendiz responde sobre a nota da tela**: *resume a nota* mostra os itens (descrição, NCM, classificação e valor), o local, a data e o resultado do último cálculo, avisando quando há item com erro fora do total. Só lê: não muda nada na nota.
- Com o Aprendiz 2.11, *o que posso pedir aqui?* lista as ações da calculadora, e as sugestões clicáveis aparecem acima da caixa de mensagem.

## 1.9.3 — 2026-12-04

- O botão **Perguntar ao Aprendiz** fica sempre visível no topo. Antes ele sumia quando o Aprendiz não era encontrado, sem dizer por quê. Agora, sem o Aprendiz, ele explica o que é, mostra onde procurou e oferece a página para baixar.
- Com o Aprendiz 2.10.4 ou mais novo, o instalador dele avisa a máquina inteira: o botão funciona para todos os usuários do computador, mesmo quando quem instalou foi outra conta (a da TI, por exemplo).

## 1.9.2 — 2026-12-04

- **Instalador do Windows agora é `.msi`** (Windows Installer, montado com o WiX), o mesmo padrão do JasperLivre e do Aprendiz. Em computadores de empresa, o antivírus barrava o instalador anterior (Inno Setup) logo ao abrir; o Windows Installer é o formato que esses ambientes costumam liberar. Instala em *Arquivos de Programas*, para todos os usuários (pede administrador), com os mesmos atalhos (Menu Iniciar, *Encerrar a Calculadora RTC* e Área de Trabalho) e a opção de abrir no fim. Ao desinstalar, encerra a calculadora aberta e apaga o Java e o motor baixados; numa atualização, eles continuam.
- **Quem instalou a versão anterior no Windows**: desinstale-a antes (*Aplicativos instalados* → Calculadora RTC Fácil), porque o formato novo não a reconhece. As notas ficam no navegador e não se perdem.

## 1.9.1 — 2026-12-03

- **Ponte Jano:** as ações da calculadora declaram as palavras que as identificam (imposto, tributo, CBS, IBS… na comparação; NCM ou código na consulta). Com o Aprendiz 2.10.2 ou mais novo, uma dúvida parecida com um comando, como *qual a diferença entre CST e cClassTrib?*, deixa de ser executada como comparação e vai para a base de conhecimento (o addon *Calculadora RTC Fácil · dúvidas e uso* da loja responde).

## 1.9.0 — 2026-12-03

A calculadora passa a trabalhar com o [Aprendiz](https://github.com/Jano-Projects/aprendiz-dev) (2.8.1 ou mais novo), pela Ponte Jano. Com os dois instalados, o botão **Perguntar ao Aprendiz** abre o assistente ao lado, e ele executa os pedidos aqui, na tela. Tudo no computador, sem internet.

- **Comparar um produto em duas datas** (*qual a diferença de imposto entre hoje e 01/03/2027*): acha o NCM pelo nome (com opções quando há mais de um), sugere a classificação, monta a nota com um item de R$ 100,00, compara e destaca o resultado. A nota que estava na tela fica guardada, com o botão **Restaurar a nota anterior**.
- **Botão Perguntar ao Aprendiz:** roda o Aprendiz na pasta que o manifesto dele indica (`pasta_trabalho`, Aprendiz 2.8.1 ou mais novo) e, se ele não abrir, mostra o motivo; a saída fica em `dados/logs/aprendiz.log`.
- **Procurar NCM pelo nome** (*qual o ncm do café*), na aba Consultar códigos.
- **Painel:** grava o manifesto da calculadora e abre um canal só em `127.0.0.1`, com token renovado a cada abertura e guardado num arquivo que só o usuário lê. As novas rotas `/painel/ponte/*` atendem só a própria máquina, mesmo com `--rede`. Sem aba aberta, o painel abre a tela antes de executar.
- Ajuda da tela e documentação ([Como funciona](docs/como-funciona.md#ponte-jano-aprendiz), [Guia de uso](docs/guia-de-uso.md#comparar-datas)) com a seção do Aprendiz.

## 1.8.3 — 2026-12-02

Ajuste das correções da 1.8.2 ao que a análise de segurança do GitHub (CodeQL) reconhece. Nada muda no uso.

- **Descrição do NCM:** as marcações HTML do banco oficial agora são lidas pelo próprio navegador (`DOMParser`), que devolve só o texto, em vez de removidas com expressões. As entidades, como `&amp;`, também saem convertidas.
- **Driver SQLite** tirado do JAR oficial: a conferência de que o arquivo fica dentro de `driver-sqlite` passa a ser feita pelo caminho normalizado (`startsWith`), a forma que o CodeQL reconhece.

## 1.8.2 — 2026-12-02

Correções apontadas pela análise de segurança do GitHub (CodeQL). Nenhuma era explorável no uso normal da calculadora; as três ficam fechadas de vez.

- **Descrição do NCM** (busca, sugestões e itens da nota): a limpeza das marcações HTML vindas do banco oficial agora também tira qualquer `<` ou `>` que sobrar. A proteção da tela continua sendo o escape de todo texto que vira HTML.
- **Driver SQLite** tirado do JAR oficial para gerar a relação NCM × classificação: só aceita nomes de arquivo simples e confere que o arquivo extraído fica dentro de `driver-sqlite`, como já acontecia na descompactação da calculadora oficial.
- **Motor simulado de desenvolvimento** (`dev/motor_simulado.py`, fora dos instaladores): a data recebida pela URL ou pelo JSON é conferida (`AAAA-MM-DD`) antes de entrar nas consultas ao banco; data inválida responde 400.

## 1.8.1 — 2026-11-27

- Corrige o erro 403 da calculadora do Simples Nacional ao calcular pela tela: o painel não repassa mais ao motor o endereço da página.

## 1.8.0 — 2026-11-27

O regime de quem emite a nota passa a valer em todas as abas, com o Simples Nacional calculado como na realidade: sem CBS e IBS em 2026, e de 2027 em diante pela calculadora oficial do Simples Nacional da Receita, com o DAS da nota tributo por tributo.

### Simples Nacional
- **Painel Quem emite a nota** (aba *Calcular nota*, vale em todas as abas): lucro real, lucro presumido ou Simples Nacional. No Simples: receita dos últimos 12 meses (RBT12), atividade dos produtos e dos serviços (lista da calculadora oficial), fator "r", ISS retido e CBS e IBS dentro ou fora do DAS de 2027 em diante. Mostra anexo, faixa, alíquota efetiva e as alíquotas de CBS e IBS dentro do DAS.
- **Tabelas da LC 214/2025** (Anexos XVIII a XXII) em `web/simples.js`: alíquotas, parcela a deduzir e partilha de cada anexo e faixa, de 2026 a 2033, com o teto do ISS na 5ª faixa, o par sem redistribuição do ISS e o sublimite.
- **Calculadora oficial do Simples Nacional** (`calculadora-rtc-simples-nacional`) instalada, atualizada e iniciada junto com a do regime regular, usando o mesmo banco. A tela a usa por `/api-simples`. Sem ela, a tela estima pelas mesmas regras e avisa.
- **Calcular nota:** em 2026, sem CBS e IBS (LC 214, art. 348, III, "c"), com a referência do regime regular; de 2027 em diante, dentro do DAS, CBS e IBS do Simples (NFS-e com alíquota de 2 casas); por fora, pelo regime regular. O cupom traz o **DAS desta nota**, somado como no PGDAS.
- **Comparar datas:** cada cartão mostra o DAS da nota, e o terceiro cartão mostra a diferença no DAS.
- **Antes e depois:** usa as tabelas da lei pela faixa e pelo anexo do painel; saem os campos próprios de regime e de anexo da aba.
- **Conferir NF-e:** o CRT ajusta o painel. Nota do Simples em 2026 e MEI: não se aplica. De 2027 em diante: calcula os valores do Evento de Tributação do Simples Nacional; acima do sublimite, confere o IBS da nota.
- Novo exemplo: *Serviço de uma microempresa do Simples Nacional*.

### Desenvolvimento
- Motor simulado com as rotas do Simples; teste de tela e teste de fumaça com casos do Simples; o teste diário do motor oficial também acompanha as versões da calculadora do Simples.
- Teste de fumaça sem falso erro de SIGPIPE (`grep -c` no lugar de `grep -q`).

## 1.7.0 — 2026-11-27

Instaladores com ícone para Windows, Debian/Ubuntu e Fedora: a calculadora abre pelo menu, sem terminal, e se encerra sozinha quando você fecha a aba. A aba *Ajuda* virou um manual completo do que a ferramenta é, de como usar e do que cada número significa.

### Instaladores
- **Windows** (`CalculadoraRTC-<versão>-instalador-windows.exe`): assistente em português, instala sem pedir administrador, cria os atalhos *Calculadora RTC* e *Encerrar a Calculadora RTC* no Menu Iniciar e, se marcado, na Área de Trabalho. A desinstalação encerra a calculadora aberta e apaga o Java e o motor baixados.
- **Debian e Ubuntu** (`.deb`) e **Fedora** (`.rpm`): ícone no menu de aplicativos, com a ação *Encerrar a calculadora* no botão direito.
- Os instaladores têm menos de 1 MB: o Java e a calculadora oficial continuam sendo baixados na primeira abertura, agora na pasta do usuário (`%LOCALAPPDATA%\CalculadoraRTC` ou `~/.local/share/calculadora-rtc`).
- **Primeira abertura com janela de progresso:** o download do Java aparece numa janela (PowerShell no Windows; zenity ou kdialog no Linux), e a instalação da calculadora oficial aparece no navegador, como antes.
- **Ícone novo** de aplicativo (o recibo sobre fundo verde), legível em menus claros e escuros.
- A versão portátil (ZIP ou `git clone`, com `iniciar.bat` e `iniciar.sh`) continua igual.

### Abrir e fechar
- **Encerramento sozinho:** aberta pelo ícone, a calculadora se encerra 20 minutos depois que a última aba é fechada (`CALC_RTC_ENCERRAR_MIN` muda o tempo).
- **Botão *Encerrar a calculadora*** na aba *Ajuda*, que funciona também na versão portátil.
- **Uma calculadora por vez:** abrir de novo com ela aberta só abre outra aba na mesma, em vez de subir uma segunda cópia que disputaria a pasta do motor.
- Novas opções `--dados` (ou `CALC_RTC_DADOS`), `--atalho` e `--so-java`.

### Aba Ajuda
- Manual dentro da tela, que funciona offline: o que é a ferramenta e o que ela faz além da calculadora oficial; como abrir e fechar; como usar cada aba; o que cada número mostra (base, CBS, IBS, IS, redução, alíquota efetiva, situações, memória de cálculo) e o que não mostra; de onde vem cada número (calculadora oficial, estimativa da tela ou você); a reforma num quadro; e como funciona por dentro, com o caminho de um cálculo e a pasta onde ficam os arquivos.

### Correções
- **Downloads recusados por excesso de pedidos (HTTP 429):** a instalação do motor esperava só 5 e 10 segundos entre tentativas. Agora respeita o tempo que o servidor pede (`Retry-After`) ou espera 30, 60 e 120 segundos, com até 5 tentativas, e o Maven espera mais quando o repositório recusa. Foi o que derrubou o teste do Ubuntu em 27/11/2026.
- O teste diário com o motor oficial guarda as dependências do Maven entre execuções, e quase não baixa nada do Maven Central.
- **Windows: o Java baixa e extrai muito mais rápido na primeira abertura.** O script usava o `Invoke-WebRequest` e o `Expand-Archive` do PowerShell 5.1, que são lentíssimos com arquivos grandes: só extrair o Java podia levar mais de 10 minutos. Agora usa as rotinas do .NET (`WebClient` e `ZipFile`). O que a janela do download mostra fica registrado em `logs\java.log`.

### Repositório
- Novo workflow **Lançamento**: ao enviar a tag, monta a versão portátil e os três instaladores, homologa cada um num sistema limpo (instala, abre pelo lançador baixando o Java de verdade, abre de novo, encerra e desinstala, em Debian, Ubuntu LTS e mais recente, Fedora e Windows) e só então publica a release, com as notas do CHANGELOG e o `SHA256SUMS.txt`.
- A verificação a cada push também monta o `.deb` e confere o lançador, a tela e o ícone.

### Documentação
- README com a instalação pelos instaladores e a versão portátil como alternativa.
- *Como funciona*: lançadores, instaladores, pasta de dados, instância única e encerramento automático. *Solução de problemas*: onde ficam os registros, SmartScreen, como desinstalar. *Desenvolvimento*: como publicar uma versão e montar os pacotes. Novas perguntas frequentes e a comparação *Instalada × portátil* em *Diferenças*.

## 1.6.2 — 2026-11-27

Revisão contra as publicações do governo até 27/11/2026: calculadora oficial 1.7.3 (26/11), MP 1.399/2026 (Imposto Seletivo), cálculo do TCU para a CBS de 2027 (ainda pendente de resolução do Senado até 15/12/2026) e Anexos XVIII a XX da LC 214/2025 (Simples Nacional).

### Segurança
- **Java4Shell (CVE-2026-114938).** O painel e o motor oficial passam a subir com `-XX:-UseBASE64Intrinsics`, a mesma mitigação que a Receita adotou na versão oficial 1.7.1.
- **O Java portátil agora se atualiza.** Antes ele era baixado uma única vez e nunca mais trocado. Agora é baixado de novo a cada 90 dias (e na primeira abertura desta versão, para quem já tinha a pasta `dados/jdk`). Se o download falhar, a cópia atual continua em uso.

### Imposto Seletivo
- **Início em 2 de fevereiro de 2027.** Pela MP 1.399/2026 (art. 19), o IS só produz efeitos a partir de 02/02/2027, mas a base oficial começa em 01/01/2027 e exige o grupo do IS. Para datas de 1º de janeiro a 1º de fevereiro de 2027, a tela envia o IS com alíquota zero e avisa. A conferência de NF-e faz o mesmo.
- **Alíquotas sugeridas.** A base oficial (até a 1.7.3) não traz as alíquotas do IS. Itens de refrigerante e bebida açucarada (NCM 2202.10.00) e de cerveja de malte (2203) passam a vir com 2,6% e 4,2%, as alíquotas da MP. O campo continua editável.

### Correções
- **Conferir NF-e:** uma diferença de exatamente 1 centavo aparecia como *Diverge*, embora a tela dissesse que até 1 centavo era arredondamento. Relevante desde a 1.7.2 oficial, que mudou o arredondamento.
- **Simples Nacional de 2029 em diante:** a nota do quadro "dentro ou fora do DAS" informava o crédito do cliente só com a parte da CBS, sem a parte do IBS que entra no DAS. Os valores da tabela já estavam certos.
- **Partilha do Simples:** os Anexos II e III de 2027 e 2028 usavam uma divisão proporcional estimada; agora usam os percentuais da LC 214/2025 (13,85% + 0,15% e 15,43% + 0,17%). A diferença era menor que 0,01 ponto.

### Conferido e sem mudança
- CBS de 11,2% em 2027 e 2028 (referência de 11,3% calculada pelo TCU em 28/10/2026, menos 0,1 ponto) e IBS de 0,05% + 0,05%. O Senado ainda não votou a resolução; o prazo é 15/12/2026.
- Calculadora oficial 1.7.3: só ajusta datas de vigência de tabelas de NBS (indicador de operação), de 30/11 para 06/12/2026. Nada muda no uso desta ferramenta.

### Documentação e código
- Comentários para estudo em todo o código: cada função do front-end, do gerenciador Java e do motor simulado diz o que faz e por quê; as fórmulas e regras citam a lei de onde vêm.
- Pontos de atenção 5 (Imposto Seletivo), 11 (centavos, com a regra de arredondamento da 1.7.2) e 17 (Simples) atualizados. Política de segurança com a atualização do Java.
- Teste de tela: novo caso de janeiro de 2027, que confere o IS zero e o aviso.
- Revisão de toda a documentação para a 1.6.2:
  - **README:** Java renovado sozinho na lista de atualizações; o "teste semanal" passa a ser descrito como é (diário quando há versão nova da Receita, toda segunda em qualquer caso); exemplos com a versão oficial 1.7.3.
  - **Guia de uso:** campo do Imposto Seletivo (valores sugeridos e janeiro de 2027), o exemplo *Serviços de uma empresa do lucro presumido*, que faltava, e a regra de 1 centavo da conferência de NF-e.
  - **Entenda a reforma:** situação da CBS no Senado em 27/11/2026, partilha do Simples nos três anexos e em 2029, IS na tela; fontes oficiais do TCU, do Senado e do Congresso.
  - **Perguntas frequentes:** IS zero em janeiro, total do cupom após a 1.7.2 e por que o Java é baixado de novo.
  - **Como funciona:** quadro "O que a tela faz além de repassar", com cada estimativa e onde ela fica no código.
  - **Desenvolvimento:** *Roteiro para estudar o código* e convenções de comentário.
  - **Diferenças, Tributos e bases, Pontos de atenção (4 e 10), Solução de problemas, Como contribuir** e a aba *Ajuda* da tela atualizados.

## 1.6.1 — 2026-11-24

### Documentação e repositório
- **README novo**: ícone, selos de status (verificação, teste com o motor oficial, versão, versão da calculadora oficial, licença, downloads, sistemas, Java e JavaScript), navegação, tabela "O que ela faz" e a seção **Telas**, com capturas das abas *Calcular nota*, *Antes e depois*, *Conferir NF-e* e do quadro do Simples Nacional.
- **Índice da documentação** (`docs/README.md`), organizado pelo que você quer fazer.
- **Modelos de issue** (*Problema*, *Resultado estranho* e *Sugestão*), com link para informar erros de cálculo direto no repositório oficial da Receita.
- **Modelo de pull request**, com a lista de testes e de documentação.
- **Política de segurança** (`SECURITY.md`): como avisar sobre falhas em sigilo e o que a ferramenta faz com os seus dados.
- **Como contribuir** reescrito, e atualização mensal automática das *actions* do GitHub (Dependabot).

## 1.6.0 — 2026-11-24

### Conferir NF-e (aba nova)
- **Abra o XML de uma NF-e ou NFC-e** e confira, item por item, se a base, a CBS, o IBS e o Imposto Seletivo destacados batem com a calculadora oficial. A base de cada item é montada pela própria calculadora oficial com os valores da nota (produto, frete, seguro, outras despesas, desconto, ICMS, FCP, PIS/Cofins quando vigentes, Imposto Seletivo), pelas regras do ano de emissão.
- Cada item sai como *Confere*, *Diverge* (com o valor da nota e o oficial), *Erro* (com a mensagem da calculadora oficial) ou *Sem destaque*. Também há totais, avisos sobre a base, **Exportar CSV** e **Ver JSON**.
- Os itens, a data de emissão e o local vão para as outras abas. No *Antes e depois*, cada item já chega com os tributos de hoje que a nota traz: ICMS, FCP, PIS/Cofins, monofásico, substituição tributária e IPI.
- **Abrir itens ou NF-e**, na aba *Calcular nota*, também aceita o XML.
- Nota de exemplo (fictícia) de 2027, com um item calculado errado de propósito.

### Simples Nacional no Antes e depois
- Novo regime **Simples Nacional**, com anexo (comércio, indústria ou serviços), alíquota efetiva do DAS e a escolha de recolher CBS e IBS **dentro ou fora do DAS** a partir de 2027.
- O quadro novo compara as duas opções: preço, crédito que um cliente empresa aproveita e custo para esse cliente depois de descontar o crédito.
- A conta considera que a empresa do Simples não aproveita crédito do que compra: o PIS/Cofins, o ICMS e, dentro do DAS, a CBS e o IBS do fornecedor ficam no custo.

### Compartilhar e imprimir
- **Copiar link**: gera um endereço com a nota inteira dentro dele (itens, local, datas, alíquotas e ajustes). Os dados não passam por nenhum servidor.
- **Imprimir ou salvar PDF** nas abas *Comparar datas*, *Antes e depois* e *Conferir NF-e*. A impressão sai sem botões e com data e versão do motor no topo. O *Antes e depois* ganha o quadro **Premissas deste cálculo**.

### Alíquota oficial da CBS
- Quando a base da calculadora oficial trouxer a alíquota de referência, a tela usa a oficial e avisa se ela for diferente da estimativa desta ferramenta. Depois de 15/12/2026, a nota da estimativa passa a pedir que se confira a decisão do Senado.

### Verificação automática da versão do governo
- A verificação com o motor oficial passa a rodar **todo dia** e só testa quando a Receita publicou uma versão ainda não testada. Às segundas-feiras, testa sempre.
- Novo **teste de tela** (`dev/teste_tela.py`): usa as abas num navegador sem janela, com a calculadora oficial de verdade, e confere, por exemplo, o Imposto Seletivo do refrigerante e a conferência da nota de exemplo. Ele também roda a cada push, com o motor simulado.
- Se uma execução agendada falhar, um aviso (*issue*) é aberto no repositório.

### Outros
- Novo exemplo: **Serviços de uma empresa do lucro presumido**, o caso em que a troca de PIS/Cofins por CBS mais pesa.
- Celular: as abas ficam numa linha só, com rolagem lateral, e o cabeçalho ocupa menos espaço.
- *Começar do zero* também apaga a NF-e aberta.
- Documentação: guia de uso (Conferir NF-e, Simples Nacional, link, impressão), pontos de atenção 17 e 18, perguntas frequentes, *Entenda a reforma* (Simples Nacional), como funciona, desenvolvimento e solução de problemas.

## 1.5.0 — 2026-11-23

### Alíquota da CBS
- **A estimativa padrão da CBS passa de 8,8% para 11,2% em 2027 e 2028.** O Tribunal de Contas da União calculou em 28/10/2026 a alíquota de referência da CBS para 2027 em 11,3%, pendente de resolução do Senado até 15/12/2026. Pela LC 214 (art. 347), em 2027 e 2028 ela é reduzida em 0,1 ponto. De 2029 em diante, a tela usa 11,3% como ponto de partida, porque a referência é recalculada a cada ano.
- A nota ao lado das alíquotas explica a origem do valor. Quando a calculadora oficial trouxer a alíquota fixada pelo Senado, ela é usada no lugar da estimativa.
- **Impacto:** com 11,2%, produtos comprados no comércio do lucro real ficam parecidos com hoje em 2027, e não mais baratos como sugeria a estimativa antiga. Serviços do lucro presumido sobem mais.

### Começar do zero
- **Novo botão no alto da tela** que apaga tudo o que a calculadora guardou no navegador (itens, local, datas, alíquotas e ajustes do *Antes e depois*) e recarrega a página. Útil para limpar restos de testes antigos.
- A janela de confirmação mostra o que é apagado e o que continua (motor instalado, relação de NCM) e oferece salvar os itens num arquivo antes.
- Se dados antigos travarem a tela, abrir o endereço com `?limpar` tem o mesmo efeito.

### Documentação
- Nova pergunta frequente: *Os preços vão subir ou cair depois da reforma?*
- *Entenda a reforma* ganha a seção sobre a alíquota de referência da CBS em 2027, com as fontes.
- Pontos de atenção, guia de uso, glossário e a aba *Ajuda* atualizados com a nova estimativa.

## 1.4.0 — 2026-11-23

### Novidades na aba "Antes e depois"
- **Quem vende: comércio ou indústria.** No comércio (o padrão), IPI, Imposto Seletivo e PIS/Cofins monofásico incidem uma vez, na indústria, sobre um **preço de fábrica** informado (padrão: 60% do preço), e o ICMS-ST chega já pago. Todos entram como custo embutido. Na indústria, tudo é destacado na própria venda.
- **Novos campos por item:** FCP %, PIS/Cofins monofásico (marcador e alíquota) e ICMS-ST (marcador). Padrões:
  - monofásico de 13% nas bebidas frias, 12,5% em perfumaria e higiene e 12% em medicamentos;
  - ICMS-ST nas bebidas.
- **Cenário do ICMS de 2027 em diante:** CBS e IBS fora da base do ICMS (padrão, como em 2026) ou dentro da base, já que a lei não diz expressamente.
- **Quadro "Tributos sobre o consumo do produto":** separa o destacado nesta venda do embutido no custo e lista o que não entra (renda, folha, resíduos da cadeia, DIFAL, importação). Na tabela por item, os valores embutidos aparecem em itálico.

### Correções
- **IPI e Imposto Seletivo eram calculados sobre o preço de venda.** Na venda do comércio isso superestimava os dois, porque eles incidem uma vez, na indústria, sobre o preço de fábrica.
- **Diferenças de arredondamento.** Diferenças menores que 2 centavos entre o tributo antigo e o novo aparecem como "sem mudança".
- **Instalação mais resistente a falhas de rede.** O programa baixa por conta própria o Maven Wrapper da calculadora oficial, com até 3 tentativas, e repete uma vez cada etapa do Maven que falhar. Antes, uma queda no download desse arquivo fazia a instalação falhar com "MavenWrapperMain não encontrado".

### Documentação
- **Novo: [Tributos e bases](docs/tributos-e-bases.md).** A base de cada tributo hoje e depois, o que é "por dentro" e "por fora", indústria × comércio, destacado × embutido × não incluído, e por que o destacado na venda final representa a cadeia nos tributos não cumulativos.
- **Pontos de atenção:** o 14 foi reescrito, e entram o 15 (CBS e IBS na base do ICMS, ponto em aberto) e o 16 (o total não é a carga tributária completa). No ponto 5, a observação de que o IS é cobrado na indústria.

## 1.3.0 — 2026-11-23

### Novidades
- **Aba "Antes e depois".** Compara a carga de hoje com a de depois da reforma, item a item e no total.
  - **Hoje:** PIS/Cofins, ICMS ou ISS e IPI, mais a CBS e o IBS de teste, destacados e compensados.
  - **Depois:** CBS, IBS, Imposto Seletivo e o ICMS/ISS que continua.
  - **O que migra:** PIS/Cofins → CBS; IPI → Imposto Seletivo ou zero.
  - **O que fica:** ICMS/ISS, com a redução de 2029 a 2032.
  - **Preço estimado:** com margem constante e repasse integral.
  - **Composição do preço:** barras com cada tributo.
- Os tributos novos vêm da calculadora oficial, com a base de cálculo pelas regras da base unificada: sem ICMS/ISS e PIS/Cofins, e com o Imposto Seletivo. Os tributos atuais são estimados a partir de padrões editáveis:
  - ICMS pela alíquota geral de cada estado em 2026;
  - PIS/Cofins pelo regime (9,25% ou 3,65%), com zero na cesta básica e no hortifrúti;
  - ISS de 5% nos serviços;
  - IPI igual ao Imposto Seletivo nos produtos sujeitos a ele.
- Documentação: guia da aba nova, ponto de atenção 14 (premissas da estimativa) e a diferença entre *Comparar datas* e *Antes e depois*.

## 1.2.0 — 2026-11-23

### Documentação
- **Novo: [Pontos de atenção](docs/pontos-de-atencao.md).** Treze situações em que o resultado pode enganar, cada uma com o que fazer. Entre elas: o cupom mostra só os tributos novos; a comparação 2026 × 2027 não é aumento de preço; os valores de 2026 são de teste; as alíquotas de 2027 em diante são estimativas; a classificação depende da operação; itens com erro ficam fora do total; a versão do motor muda resultados.
- **Novo: [Entenda a reforma](docs/entenda-a-reforma.md).** Os tributos, o cronograma de 2026 a 2033, os benefícios por anexo, o Imposto Seletivo de 2027 e um glossário dos termos da tela.
- **Novo: [Diferenças que confundem](docs/diferencas.md).** Comparações lado a lado, como calculado × simulado, redução de 100% × imunidade × isenção, NCM × NBS, CST × cClassTrib e o que vale em todas as abas × o que é de cada aba.
- **Novo: [Perguntas frequentes](docs/perguntas-frequentes.md).**
- README e aba *Ajuda* destacam os pontos de atenção antes do uso.

### Imposto Seletivo
- Textos da tela e exemplos atualizados com as alíquotas de 2027 da **Medida Provisória 1.399/2026** (bebidas açucaradas 2,6%, cerveja de malte 4,2%…) e com o início da cobrança em 2 de fevereiro de 2027. Antes, a tela dizia que a lei ainda não havia definido as alíquotas, e os exemplos usavam 10%.

## 1.1.0 — 2026-11-23

### Novidades
- **Sugestão da classificação tributária pelo NCM.** Abaixo de cada item aparecem as classificações às quais o NCM está vinculado na base oficial, com o percentual de redução e o trecho do anexo da LC 214. Basta um clique para escolher. Quando o NCM não tem benefício vinculado, a tela usa `000001` e avisa. A tela também avisa, antes de calcular, quando a classificação escolhida não vale para o NCM (erro REG-011). A relação é extraída do banco de cada versão instalada e se atualiza junto com o motor.
- A aba **Consultar códigos** mostra a quais classificações cada NCM está vinculado.
- **Selos "vale em todas as abas" e "só nesta aba"** deixam claro o que é compartilhado (itens e local) e o que é de cada aba (data e alíquotas).
- **Aba Comparar datas refeita:**
  - mostra o resumo da nota usada, com o botão de editar;
  - tem campos próprios de alíquotas para cada data de 2027 em diante;
  - tem um quadro de Imposto Seletivo para os itens que pagam IS.

### Correções
- **Comparar datas pedia uma alíquota sem campo na tela.** Quando a nota estava numa data de 2026, a comparação pedia a alíquota do Imposto Seletivo, mas o campo não existia. Agora o campo aparece no item sempre que o produto paga IS, e também no quadro da comparação.
- **Alíquotas de 2027 em diante.** A partir da versão 1.7.2, a base oficial não traz mais alíquotas de referência para esses anos. A tela preenchia 0% ou deixava os campos vazios sem explicar. Agora ela preenche estimativas marcadas: CBS de 8,8%, como no exemplo da documentação oficial, e IBS de 0,05% + 0,05% em 2027 e 2028, fixados pela EC 132. De 2029 em diante pede o IBS.

## 1.0.0 — 2026-11-23

Primeira versão.

- Inicialização com um clique no Windows (`iniciar.bat`) e no Linux (`iniciar.sh`), com JDK 25 portátil.
- Instalação e atualização automáticas da calculadora oficial da Receita Federal (por tag), com troca do motor sem interromper o uso.
- Front-end com montagem de nota, autocompletar de NCM, classificações por data, alíquotas de referência pré-preenchidas a partir de 2027, Imposto Seletivo, cupom de resultado, detalhamento com memória de cálculo, CSV e JSON.
- Comparação da mesma nota em duas datas.
- Consulta de NCM e de classificações tributárias.
- Exemplos prontos: cesta básica, compras do dia a dia e o exemplo oficial.
- CI: análise estática, teste de fumaça e instalação real semanal em Ubuntu, Debian, Fedora e Windows.
