# Como funciona

```
 ícone (versão instalada)                          iniciar.sh / iniciar.bat (versão portátil)
   Windows: CalculadoraRTC.exe                       dados em ./dados, registro no terminal
   Linux:   /usr/bin/calculadora-rtc
   dados na pasta do usuário, sem terminal, --atalho
   │                                                   │
   └──────────────────────┬────────────────────────────┘
                          ▼
 iniciar.sh / scripts/iniciar.ps1
   │  baixa o JDK 25 portátil (Eclipse Temurin) para dados/jdk na 1ª vez,
   │  e de novo a cada 90 dias (correções de segurança)
   ▼
 app/CalculadoraRTC.java  ← um único arquivo Java, sem dependências
   │
   ├─ servidor web local (porta 8090)
   │    ├─ /            → front-end (pasta web/)
   │    ├─ /api/**      → repassa para o motor oficial (proxy)
   │    └─ /painel/**   → status, atualização e log
   │
   └─ motor de cálculo = JAR oficial da Receita (porta interna aleatória,
        só em 127.0.0.1, com -XX:-UseBASE64Intrinsics contra o Java4Shell)
        dados/motor/<versão>/api-regime-geral.jar
        dados/motor/<versão>/calculadora/db/calculadora-pro.db
```

## Conferência de NF-e

O XML é lido no navegador (`web/nfe.js`). Para cada item, a tela:

1. chama `POST /api/calculadora/base-calculo/base-calculo-unificada` com os componentes da nota (`vProd`, `vFrete`, `vSeg`, `vOutro`, `vDesc`, `vII`, `vPIS`, `vCOFINS`, `vICMS`, `vICMSUFDest`, `vFCP`, `vFCPUFDest`, `vICMSMono`, `vISSQN`, `vIS`), o ano de emissão e o modelo (55 ou 65). A calculadora oficial devolve a base de CBS e IBS (`baseRG`) e a do Imposto Seletivo (`baseIS`), aplicando a vigência de cada componente;
2. manda a operação para `POST /api/calculadora/observabilidade/regime-geral` com `tpDoc`, a data e o local da nota, o CST e a classificação de cada item e essas bases. Se a nota traz compra governamental (`ide/gCompraGov`), a operação leva o `gCompraGov` (ente e tipo de operação); se o item traz tributação regular (`gTribRegular`), leva o `tributacaoRegular` com o CST e a classificação de lá. Nos itens com Imposto Seletivo, envia o grupo `impostoSeletivo` com a base do IS e o valor informado na nota, e a calculadora troca o informado pelo que ela calcula;
3. compara base, CBS, IBS e Imposto Seletivo com o que a nota destacou, aceitando até 1 centavo de diferença (`TOLERANCIA` em `web/nfe.js`);
4. compara os **grupos específicos** do item: diferimento (`gDif`), devolução de tributo (`gDevTrib`), redução (`gRed`), tributação regular (`gTribRegular`), compra governamental (`gTribCompraGov`), crédito presumido (`gCredPresOper`, `gIBSCredPres`, `gCBSCredPres`), monofasia (`gMono…`), estorno de crédito, ajuste de competência e crédito presumido da ZFM. A nota (XML) e a resposta da calculadora (JSON) usam os mesmos nomes, então os dois lados viram listas "caminho → valor" (`gruposDoXml`, `gruposDoJson`) e são comparados campo a campo (`compararGrupos`):
   - campo dos dois lados com valor diferente: **diverge**;
   - grupo que a calculadora calcula e a nota não traz: **diverge**;
   - grupo que só a nota traz: aparece como "sem cálculo da calculadora oficial para comparar", sem contar como divergência (a calculadora não calcula, por exemplo, devolução de tributo nem estorno de crédito);
   - grupo zerado não conta: a calculadora devolve `gRed` com `pRedAliq` 0 quando não há redução, e `gDif` com `pDif` 0 quando não há diferimento.

### Testes com XMLs públicos

`bash dev/baixar_xml_publicos.sh` baixa para `dados/xml-publicos/` os XMLs de teste da própria calculadora oficial (`ReceitaFederal/calculadora-rtc-regime-regular`, licença MIT) e as notas de exemplo do leiaute do sped-nfe. Nada disso entra no repositório. Com essa pasta, o teste de tela (`dev/teste_tela.py`):

- abre as notas públicas e confere que os grupos específicos são lidos;
- confere que o XML que a calculadora gera (`entradas/xml/nfe.xml`) bate com o JSON de onde ele saiu, e que um valor mudado, um grupo faltando e um grupo a mais dão o resultado esperado;
- com a calculadora oficial de verdade (`--motor-real`, no workflow do motor oficial), calcula os cenários de teste dela (diferimento, redução, monofasia, tributação regular, compras governamentais), pede o XML a ela (`POST /api/calculadora/xml/generate?tipo=nfe`), monta uma NF-e com esses grupos e confere: tem de dar "confere" em todos os itens. Com um valor de grupo mudado, tem de divergir.

Numa nota emitida antes de 2 de fevereiro de 2027, o grupo `impostoSeletivo` vai com alíquota zero (MP 1.399/2026, art. 19).

## Link da nota

**Copiar link** grava o estado da tela (o mesmo do `localStorage`, sem a NF-e) em JSON, comprime com `deflate-raw` (`CompressionStream` do navegador) e põe no endereço depois de `#nota=`. A parte depois de `#` não é enviada a nenhum servidor. Ao abrir, a tela descomprime, grava no `localStorage` e recarrega.

## O que a tela faz além de repassar

Toda conta de CBS, IBS e Imposto Seletivo é da calculadora oficial. A tela acrescenta só o que a calculadora ainda não cobre, sempre avisando na própria tela. Os números desses acréscimos (e os tributos de hoje da aba *Antes e depois*: ICMS de cada estado, PIS/Cofins e monofásico) ficam todos em `web/parametros.js`, com a fonte e a data em que foram conferidos:

| O quê | Onde no código | Por quê |
|---|---|---|
| CBS de 10,4% e IBS de 0,05% + 0,05% de 2027 em diante | `cbsReferencia` e `ibs20272028` em `web/parametros.js`; `ESTIMATIVAS` em `web/app.js` | A base oficial não traz a referência desses anos e a API exige as alíquotas. Cada ano que o Senado fixar ganha uma linha em `cbsReferencia.anos`, com a fonte |
| IS de 2,6% (2202.10.00) e 4,2% (2203) | `impostoSeletivo.sugestoes` em `web/parametros.js` | A base oficial traz o IS sem alíquota; a MP 1.399/2026 fixou essas |
| IS zero de 1º/1 a 1º/2/2027 | `impostoSeletivo.inicio` em `web/parametros.js` (usado como `INICIO_IS` em `web/itens.js` e `web/nfe.js`) | A MP só produz efeitos em 2/2/2027; a base oficial começa em 1º/1 |
| Tributos de hoje, ICMS por estado | aba *Antes e depois*, em `web/comparar.js` | A calculadora oficial não calcula PIS/Cofins, ICMS, ISS nem IPI |
| Alíquota efetiva e partilha do Simples, DAS da nota | `web/simples.js` (tabelas da LC 214/2025) | A calculadora do Simples recebe as alíquotas efetivas prontas (o PGDAS as calcula) e não calcula o DAS |

## Por que assim

- **Uma só lógica para todos os sistemas.** Toda a inteligência (descobrir versões, baixar, compilar, subir, trocar) está em Java, que roda igual no Windows e no Linux. Os scripts só cuidam do Java portátil.
- **Nada a instalar no sistema.** O JDK fica em `dados/jdk`. Não é preciso `sudo`/administrador, `apt`/`dnf`, Git nem Docker.
- **Front e API na mesma origem.** O painel repassa `/api/**` para o motor, então o navegador não esbarra em CORS e a porta do motor fica escondida. O Swagger oficial continua acessível em `/api/swagger-ui.html`.
- **Só aceita conexões do próprio computador** (`127.0.0.1`), a não ser que você use `--rede`. Com `--rede`, quem vem de outro computador passa pela página `/acesso` e digita o código de 6 dígitos mostrado no terminal; acertando, recebe um cookie (`HttpOnly`, `SameSite=Strict`) com um segredo aleatório de 256 bits, válido até a calculadora fechar. Cinco erros seguidos bloqueiam o endereço por 1 minuto, dobrando a cada bloqueio (até 1 hora). `/painel/encerrar`, `/painel/atualizar` e `/painel/log` atendem só a própria máquina (classe `AcessoRede` e `soDestaMaquina` em `CalculadoraRTC.java`).

## Atualização do motor

1. **Descobrir versões.** O programa lê `https://github.com/ReceitaFederal/calculadora-rtc-regime-regular.git/info/refs?service=git-upload-pack`, o mesmo endpoint que o `git` usa, e pega a maior tag de versão (ex.: `1.7.3`). Esse endpoint não tem o limite de requisições da API do GitHub.
2. **Baixar.** `…/archive/refs/tags/<versão>.zip` vai para `dados/fontes/<versão>`.
3. **Gerar o banco** (passo 3 do README oficial): `mvnw flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf`.
4. **Compilar** (passo 6 do README oficial, sem os testes): `mvnw clean package -DskipTests`.
   Os passos 3 e 4 baixam o Maven e as dependências do repositório central (`repo.maven.apache.org`). Se ele recusar por excesso de pedidos (HTTP 429), o programa passa a usar o espelho `maven-central.storage-download.googleapis.com/maven2/` (cópia fiel do central, mantida no Google Cloud Storage): o `maven-wrapper.jar` é tentado no espelho na mesma hora, e as execuções seguintes do Maven recebem `-gs .mvn/espelho-central.xml` (um `<mirror>` do `central`) e `MVNW_REPOURL`. `CALC_RTC_ESPELHO_MAVEN` troca o espelho (`-` desliga).
5. **Publicar** o JAR e o banco em `dados/motor/<versão>/`. A pasta é montada como `.tmp` e renomeada no fim, para não deixar uma versão pela metade.
6. **Trocar sem parar.** O motor novo sobe numa porta livre. Quando `GET /api/calculadora/dados-abertos/versao` responde 200, o proxy passa a apontar para ele e o antigo é desligado.
7. **Limpar.** Ficam a versão em uso e a anterior. As mais antigas e o código-fonte são apagados.

Se qualquer passo falhar, a versão em uso continua ativa e o erro aparece na tela (chip de versão e aba *Ajuda*). A próxima tentativa acontece na verificação seguinte ou pelo botão *Procurar atualização agora*.

### Motor do Simples Nacional

Depois do motor do regime regular, o painel prepara a [calculadora oficial do Simples Nacional](https://github.com/ReceitaFederal/calculadora-rtc-simples-nacional) (`CALC_RTC_REPO_SIMPLES` troca o repositório), do mesmo jeito: descobre a maior tag, baixa, compila com `mvnw clean package -DskipTests` e guarda o JAR em `dados/motor-simples/<versão>/api-simples-nacional.jar`. Ela não tem banco próprio: lê o `calculadora/db/calculadora-pro.db` do motor do regime regular, por isso sobe com a pasta da versão em uso dele como diretório de trabalho e é reiniciada quando essa versão muda. Sobe em `127.0.0.1`, numa porta livre, com a porta de métricas desligada (`-Dmanagement.server.port=-1`), e fica pronta quando `GET /api/versao` responde. A tela chama `/api-simples/**`, que o painel repassa como `/api/**`.

Se ela não puder ser instalada (sem internet na primeira vez, falha na compilação), a calculadora continua funcionando: a tela calcula o Simples pelas tabelas da lei, marca os itens como *Estimado* e avisa. O estado aparece em `/painel/status` (campo `simples`) e na aba *Ajuda*. Com `--api-externa`, o motor do Simples é procurado no mesmo endereço; `--api-externa-simples URL` aponta para outro.

A verificação roda ao iniciar e a cada `CALC_RTC_HORAS_VERIFICACAO` horas (padrão 6). Para fixar uma versão use `--versao 1.7.3`. Para não procurar novidades use `--sem-atualizacao`.

## Sugestões de classificação tributária

Ao subir cada versão do motor, o gerenciador lê do banco oficial a relação entre NCMs e classificações tributárias: a tabela `NCM_APLICAVEL`, com as exceções e o texto dos anexos da LC 214. Ele grava essa relação em `dados/motor/<versão>/ncm-classificacoes.json`, servida em `/painel/ncm-classificacoes`. Para ler o SQLite, usa o driver que já vem dentro do JAR oficial (`BOOT-INF/lib/sqlite-jdbc-*.jar`), então nenhuma dependência extra é baixada. Se algo falhar, a calculadora funciona normalmente, só sem as sugestões.

## Onde ficam os arquivos

```
dados/
├── painel.porta               porta do painel aberto (apagado ao encerrar)
├── jdk/                       Java 25 portátil (.baixado-em guarda a data do download)
├── motor/
│   ├── atual                  versão em uso
│   ├── 1.7.3/                 JAR + banco + relação NCM × classificação de cada versão
│   └── ...
├── fontes/                    temporário durante a compilação
└── logs/
    ├── instalacao-<versão>.log    saída do Maven
    ├── motor.log                  saída da calculadora oficial
    └── painel.log                 registro do gerenciador, quando aberto pelo ícone
```

Na versão portátil, `dados/` fica ao lado dos arquivos; na instalada, é a pasta de dados da tabela acima.

As dependências do Maven ficam no cache padrão do usuário (`~/.m2`). Para "zerar" a ferramenta, apague a pasta `dados/`.

## Endpoints do painel

| Método e caminho | Retorno |
|---|---|
| `GET /painel/status` | Estado (`verificando`, `baixando`, `compilando`, `subindo`, `pronto`, `erro`), versão instalada e disponível, última verificação e erro. |
| `POST /painel/atualizar` | Procura versão nova agora. Se o motor estiver parado, tenta subir de novo. |
| `GET /painel/log` | Últimas 200 linhas do log mais recente. |
| `GET /painel/ncm-classificacoes` | Relação NCM × classificação tributária da versão em uso (base das sugestões da tela). |
| `POST /painel/encerrar` | Encerra o painel e o motor oficial (botão *Encerrar a calculadora* e atalho *Encerrar*). |
| `GET /painel/ponte/proximo` | Ponte Jano: a tela espera (até 20 s) um pedido do Aprendiz. 204 = nenhum. Só da própria máquina. |
| `POST /painel/ponte/resposta?interno=N&status=S` | Ponte Jano: a tela devolve a resposta do pedido `N`. Só da própria máquina. |
| `GET /painel/ponte/assistente` | `{"disponivel": true}` se o Aprendiz estiver instalado (mostra o botão). Só da própria máquina. |
| `POST /painel/ponte/abrir-assistente` | Abre o Aprendiz em modo ferramenta, com o comando do manifesto `aprendiz.json`. Só da própria máquina. |

## Ponte Jano (Aprendiz)

A calculadora segue o contrato da [Ponte Jano](https://github.com/Jano-Projects/aprendiz-dev/blob/main/docs/referencia/ponte.md), que deixa o Aprendiz comandá-la:

- **Ao abrir**, o painel grava o manifesto `calculadora-rtc.json` (ações `comparar_tributacao`, `ver_ano_a_ano`, `calcular_item`, `adicionar_item`, `calcular_nota`, `resumir_nota`, `resumir_conferencia`, `consultar_ncm`, `mostrar_resultado`, `listar_itens`, `mostrar_aliquotas`, `mostrar_operacao`, `mostrar_comparacao` e `mostrar_nfe`) em `~/.local/share/jano/ferramentas/` (Windows: `%LOCALAPPDATA%\Jano\ferramentas\`) e abre um canal só em `127.0.0.1`, numa porta escolhida pelo sistema, com um token novo. Porta e token ficam num arquivo privado (`~/.local/state/jano/ponte/`, permissão 600), apagado ao fechar.
- **Quem executa é a tela** (`web/ponte.js`): o painel Java só repassa o pedido por `/painel/ponte/proximo` e devolve ao Aprendiz o que a tela responder. Assim o Aprendiz faz o que uma pessoa faria (preenche, troca de aba, calcula) e o resultado aparece na tela, destacado. Sem nenhuma aba aberta, o painel abre a tela no navegador e espera até 20 s.
- **Antigos e novos na resposta** (2.1): a comparação e o ano a ano devolvem ao Aprendiz os tributos antigos e os novos, além do texto, para ele responder com os números da tela. Origem, destino, quem compra e quem vende vão como parâmetros opcionais (`uf` e `escolha`); sem eles, vale o que está na tela.
- **Consultas** (2.2): as ações com `"consulta": true` no manifesto (`resumir_*`, `mostrar_*` e `listar_itens`) só leem o que está na tela. O Aprendiz as usa para responder perguntas (*quanto deu a CBS da nota?*) e nunca usa uma pergunta para mudar a nota. Uma consulta não calcula: se a nota mudou depois do último cálculo, a resposta avisa.
- **Segurança**: o canal do Aprendiz exige o token; as rotas `/painel/ponte/*` recusam qualquer acesso que não venha da própria máquina, mesmo com `--rede`.
- O painel não lê o pedido: a tela valida tudo. O JSON que o Java precisa ler (o `aprendiz.json`, para o botão) é lido sem bibliotecas.

## Versão instalada: lançadores e instaladores

Os instaladores colocam os **mesmos arquivos** da versão portátil (`app/`, `web/` e o script de inicialização) numa pasta do sistema, mais um lançador que faz o papel do terminal:

| | Windows | Debian, Ubuntu, Fedora |
|---|---|---|
| Instalador | `CalculadoraRTC-<versão>-instalador-windows.msi` (Windows Installer com WiX, `empacotar/windows/instalador.json`) | `.deb` e `.rpm` (`empacotar/linux/`) |
| Programa | `C:\Program Files\Calculadora RTC` (*Arquivos de Programas*, para todos os usuários) | `/usr/share/calculadora-rtc` |
| Lançador (o ícone) | `CalculadoraRTC.exe` (`empacotar/windows/Lancador.cs`, sem console) | `/usr/bin/calculadora-rtc` (`empacotar/linux/calculadora-rtc`) |
| Dados (Java, motor, registros) | `%LOCALAPPDATA%\CalculadoraRTC` | `~/.local/share/calculadora-rtc` |
| Encerrar | Menu Iniciar → *Encerrar a Calculadora RTC* | Menu de aplicativos → botão direito no ícone → *Encerrar a calculadora* |

O lançador:

1. aponta a pasta de dados para a do usuário (`CALC_RTC_DADOS`), porque a pasta do programa não é gravável;
2. se falta o Java, ou a cópia tem mais de 90 dias, roda o script com `--so-java` **com uma janela visível**: no Windows, a janela do PowerShell com o andamento do download; no Linux, uma janela de progresso (`zenity` ou `kdialog`; sem eles, um aviso na área de notificações);
3. sobe o gerenciador **em segundo plano** com `--atalho`, com o registro em `logs/painel.log` da pasta de dados.

No modo `--atalho`, o gerenciador se encerra sozinho depois de `CALC_RTC_ENCERRAR_MIN` minutos (padrão 20) sem receber nenhuma consulta da tela. A tela consulta `/painel/status` a cada minuto enquanto alguma aba está aberta, então isso só acontece depois que a última aba é fechada. Durante uma instalação ou atualização do motor, ele espera terminar.

**Uma calculadora por pasta de dados.** Ao subir, o painel grava a porta em `painel.porta`, dentro da pasta de dados. Ao abrir de novo, se essa porta responde, o gerenciador novo só abre o navegador nela e termina. Isso vale também para a versão portátil: duas cópias disputariam a pasta do motor durante uma atualização.

Ao desinstalar no Windows, a calculadora aberta é encerrada e a pasta de dados é apagada. No Linux, o gerenciador de pacotes não mexe nas pastas dos usuários: veja [como desinstalar](solucao-de-problemas.md#desinstalar).
