/*
 * Calculadora RTC Fácil - gerenciador local
 *
 * Programa único (sem dependências) que:
 *   1. descobre a versão mais recente da calculadora oficial no GitHub;
 *   2. baixa o código-fonte da versão, gera o banco e compila o JAR;
 *   3. sobe o motor de cálculo (backend oficial) em segundo plano;
 *   4. serve o front-end amigável e repassa /api/** para o motor;
 *   5. verifica novas versões periodicamente e troca o motor sem parar o painel.
 *
 * Executado pelos scripts iniciar.sh / iniciar.bat com:
 *   java app/CalculadoraRTC.java --base <pasta-do-projeto> [opções]
 *
 * Licença MIT.
 */

import com.sun.net.httpserver.Filter;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.awt.Desktop;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.regex.*;
import java.util.stream.*;
import java.util.zip.*;

public class CalculadoraRTC {

    // ------------------------------------------------------------------ configuração
    static final String REPO_PADRAO = "https://github.com/ReceitaFederal/calculadora-rtc-regime-regular";
    // Segunda calculadora oficial: CBS e IBS de quem é do Simples Nacional (dentro do DAS). Usa o mesmo banco de
    // dados da calculadora do regime regular, por isso sobe na pasta do motor do regime regular em uso.
    static final String REPO_SIMPLES_PADRAO = "https://github.com/ReceitaFederal/calculadora-rtc-simples-nacional";
    static final String VERSAO_PAINEL = "2.2.0";

    // Pastas: base = onde estão app/ e web/; dados = o que é baixado e gerado (motores, fontes, logs, JDK).
    // Na versão portátil (ZIP ou git clone), dados fica dentro da própria pasta (base/dados). Na versão
    // instalada, a pasta do programa não é gravável, e os lançadores apontam dados para a pasta do usuário
    // (CALC_RTC_DADOS ou --dados): ~/.local/share/calculadora-rtc no Linux, %LOCALAPPDATA%\CalculadoraRTC no Windows.
    static Path base, dados, dirWeb, dirMotores, dirMotoresSimples, dirFontes, dirLogs;
    static String dadosEscolhido = env("CALC_RTC_DADOS", null);
    static String repo = env("CALC_RTC_REPO", REPO_PADRAO);
    static String repoSimples = env("CALC_RTC_REPO_SIMPLES", REPO_SIMPLES_PADRAO);
    static int portaWeb = Integer.parseInt(env("CALC_RTC_PORTA", "8090"));
    static long horasEntreVerificacoes = Long.parseLong(env("CALC_RTC_HORAS_VERIFICACAO", "6"));
    static boolean abrirNavegador = true, rede = false, semAtualizacao = false, instalarESair = false;
    static String apiExterna = null; // modo desenvolvimento: não gerencia o motor
    static String apiExternaSimples = null; // idem, para o motor do Simples (padrão: o mesmo endereço de --api-externa)
    static String versaoFixa = env("CALC_RTC_VERSAO", null);
    // Modo atalho (aberto pelo ícone, sem terminal): não há Ctrl+C, então o painel se encerra sozinho
    // depois de alguns minutos sem nenhuma aba da calculadora aberta (a tela consulta /painel/status a cada minuto).
    static boolean atalho = false;
    static long minutosSemUso = Long.parseLong(env("CALC_RTC_ENCERRAR_MIN", "20"));
    static final AtomicLong ultimoAcesso = new AtomicLong(System.currentTimeMillis());
    static volatile int portaPainel = -1;

    // ------------------------------------------------------------------ estado
    static final Object trava = new Object();
    static volatile String estado = "iniciando";      // iniciando|verificando|baixando|compilando|subindo|pronto|erro
    static volatile String mensagem = "Iniciando o painel...";
    static volatile String versaoInstalada = null;
    static volatile String versaoDisponivel = null;
    static volatile String ultimaVerificacao = null;
    static volatile String erroAtualizacao = null;
    static volatile boolean atualizando = false;
    static volatile Process motor = null;
    static volatile int portaMotor = -1;
    static final AtomicReference<Path> ultimoLog = new AtomicReference<>();

    // Estado do motor do Simples Nacional. Ele é opcional: se não instalar ou não subir, a tela continua
    // funcionando e calcula o Simples pelas tabelas da lei (marcando o resultado como estimativa).
    static volatile String estadoSimples = "aguardando";   // aguardando|baixando|compilando|subindo|pronto|erro
    static volatile String mensagemSimples = "O motor do Simples Nacional é preparado depois do motor principal.";
    static volatile String versaoSimples = null;
    static volatile String versaoSimplesDisponivel = null;
    static volatile Process motorSimples = null;
    static volatile int portaMotorSimples = -1;

    // http: downloads no GitHub (segue redirecionamentos); httpLocal: conversa com o motor em 127.0.0.1
    static final HttpClient http = HttpClient.newBuilder()
            .followRedirects(HttpClient.Redirect.NORMAL)
            .connectTimeout(Duration.ofSeconds(20))
            .build();
    static final HttpClient httpLocal = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5))
            .build();
    static final ScheduledExecutorService agendador = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "atualizador");
        t.setDaemon(true);
        return t;
    });

    // ================================================================== main
    /** Ponto de entrada: lê as opções, cria as pastas, sobe o painel web e prepara o motor em segundo plano.
     *  Com --instalar-e-sair (usado na CI), só instala, faz um cálculo de teste e termina. */
    public static void main(String[] args) throws Exception {
        lerArgumentos(args);
        dados = dadosEscolhido != null ? Paths.get(dadosEscolhido).toAbsolutePath().normalize() : base.resolve("dados");
        dirWeb = base.resolve("web");
        dirMotores = dados.resolve("motor");
        dirMotoresSimples = dados.resolve("motor-simples");
        dirFontes = dados.resolve("fontes");
        dirLogs = dados.resolve("logs");
        for (Path p : List.of(dados, dirMotores, dirMotoresSimples, dirFontes, dirLogs)) Files.createDirectories(p);

        log("Calculadora RTC Fácil " + VERSAO_PAINEL + " | Java " + Runtime.version());
        log("Pasta: " + base + (dados.startsWith(base) ? "" : " | dados: " + dados));

        // Já existe uma calculadora aberta com esta mesma pasta de dados? Então só abre o navegador nela.
        // Duas instâncias disputariam a pasta do motor (instalação e troca de versão).
        if (!instalarESair && apiExterna == null) {
            int aberta = painelJaAberto();
            if (aberta > 0) {
                String url = "http://localhost:" + aberta + "/";
                log("A calculadora já está aberta em " + url + " (abrindo no navegador).");
                if (abrirNavegador) { abrirNoNavegador(url); Thread.sleep(3000); }
                System.exit(0);
            }
        }

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            pararMotor(motorSimples);
            pararMotor(motor);
            apagarArquivoDaPorta();
        }, "desligamento"));

        if (instalarESair) { // usado na CI e para pré-instalar: prepara, testa o motor e sai
            prepararNaInicializacao(false);
            boolean ok = "pronto".equals(estado) && motor != null && motor.isAlive();
            if (ok) {
                String falha = calculoDeTeste();
                ok = falha == null;
                if (!ok) mensagem = falha;
            }
            log(ok ? "OK: motor " + versaoInstalada + " instalado e calculando." : "FALHOU: " + mensagem);
            if (ok) { // o motor do Simples também precisa instalar e calcular
                prepararSimples();
                String falha = "pronto".equals(estadoSimples) ? calculoDeTesteSimples() : mensagemSimples;
                ok = falha == null;
                log(ok ? "OK: motor do Simples Nacional " + versaoSimples + " instalado e calculando." : "FALHOU (Simples Nacional): " + falha);
            }
            pararMotor(motorSimples);
            pararMotor(motor);
            System.exit(ok ? 0 : 1);
        }

        int porta = iniciarServidorWeb();
        portaPainel = porta;
        Ponte.iniciar(); // Ponte Jano: o Aprendiz pode comandar a calculadora (nunca impede de abrir)
        Files.writeString(dados.resolve(ARQ_PORTA), String.valueOf(porta)); // para a próxima abertura achar esta
        String url = "http://localhost:" + porta + "/";
        log("Painel disponível em " + url + (rede ? " (também acessível pela rede local)" : ""));
        if (rede) log("Código de acesso para os outros computadores da rede: " + AcessoRede.codigoFormatado()
                + " (muda a cada abertura; quem usa este computador não precisa dele).");
        if (abrirNavegador) abrirNoNavegador(url);

        if (apiExterna != null) {
            estado = "pronto";
            mensagem = "Usando motor externo em " + apiExterna;
            versaoInstalada = "externo";
            if (apiExternaSimples == null) apiExternaSimples = apiExterna;
            estadoSimples = "pronto";
            mensagemSimples = "Usando motor do Simples externo em " + apiExternaSimples;
            versaoSimples = "externo";
        } else {
            // Primeira preparação (pode levar alguns minutos na primeira vez); o motor do Simples vem em seguida
            agendador.execute(() -> prepararNaInicializacao(true));
            if (!semAtualizacao && versaoFixa == null && horasEntreVerificacoes > 0) {
                agendador.scheduleWithFixedDelay(() -> verificarEAtualizar(false),
                        horasEntreVerificacoes, horasEntreVerificacoes, TimeUnit.HOURS);
            }
        }
        if (atalho && minutosSemUso > 0) {
            vigiarUso();
            log("Aberta pelo atalho: encerra sozinha " + minutosSemUso + (minutosSemUso == 1 ? " minuto" : " minutos")
                    + " depois que a última aba for fechada.");
        } else {
            log("Deixe esta janela aberta enquanto usa a calculadora. Para encerrar: Ctrl+C (ou feche a janela).");
        }
        Thread.currentThread().join();
    }

    /** Interpreta as opções da linha de comando (as mesmas de iniciar.sh / iniciar.bat). */
    static void lerArgumentos(String[] args) {
        String b = null;
        for (int i = 0; i < args.length; i++) {
            switch (args[i]) {
                case "--base" -> b = args[++i];
                case "--porta" -> portaWeb = Integer.parseInt(args[++i]);
                case "--sem-navegador" -> abrirNavegador = false;
                case "--rede" -> rede = true;
                case "--sem-atualizacao" -> semAtualizacao = true;
                case "--instalar-e-sair" -> { instalarESair = true; abrirNavegador = false; }
                case "--versao" -> versaoFixa = args[++i];
                case "--api-externa" -> apiExterna = args[++i].replaceAll("/+$", "");
                case "--api-externa-simples" -> apiExternaSimples = args[++i].replaceAll("/+$", "");
                case "--dados" -> dadosEscolhido = args[++i];
                case "--atalho" -> atalho = true;
                case "--ajuda", "-h", "--help" -> { ajuda(); System.exit(0); }
                default -> { System.err.println("Opção desconhecida: " + args[i]); ajuda(); System.exit(2); }
            }
        }
        base = Paths.get(b != null ? b : ".").toAbsolutePath().normalize();
    }

    /** Texto de --ajuda. */
    static void ajuda() {
        System.out.println("""
            Uso: iniciar.sh | iniciar.bat [opções]

              --porta N            porta do painel (padrão 8090)
              --rede               aceita acessos de outros computadores da rede
              --sem-navegador      não abre o navegador automaticamente
              --sem-atualizacao    não procura versões novas (usa a instalada)
              --versao X           usa uma versão específica da calculadora oficial (ex.: 1.7.3)
              --instalar-e-sair    só instala/atualiza o motor, testa e encerra (útil para CI)
              --api-externa URL    não gerencia o motor; usa um já em execução (desenvolvimento)
              --api-externa-simples URL  idem, para o motor do Simples Nacional (padrão: o de --api-externa)
              --dados PASTA        onde guardar o Java, o motor e os logs (padrão: ./dados)
              --atalho             modo do ícone: encerra sozinha quando nenhuma aba estiver aberta
              --so-java            (só nos scripts) baixa ou atualiza o Java portátil e encerra
            """);
    }

    // ================================================================== ciclo do motor
    /** Primeira preparação ao abrir: usa a versão fixada (--versao), ou procura a mais recente e instala se preciso;
     *  sem internet, sobe a última versão já instalada. */
    static void prepararNaInicializacao(boolean comSimples) {
        try {
            versaoInstalada = lerTexto(dirMotores.resolve("atual"));
            if (versaoFixa != null) {
                if (!motorValido(versaoFixa)) instalarVersao(versaoFixa);
                trocarMotor(versaoFixa);
                if (comSimples) prepararSimples();
                return;
            }
            if (!semAtualizacao) verificarEAtualizar(true); // instala e sobe se houver versão nova
            if (motor == null || !motor.isAlive()) {
                if (!motorValido(versaoInstalada)) {
                    throw new IllegalStateException("Nenhuma versão do motor de cálculo está instalada e não foi possível instalar: "
                            + (erroAtualizacao != null ? erroAtualizacao : "verifique a conexão com a internet."));
                }
                trocarMotor(versaoInstalada);
            }
            if (comSimples) prepararSimples();
        } catch (Exception e) {
            estado = "erro";
            mensagem = descrever(e);
            log("ERRO: " + mensagem);
        }
    }

    /** Procura uma versão nova; se houver, instala e troca o motor em execução. */
    static void verificarEAtualizar(boolean inicializacao) {
        synchronized (trava) {
            if (atualizando) return;
            atualizando = true;
        }
        try {
            if (inicializacao) definir("verificando", "Procurando a versão mais recente da calculadora oficial...");
            String ultima = descobrirUltimaVersao();
            versaoDisponivel = ultima;
            ultimaVerificacao = agora();
            erroAtualizacao = null;
            log("Versão mais recente publicada: " + ultima + " | instalada: " + Objects.toString(versaoInstalada, "nenhuma"));
            if (!ultima.equals(versaoInstalada) || !motorValido(ultima)) {
                if (!motorValido(ultima)) instalarVersao(ultima);
                trocarMotor(ultima);
            } else if (motor != null) {
                definir("pronto", "Motor de cálculo " + versaoInstalada + " pronto (já é a versão mais recente).");
            }
        } catch (Exception e) {
            erroAtualizacao = descrever(e);
            ultimaVerificacao = agora();
            log("Não foi possível atualizar agora: " + erroAtualizacao);
            if (motor != null) definir("pronto", "Motor " + versaoInstalada + " em uso (a atualização falhou e será tentada de novo depois).");
        } finally {
            atualizando = false;
        }
        // versão nova do motor do Simples (independente da do regime regular)
        if (!inicializacao && motor != null && motor.isAlive()) prepararSimples();
    }

    /** Maior tag de versão publicada no repositório oficial (ex.: 1.7.3). */
    static String descobrirUltimaVersao() throws IOException, InterruptedException {
        return descobrirUltimaVersao(repo);
    }

    /** Maior tag de versão publicada num repositório do GitHub. */
    static String descobrirUltimaVersao(String repositorio) throws IOException, InterruptedException {
        // Endpoint "smart HTTP" do git: lista as tags sem precisar de git nem da API (sem limite de requisições)
        String url = repositorio + ".git/info/refs?service=git-upload-pack";
        HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(url))
                .header("User-Agent", "calculadora-rtc-facil").timeout(Duration.ofSeconds(30)).build(),
                HttpResponse.BodyHandlers.ofString(StandardCharsets.ISO_8859_1));
        if (r.statusCode() != 200) throw new IOException("GitHub respondeu " + r.statusCode() + " ao listar as versões");
        Matcher m = Pattern.compile("refs/tags/([^\\s^{}\\x00]+)").matcher(r.body());
        Set<String> tags = new TreeSet<>(CalculadoraRTC::compararVersoes);
        while (m.find()) if (m.group(1).matches("v?\\d+(\\.\\d+)*")) tags.add(m.group(1));
        if (tags.isEmpty()) throw new IOException("nenhuma versão (tag) encontrada no repositório oficial");
        return ((TreeSet<String>) tags).last();
    }

    /** Compara versões pelos números (1.10.0 > 1.9.2), e não como texto. */
    static int compararVersoes(String a, String b) {
        int[] x = numeros(a), y = numeros(b);
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int c = Integer.compare(i < x.length ? x[i] : 0, i < y.length ? y[i] : 0);
            if (c != 0) return c;
        }
        return a.compareTo(b);
    }

    /** "v1.7.3" → [1, 7, 3]. */
    static int[] numeros(String v) {
        return Arrays.stream(v.replaceFirst("^v", "").split("\\D+")).filter(s -> !s.isEmpty())
                .mapToInt(s -> (int) Math.min(Integer.MAX_VALUE, Long.parseLong(s))).toArray();
    }

    /** A versão está instalada por completo (JAR e banco)? A instalação só publica a pasta no fim, de forma atômica. */
    static boolean motorValido(String versao) {
        if (versao == null) return false;
        Path d = dirMotores.resolve(versao);
        return Files.isRegularFile(d.resolve("api-regime-geral.jar"))
                && tamanho(d.resolve("calculadora/db/calculadora-pro.db")) > 0;
    }

    /** Baixa o código-fonte da versão, gera o banco e compila o JAR. */
    static void instalarVersao(String versao) throws Exception {
        if (!versao.matches("[A-Za-z0-9._-]+")) throw new IllegalArgumentException("versão inválida: " + versao);
        Path log = dirLogs.resolve("instalacao-" + versao + ".log");
        ultimoLog.set(log);
        Files.writeString(log, "Instalação da versão " + versao + " em " + agora() + "\n");

        boolean primeira = versaoInstalada == null;
        String sufixo = primeira ? " (a primeira instalação pode levar de 5 a 15 minutos)" : " (o motor atual continua funcionando enquanto isso)";

        // 1. Download
        definirSe(primeira, "baixando", "Baixando a versão " + versao + " da calculadora oficial" + sufixo);
        Path zip = dirFontes.resolve(versao + ".zip");
        String url = repo + "/archive/refs/tags/" + versao + ".zip";
        baixar(url, zip);
        Path destino = dirFontes.resolve(versao);
        apagar(destino);
        Path raiz = extrairZip(zip, destino);
        Files.deleteIfExists(zip);

        // 2. Banco de dados (passo 3 do README oficial)
        definirSe(primeira, "compilando", "Gerando o banco de dados da versão " + versao + sufixo);
        Files.createDirectories(raiz.resolve("calculadora/db"));
        Path mvnw = raiz.resolve(windows() ? "mvnw.cmd" : "mvnw");
        if (!Files.exists(mvnw)) throw new IOException("o pacote baixado não contém o Maven Wrapper (" + mvnw.getFileName() + ")");
        mvnw.toFile().setExecutable(true);
        // O repositório oficial guarda o mvnw.cmd com quebras de linha LF. Quem clona com o Git para Windows
        // recebe CRLF, mas o ZIP do GitHub vem com LF, e o cmd.exe se perde nos "goto" e nas linhas com "^".
        if (windows()) converterParaCrlf(raiz);
        garantirWrapperJar(raiz, log);
        executar(raiz, log, List.of("flyway:migrate", "-Dflyway.configFiles=./flyway/flyway-pro.conf", "--batch-mode", "--errors"));
        Path db = raiz.resolve("calculadora/db/calculadora-pro.db");
        if (tamanho(db) <= 0) throw new IOException("o banco de dados não foi gerado (veja " + log + ")");

        // 3. Compilação (passo 6 do README oficial, sem testes para ser rápido)
        definirSe(primeira, "compilando", "Compilando o motor de cálculo " + versao + sufixo);
        executar(raiz, log, List.of("clean", "package", "-DskipTests", "--batch-mode", "--errors"));
        Path jar;
        try (Stream<Path> s = Files.list(raiz.resolve("target"))) {
            jar = s.filter(p -> p.getFileName().toString().matches("api-regime-geral.*\\.jar"))
                    .filter(p -> !p.getFileName().toString().endsWith("-plain.jar"))
                    .findFirst().orElseThrow(() -> new IOException("o JAR não foi gerado (veja " + log + ")"));
        }

        // 4. Publica a versão na pasta de motores (de forma atômica)
        Path tmp = dirMotores.resolve(versao + ".tmp");
        apagar(tmp);
        Files.createDirectories(tmp.resolve("calculadora/db"));
        Files.copy(jar, tmp.resolve("api-regime-geral.jar"));
        Files.copy(db, tmp.resolve("calculadora/db/calculadora-pro.db"));
        Path final_ = dirMotores.resolve(versao);
        apagar(final_);
        Files.move(tmp, final_, StandardCopyOption.ATOMIC_MOVE);
        apagar(destino); // o código-fonte não é mais necessário
        log("Versão " + versao + " instalada com sucesso.");
    }

    /** Sobe o motor da versão indicada; quando estiver respondendo, desliga o anterior. */
    static void trocarMotor(String versao) throws Exception {
        boolean primeira = motor == null;
        definirSe(primeira, "subindo", "Iniciando o motor de cálculo " + versao + "...");
        Path dir = dirMotores.resolve(versao);
        if (!Files.exists(dir.resolve(ARQ_RELACAO))) gerarRelacaoNcm(dir);
        int porta = portaLivre();
        Path log = dirLogs.resolve("motor.log");
        ultimoLog.set(log);
        // -XX:-UseBASE64Intrinsics: mitigação da falha Java4Shell (CVE-2026-114938, 17/11/2026) no decodificador
        // Base64 acelerado do HotSpot, a mesma que a Receita adotou na versão oficial 1.7.1. Desliga só a versão
        // otimizada do Base64 (o resultado é idêntico) e vale mesmo que o Java portátil ainda não tenha a correção.
        List<String> cmd = List.of(javaExe(), "-XX:-UseBASE64Intrinsics", "-Xms128m", "-Dspring.profiles.active=offline",
                "-Dserver.address=127.0.0.1", "-Dserver.port=" + porta, "-jar", "api-regime-geral.jar");
        Process novo = new ProcessBuilder(cmd).directory(dir.toFile()).redirectErrorStream(true)
                .redirectOutput(ProcessBuilder.Redirect.to(log.toFile())).start();
        log("Motor " + versao + " iniciando na porta interna " + porta + " (log: " + log + ")");

        long limite = System.currentTimeMillis() + 240_000;
        while (true) {
            if (!novo.isAlive()) throw new IOException("o motor " + versao + " encerrou ao iniciar (veja " + log + ")");
            if (respondendo(porta)) break;
            if (System.currentTimeMillis() > limite) {
                novo.destroyForcibly();
                throw new IOException("o motor " + versao + " não respondeu em 4 minutos (veja " + log + ")");
            }
            Thread.sleep(1000);
        }
        Process antigo = motor;
        motor = novo;
        portaMotor = porta;
        versaoInstalada = versao;
        Files.writeString(dirMotores.resolve("atual"), versao);
        pararMotor(antigo);
        limparVersoesAntigas(versao);
        definir("pronto", "Motor de cálculo " + versao + " pronto.");
        log("Pronto! Motor " + versao + " em uso.");
    }

    /** Faz um cálculo simples (arroz da cesta básica) no motor; devolve null se deu certo ou a falha.
     *  De 2027 em diante a API exige as alíquotas: qualquer valor válido serve; usamos os de 2027 (CBS 10,4%). */
    static String calculoDeTeste() {
        LocalDate hoje = LocalDate.now();
        String aliquotas = hoje.getYear() >= 2027
                ? ",\"aliquotasNominais\":{\"cbs\":10.4,\"ibsEstadual\":0.05,\"ibsMunicipal\":0.05}" : "";
        String corpo = "{\"id\":\"teste\",\"versao\":\"1.0.0\",\"dhFatoGerador\":\"" + hoje + "T12:00:00-03:00\","
                + "\"municipio\":3550308,\"uf\":\"SP\",\"itens\":[{\"numero\":1,\"ncm\":\"10063021\",\"cst\":\"200\","
                + "\"cClassTrib\":\"200003\",\"baseCalculo\":100.00,\"quantidade\":1,\"unidade\":\"KG\"" + aliquotas + "}]}";
        try {
            var r = httpLocal.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + portaMotor
                    + "/api/calculadora/observabilidade/regime-geral")).timeout(Duration.ofMinutes(1))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(corpo)).build(), HttpResponse.BodyHandlers.ofString());
            String b = r.body();
            if (r.statusCode() != 200 || !b.contains("\"objetos\"") || b.contains("\"erros\"")) {
                return "cálculo de teste falhou (HTTP " + r.statusCode() + "): " + b.substring(0, Math.min(500, b.length()));
            }
            log("Cálculo de teste OK: " + b.replaceAll("\\s+", " ").substring(0, Math.min(300, b.length())));
            return null;
        } catch (Exception e) {
            return "cálculo de teste falhou: " + descrever(e);
        }
    }

    // ================================================================== motor do Simples Nacional
    // A calculadora oficial do Simples Nacional (calculadora-rtc-simples-nacional) calcula a CBS e o IBS que uma ME
    // ou EPP do Simples destaca na nota quando recolhe esses tributos DENTRO do DAS (a partir de 2027). Ela não tem
    // banco próprio: lê o mesmo calculadora-pro.db da calculadora do regime regular. Por isso:
    //   - é instalada só compilando o JAR (sem o passo do Flyway);
    //   - sobe com a pasta de trabalho na pasta do motor do regime regular em uso (onde está calculadora/db/);
    //   - quando o motor do regime regular muda de versão, sobe de novo, para ler o banco novo.
    // Na tela, as chamadas a /api-simples/** são repassadas a ela como /api/**.

    static volatile Path bancoDoSimples = null; // pasta do motor do regime regular cujo banco o motor do Simples está lendo
    static final Object travaSimples = new Object(); // uma preparação do motor do Simples por vez

    /** Instala (se preciso) a versão mais recente do motor do Simples e o sobe. Falhas não param a calculadora. */
    static void prepararSimples() {
        if (apiExterna != null) return;
        synchronized (travaSimples) {
            prepararSimplesAgora();
        }
    }

    static void prepararSimplesAgora() {
        try {
            if (motor == null || versaoInstalada == null) return; // depende do banco do motor do regime regular
            String atual = lerTexto(dirMotoresSimples.resolve("atual"));
            String alvo;
            if ((semAtualizacao || versaoFixa != null) && motorSimplesValido(atual)) {
                alvo = atual; // atualização desligada: fica na instalada
            } else {
                try {
                    alvo = descobrirUltimaVersao(repoSimples);
                    versaoSimplesDisponivel = alvo;
                } catch (IOException e) {
                    if (!motorSimplesValido(atual)) throw e;
                    alvo = atual; // sem internet: usa a já instalada
                    log("Simples Nacional: não foi possível procurar versão nova (" + descrever(e) + "); usando a " + atual + ".");
                }
            }
            Path banco = dirMotores.resolve(versaoInstalada);
            boolean emUso = alvo.equals(versaoSimples) && motorSimples != null && motorSimples.isAlive() && banco.equals(bancoDoSimples);
            if (emUso) return;
            if (!motorSimplesValido(alvo)) instalarSimples(alvo);
            subirSimples(alvo, banco);
        } catch (Exception e) {
            estadoSimples = motorSimples != null && motorSimples.isAlive() ? "pronto" : "erro";
            mensagemSimples = "Motor do Simples Nacional indisponível: " + descrever(e)
                    + ". A tela calcula o Simples pelas tabelas da lei, como estimativa.";
            log(mensagemSimples);
        }
    }

    static boolean motorSimplesValido(String versao) {
        return versao != null && Files.isRegularFile(dirMotoresSimples.resolve(versao).resolve("api-simples-nacional.jar"));
    }

    /** Baixa o código-fonte da versão do motor do Simples e compila o JAR (o banco é o do regime regular). */
    static void instalarSimples(String versao) throws Exception {
        if (!versao.matches("[A-Za-z0-9._-]+")) throw new IllegalArgumentException("versão inválida: " + versao);
        Path log = dirLogs.resolve("instalacao-simples-" + versao + ".log");
        ultimoLog.set(log);
        Files.writeString(log, "Instalação do motor do Simples Nacional " + versao + " em " + agora() + "\n");
        estadoSimples = "baixando";
        mensagemSimples = "Baixando a calculadora oficial do Simples Nacional " + versao + "...";
        log(mensagemSimples);
        Path zip = dirFontes.resolve("simples-" + versao + ".zip");
        baixar(repoSimples + "/archive/refs/tags/" + versao + ".zip", zip);
        Path destino = dirFontes.resolve("simples-" + versao);
        apagar(destino);
        Path raiz = extrairZip(zip, destino);
        Files.deleteIfExists(zip);

        estadoSimples = "compilando";
        mensagemSimples = "Compilando a calculadora oficial do Simples Nacional " + versao + " (alguns minutos)...";
        log(mensagemSimples);
        Path mvnw = raiz.resolve(windows() ? "mvnw.cmd" : "mvnw");
        if (!Files.exists(mvnw)) throw new IOException("o pacote baixado não contém o Maven Wrapper (" + mvnw.getFileName() + ")");
        mvnw.toFile().setExecutable(true);
        if (windows()) converterParaCrlf(raiz);
        garantirWrapperJar(raiz, log);
        executar(raiz, log, List.of("clean", "package", "-DskipTests", "--batch-mode", "--errors"));
        Path jar;
        try (Stream<Path> s = Files.list(raiz.resolve("target"))) {
            jar = s.filter(p -> p.getFileName().toString().endsWith(".jar"))
                    .filter(p -> !p.getFileName().toString().endsWith("-plain.jar"))
                    .findFirst().orElseThrow(() -> new IOException("o JAR do Simples não foi gerado (veja " + log + ")"));
        }
        Path tmp = dirMotoresSimples.resolve(versao + ".tmp");
        apagar(tmp);
        Files.createDirectories(tmp);
        Files.copy(jar, tmp.resolve("api-simples-nacional.jar"));
        Path final_ = dirMotoresSimples.resolve(versao);
        apagar(final_);
        Files.move(tmp, final_, StandardCopyOption.ATOMIC_MOVE);
        apagar(destino);
        log("Motor do Simples Nacional " + versao + " instalado.");
    }

    /** Sobe o motor do Simples na pasta do motor do regime regular (para ler o banco dele) e desliga o anterior. */
    static void subirSimples(String versao, Path pastaBanco) throws Exception {
        estadoSimples = "subindo";
        mensagemSimples = "Iniciando o motor do Simples Nacional " + versao + "...";
        int porta = portaLivre();
        Path log = dirLogs.resolve("motor-simples.log");
        Path jar = dirMotoresSimples.resolve(versao).resolve("api-simples-nacional.jar").toAbsolutePath();
        // management.server.port=-1: desliga a porta de métricas (9103 fixa no projeto oficial), que não é usada aqui
        List<String> cmd = List.of(javaExe(), "-XX:-UseBASE64Intrinsics", "-Xms64m", "-Dspring.profiles.active=offline",
                "-Dserver.address=127.0.0.1", "-Dserver.port=" + porta, "-Dmanagement.server.port=-1", "-jar", jar.toString());
        Process novo = new ProcessBuilder(cmd).directory(pastaBanco.toFile()).redirectErrorStream(true)
                .redirectOutput(ProcessBuilder.Redirect.to(log.toFile())).start();
        long limite = System.currentTimeMillis() + 240_000;
        while (true) {
            if (!novo.isAlive()) throw new IOException("o motor do Simples " + versao + " encerrou ao iniciar (veja " + log + ")");
            if (respondendo(porta, "/api/versao")) break;
            if (System.currentTimeMillis() > limite) {
                novo.destroyForcibly();
                throw new IOException("o motor do Simples " + versao + " não respondeu em 4 minutos (veja " + log + ")");
            }
            Thread.sleep(1000);
        }
        Process antigo = motorSimples;
        motorSimples = novo;
        portaMotorSimples = porta;
        versaoSimples = versao;
        bancoDoSimples = pastaBanco;
        Files.writeString(dirMotoresSimples.resolve("atual"), versao);
        pararMotor(antigo);
        limparVersoesAntigas(dirMotoresSimples, versao);
        estadoSimples = "pronto";
        mensagemSimples = "Motor do Simples Nacional " + versao + " pronto.";
        log(mensagemSimples);
    }

    /** Calcula, no motor do Simples, uma NFS-e de serviço de informática de 2027 (Anexo III, 1ª faixa, dentro do DAS).
     *  Devolve null se deu certo ou a falha. */
    static String calculoDeTesteSimples() {
        String corpo = """
                {"id":"teste-simples","versao":"3.0.0","data":"2027-03-01","tpDoc":"91","opSimpNac":"3","regApIBSCBSSN":"1",
                 "regApTribSN":"1","aliquotasEfetivas":{"fatorR":false,"impedimentoSublimite":false,
                 "anexoIII":{"pCBSSN":"0.9258","pIBSSN":"0.0102"}},
                 "itens":[{"numero":1,"cAtivSN":"07","cClassTrib":"000001","nbs":"115013000","baseCalculo":"10027.50",
                 "tribISSQN":"1","tpRetISSQN":"1"}]}""";
        try {
            var r = httpLocal.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + portaMotorSimples
                    + "/api/calculadora/observabilidade/simples-nacional/nao-assistido")).timeout(Duration.ofMinutes(1))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(corpo)).build(), HttpResponse.BodyHandlers.ofString());
            String b = r.body();
            // 10.027,50 × 0,93% (na NFS-e a alíquota é arredondada a 2 casas) = 93,25575 → 93,26 (meio para o par)
            if (r.statusCode() != 200 || !b.contains("\"CALCULADO\"") || !b.contains("93.26")) {
                return "cálculo de teste do Simples falhou (HTTP " + r.statusCode() + "): " + b.substring(0, Math.min(800, b.length()));
            }
            log("Cálculo de teste do Simples OK: " + b.replaceAll("\\s+", " ").substring(0, Math.min(400, b.length())));
            return null;
        } catch (Exception e) {
            return "cálculo de teste do Simples falhou: " + descrever(e);
        }
    }

    // ================================================================== relação NCM × classificação
    static final String ARQ_RELACAO = "ncm-classificacoes.json";

    /**
     * Lê do banco oficial a relação "quais NCMs estão vinculados a cada classificação tributária"
     * (tabela NCM_APLICAVEL, com o texto do anexo da LC 214) e grava em JSON para o front sugerir
     * a classificação de cada item. Usa o driver SQLite que já vem dentro do JAR oficial, então
     * a relação acompanha cada versão instalada. Se falhar, a calculadora funciona sem as sugestões.
     */
    static void gerarRelacaoNcm(Path dirMotor) {
        Path jar = dirMotor.resolve("api-regime-geral.jar");
        Path db = dirMotor.resolve("calculadora/db/calculadora-pro.db");
        Path dirDriver = dirMotor.resolve("driver-sqlite");
        try {
            // O driver SQLite e a biblioteca de log que ele usa (slf4j-api) vêm dentro do JAR oficial
            List<URL> urls = new ArrayList<>();
            Files.createDirectories(dirDriver);
            try (ZipFile z = new ZipFile(jar.toFile())) {
                for (ZipEntry e : Collections.list(z.entries())) {
                    String n = e.getName();
                    if (!n.matches("BOOT-INF/lib/(sqlite-jdbc|slf4j-api)-[A-Za-z0-9._-]*\\.jar")) continue;
                    // só nomes simples, sem barras nem "..": o arquivo extraído fica obrigatoriamente dentro de driver-sqlite
                    String nome = n.substring(n.lastIndexOf('/') + 1);
                    Path dirDriverNorm = dirDriver.toAbsolutePath().normalize();
                    Path destino = dirDriverNorm.resolve(nome).normalize();
                    if (nome.contains("..") || !destino.startsWith(dirDriverNorm) || destino.equals(dirDriverNorm))
                        throw new IOException("nome inválido no JAR oficial: " + n);
                    try (InputStream in = z.getInputStream(e)) {
                        Files.copy(in, destino, StandardCopyOption.REPLACE_EXISTING);
                    }
                    urls.add(destino.toUri().toURL());
                }
            }
            if (urls.stream().noneMatch(u -> u.getPath().contains("sqlite-jdbc"))) {
                throw new IOException("driver SQLite não encontrado no JAR oficial");
            }
            String json;
            PrintStream errOriginal = System.err; // o driver e o slf4j escrevem avisos sem importância no terminal
            System.setErr(new PrintStream(OutputStream.nullOutputStream()));
            try (URLClassLoader cl = new URLClassLoader(urls.toArray(URL[]::new), CalculadoraRTC.class.getClassLoader())) {
                java.sql.Driver driver = (java.sql.Driver) Class.forName("org.sqlite.JDBC", true, cl).getDeclaredConstructor().newInstance();
                Properties props = new Properties();
                props.setProperty("open_mode", "1"); // somente leitura
                try (java.sql.Connection c = driver.connect("jdbc:sqlite:" + db.toAbsolutePath(), props)) {
                    json = montarRelacaoJson(c);
                }
            } finally {
                System.setErr(errOriginal);
            }
            Files.writeString(dirMotor.resolve(ARQ_RELACAO), json, StandardCharsets.UTF_8);
            log("Relação NCM × classificação tributária gerada para as sugestões da tela.");
        } catch (Throwable t) {
            log("Aviso: não foi possível gerar as sugestões de classificação (" + descrever(t) + "). A calculadora funciona normalmente sem elas.");
        }
    }

    /** Consulta as tabelas NCM_APLICAVEL, EXCECAO_NCM_APLICAVEL e ANEXO e monta o JSON compacto lido pela tela
     *  (formato descrito em web/app.js, antes de carregarRelacao). */
    static String montarRelacaoJson(java.sql.Connection c) throws java.sql.SQLException {
        StringBuilder sb = new StringBuilder("{\"regras\":[");
        // Só classificações de CBS/IBS (o Imposto Seletivo tem classificações próprias com os mesmos códigos)
        String sqlRegras = """
                select a.NCMA_ID, a.NCMA_NCM_CD, c.CLTR_CD, a.NCMA_INICIO_VIGENCIA, a.NCMA_FIM_VIGENCIA, a.NCMA_ANXO_ID
                from NCM_APLICAVEL a join CLASSIFICACAO_TRIBUTARIA c on c.CLTR_ID = a.NCMA_CLTR_ID
                where exists (select 1 from TRIBUTO_SITUACAO_TRIBUTARIA t
                              where t.TRST_SITR_ID = c.CLTR_SITR_ID and t.TRST_TBTO_ID = 2)
                order by a.NCMA_NCM_CD""";
        Set<Long> anexosUsados = new TreeSet<>();
        try (var st = c.createStatement(); var rs = st.executeQuery(sqlRegras)) {
            boolean primeiro = true;
            while (rs.next()) {
                long anexo = rs.getLong(6);
                boolean temAnexo = !rs.wasNull();
                if (temAnexo) anexosUsados.add(anexo);
                sb.append(primeiro ? "" : ",").append('[').append(rs.getLong(1)).append(',').append(q(rs.getString(2)))
                        .append(',').append(q(rs.getString(3))).append(',').append(q(dataCurta(rs.getString(4))))
                        .append(',').append(q(dataCurta(rs.getString(5)))).append(',').append(temAnexo ? anexo : "null").append(']');
                primeiro = false;
            }
        }
        sb.append("],\"excecoes\":[");
        try (var st = c.createStatement(); var rs = st.executeQuery(
                "select ENCM_NCMA_ID, ENCM_NCM_CD, ENCM_INICIO_VIGENCIA, ENCM_FIM_VIGENCIA from EXCECAO_NCM_APLICAVEL")) {
            boolean primeiro = true;
            while (rs.next()) {
                sb.append(primeiro ? "" : ",").append('[').append(rs.getLong(1)).append(',').append(q(rs.getString(2)))
                        .append(',').append(q(dataCurta(rs.getString(3)))).append(',').append(q(dataCurta(rs.getString(4)))).append(']');
                primeiro = false;
            }
        }
        sb.append("],\"anexos\":{");
        try (var st = c.createStatement(); var rs = st.executeQuery(
                "select ANXO_ID, ANXO_NUMERO, ANXO_NUMERO_ITEM, ANXO_TEXTO_ITEM from ANEXO")) {
            boolean primeiro = true;
            while (rs.next()) {
                if (!anexosUsados.contains(rs.getLong(1))) continue;
                sb.append(primeiro ? "" : ",").append(q(String.valueOf(rs.getLong(1)))).append(":[")
                        .append(q(rs.getString(2))).append(',').append(q(rs.getString(3))).append(',').append(q(rs.getString(4))).append(']');
                primeiro = false;
            }
        }
        // Descrições das posições e subposições (4 a 7 dígitos): a lista de NCM vigentes do motor só traz os códigos de
        // 8 dígitos, cuja descrição sozinha muitas vezes não diz o produto ("-- Não descafeinado"). A Ponte usa estas
        // descrições para achar o NCM pelo nome ("café torrado").
        sb.append("},\"grupos\":{");
        Map<String, String> grupos = new LinkedHashMap<>();
        try (var st = c.createStatement(); var rs = st.executeQuery(
                "select NCM_CD, NCM_DESCRICAO from NCM where length(NCM_CD) between 4 and 7 order by NCM_CD, NCM_INICIO_VIGENCIA")) {
            while (rs.next()) grupos.put(rs.getString(1), rs.getString(2)); // a vigência mais recente fica por último
        } catch (java.sql.SQLException e) {
            log("Aviso: descrições das posições do NCM indisponíveis (" + e.getMessage() + ").");
        }
        boolean primeiroGrupo = true;
        for (var g : grupos.entrySet()) {
            sb.append(primeiroGrupo ? "" : ",").append(q(g.getKey())).append(':').append(q(g.getValue()));
            primeiroGrupo = false;
        }
        return sb.append("}}").toString();
    }

    /** "2026-01-01 00:00:00" → "2026-01-01". */
    static String dataCurta(String s) {
        return s == null ? null : s.length() >= 10 ? s.substring(0, 10) : s;
    }

    /** Arquivo da relação NCM × classificação da versão em uso (ou o indicado em CALC_RTC_RELACAO, no desenvolvimento). */
    static Path arquivoRelacao() {
        String dev = env("CALC_RTC_RELACAO", null); // desenvolvimento com motor externo/simulado
        if (dev != null) return Paths.get(dev);
        return versaoInstalada == null ? null : dirMotores.resolve(versaoInstalada).resolve(ARQ_RELACAO);
    }

    /** O motor na porta indicada já responde? Usa uma rota leve dos dados abertos. */
    static boolean respondendo(int porta) {
        return respondendo(porta, "/api/calculadora/dados-abertos/versao");
    }

    /** O serviço na porta já responde 200 no caminho indicado? */
    static boolean respondendo(int porta, String caminho) {
        try {
            var r = httpLocal.send(HttpRequest.newBuilder(URI.create(
                    "http://127.0.0.1:" + porta + caminho))
                    .timeout(Duration.ofSeconds(5)).build(), HttpResponse.BodyHandlers.discarding());
            return r.statusCode() == 200;
        } catch (Exception e) {
            return false;
        }
    }

    /** Encerra um motor: pede com educação e, se não sair em 15 s, força. */
    static void pararMotor(Process p) {
        if (p == null || !p.isAlive()) return;
        p.destroy();
        try {
            if (!p.waitFor(15, TimeUnit.SECONDS)) p.destroyForcibly();
        } catch (InterruptedException ignored) {
            p.destroyForcibly();
        }
    }

    /** Mantém a versão em uso e a anterior (para voltar atrás manualmente se precisar). */
    static void limparVersoesAntigas(String atual) {
        limparVersoesAntigas(dirMotores, atual);
    }

    /** Idem, numa pasta de motores qualquer (o do regime regular ou o do Simples). */
    static void limparVersoesAntigas(Path dirMotores, String atual) {
        try (Stream<Path> s = Files.list(dirMotores)) {
            List<String> versoes = s.filter(Files::isDirectory).map(p -> p.getFileName().toString())
                    .filter(v -> !v.endsWith(".tmp")).sorted(CalculadoraRTC::compararVersoes).toList();
            for (String v : versoes) {
                if (compararVersoes(v, atual) < 0 && versoes.indexOf(v) < versoes.indexOf(atual) - 1) {
                    apagar(dirMotores.resolve(v));
                    log("Versão antiga removida: " + v);
                }
            }
        } catch (IOException ignored) {
        }
    }

    // ================================================================== Maven / arquivos
    /** O repositório central do Maven e um espelho dele (o do Google Cloud Storage, cópia fiel do central).
     *  O central às vezes recusa por excesso de pedidos (HTTP 429), sobretudo em máquinas compartilhadas
     *  (GitHub Actions, redes de empresa que saem por um IP só). Aí os downloads passam para o espelho.
     *  CALC_RTC_ESPELHO_MAVEN troca o espelho; vazio ("-") desliga. */
    static final String CENTRAL_MAVEN = env("CALC_RTC_CENTRAL_MAVEN", "https://repo.maven.apache.org/maven2/");  // trocar só em testes
    static final String ESPELHO_MAVEN = env("CALC_RTC_ESPELHO_MAVEN",
            "https://maven-central.storage-download.googleapis.com/maven2/").replaceAll("/+$", "") + "/";
    /** Passa a true quando o central recusou: as próximas execuções do Maven já usam o espelho. */
    static volatile boolean usarEspelhoMaven = false;

    static boolean temEspelho() { return !ESPELHO_MAVEN.equals("-/") && !ESPELHO_MAVEN.equals("/"); }

    /** Roda o Maven Wrapper; se falhar (em geral, download interrompido), tenta de novo até 2 vezes.
     *  Se o log mostrar que o repositório recusou por excesso de pedidos (HTTP 429), espera mais. */
    static void executar(Path dir, Path log, List<String> argsMaven) throws Exception {
        for (int tentativa = 1; ; tentativa++) {
            try {
                executarUmaVez(dir, log, argsMaven);
                return;
            } catch (IOException falha) {
                if (tentativa >= 3 || (falha.getMessage() != null && falha.getMessage().contains("demorou demais"))) throw falha;
                String fim = ultimasLinhas(log, 60);
                boolean excesso = fim.contains("429") || fim.contains("Too Many Requests");
                long espera = excesso ? 60_000L * tentativa : 10_000L;
                if (excesso && temEspelho() && !usarEspelhoMaven) {
                    // Em vez de só esperar o central liberar, a próxima tentativa já baixa do espelho.
                    usarEspelhoMaven = true;
                    espera = 5_000L;
                    log("O repositório central do Maven recusou por excesso de pedidos; a próxima tentativa usa o espelho "
                            + ESPELHO_MAVEN);
                }
                log("O Maven falhou" + (excesso ? " (o repositório recusou por excesso de pedidos)" : "")
                        + "; tentando de novo em " + espera / 1000 + " segundos...");
                Files.writeString(log, "\n--- nova tentativa ---\n", StandardOpenOption.APPEND);
                Thread.sleep(espera);
                garantirWrapperJar(dir, log);
            }
        }
    }

    /**
     * O mvnw baixa o .mvn/wrapper/maven-wrapper.jar na primeira execução. Se esse download falha,
     * o script apaga o arquivo e o erro só aparece depois ("MavenWrapperMain" não encontrado).
     * Aqui o arquivo é baixado antes, pelo Java, com até 5 tentativas (e sem depender do PowerShell no Windows).
     * Se o central falhar, cada tentativa também tenta o espelho (ESPELHO_MAVEN) antes de esperar.
     */
    static void garantirWrapperJar(Path raiz, Path log) throws Exception {
        Path jar = raiz.resolve(".mvn/wrapper/maven-wrapper.jar");
        if (tamanho(jar) > 0) return;
        String url = "https://repo.maven.apache.org/maven2/org/apache/maven/wrapper/maven-wrapper/3.2.0/maven-wrapper-3.2.0.jar";
        Path props = raiz.resolve(".mvn/wrapper/maven-wrapper.properties");
        if (Files.exists(props)) {
            for (String linha : Files.readAllLines(props)) {
                if (linha.startsWith("wrapperUrl=")) url = linha.substring("wrapperUrl=".length()).trim();
            }
        }
        Files.createDirectories(jar.getParent());
        // O mesmo arquivo no repositório local do Maven (~/.m2/repository), quando já foi baixado antes: evita
        // o download, que o repositório central às vezes recusa por excesso de pedidos (HTTP 429), sobretudo
        // nas máquinas compartilhadas do GitHub. Depois de baixar, a cópia fica lá para a próxima vez.
        Path local = null;
        int i = url.indexOf("/maven2/");
        if (i >= 0) {
            local = Paths.get(System.getProperty("user.home"), ".m2", "repository").resolve(url.substring(i + "/maven2/".length())).normalize();
            if (!local.startsWith(Paths.get(System.getProperty("user.home"), ".m2", "repository"))) local = null;
        }
        if (local != null && tamanho(local) > 0) {
            Files.copy(local, jar, StandardCopyOption.REPLACE_EXISTING);
            Files.writeString(log, "maven-wrapper.jar copiado de " + local + "\n", StandardOpenOption.APPEND);
            return;
        }
        IOException ultimo = null;
        final int tentativas = 5;
        String espelho = url.startsWith(CENTRAL_MAVEN) && temEspelho()
                ? ESPELHO_MAVEN + url.substring(CENTRAL_MAVEN.length()) : null;
        for (int tentativa = 1; tentativa <= tentativas; tentativa++) {
            try {
                String origem = url;
                try {
                    baixar(url, jar);
                } catch (IOException doCentral) {
                    // Recusa ou falha no central: tenta na hora o espelho, antes de esperar.
                    if (espelho == null) throw doCentral;
                    Files.deleteIfExists(jar);
                    log("Download do Maven Wrapper falhou no central (" + descrever(doCentral) + "); tentando o espelho.");
                    origem = espelho;
                    try {
                        baixar(espelho, jar);
                    } catch (IOException doEspelho) {
                        throw doCentral;   // a espera segue o que o central pediu
                    }
                    usarEspelhoMaven = true;   // o resto do Maven também vem do espelho
                }
                if (tamanho(jar) > 0) {
                    Files.writeString(log, "maven-wrapper.jar baixado de " + origem + "\n", StandardOpenOption.APPEND);
                    if (local != null) {
                        try {
                            Files.createDirectories(local.getParent());
                            Files.copy(jar, local, StandardCopyOption.REPLACE_EXISTING);
                        } catch (IOException e) {
                            // só uma cópia para a próxima vez: sem ela, baixa de novo
                        }
                    }
                    return;
                }
            } catch (IOException e) {
                ultimo = e;
                Files.deleteIfExists(jar);
                if (tentativa == tentativas) break;
                long espera = esperaAntesDe(tentativa, e);
                log("Download do Maven Wrapper falhou (tentativa " + tentativa + " de " + tentativas + "): " + descrever(e)
                        + ". Nova tentativa em " + espera / 1000 + " s.");
                Thread.sleep(espera);
            }
        }
        throw new IOException("não foi possível baixar o Maven Wrapper de " + url + ": " + (ultimo != null ? descrever(ultimo) : "arquivo vazio"));
    }

    /** Roda o mvnw com o Java desta instalação (JAVA_HOME e PATH ajustados) e grava a saída no log. */
    static void executarUmaVez(Path dir, Path log, List<String> argsMaven) throws Exception {
        List<String> cmd = new ArrayList<>();
        if (windows()) {
            cmd.addAll(List.of("cmd.exe", "/c", "mvnw.cmd"));
        } else {
            cmd.add("./mvnw");
        }
        if (usarEspelhoMaven && temEspelho()) {
            // Configuração global do Maven só com o espelho do central (a do usuário, com proxy etc., continua valendo).
            Path config = dir.resolve(".mvn").resolve("espelho-central.xml");
            Files.createDirectories(config.getParent());
            Files.writeString(config, """
                    <settings>
                      <mirrors>
                        <mirror>
                          <id>espelho-central</id>
                          <name>Espelho do Maven Central (Calculadora RTC Fácil)</name>
                          <url>%s</url>
                          <mirrorOf>central</mirrorOf>
                        </mirror>
                      </mirrors>
                    </settings>
                    """.formatted(ESPELHO_MAVEN));
            cmd.addAll(List.of("-gs", config.toString()));
        }
        cmd.addAll(argsMaven);
        ProcessBuilder pb = new ProcessBuilder(cmd).directory(dir.toFile()).redirectErrorStream(true)
                .redirectOutput(ProcessBuilder.Redirect.appendTo(log.toFile()));
        String javaHome = System.getProperty("java.home");
        Map<String, String> ambiente = pb.environment();
        ambiente.put("JAVA_HOME", javaHome);
        // O mvnw baixa o próprio Maven do central; MVNW_REPOURL troca a origem pelo espelho.
        if (usarEspelhoMaven && temEspelho()) ambiente.put("MVNW_REPOURL", ESPELHO_MAVEN.replaceAll("/$", ""));
        // No Windows a variável se chama "Path" (no Linux, "PATH"); o mapa do Java diferencia maiúsculas.
        // Procura sem diferenciar, para acrescentar o Java sem perder o resto do caminho (onde está o PowerShell).
        String chavePath = ambiente.keySet().stream().filter(k -> k.equalsIgnoreCase("PATH")).findFirst().orElse("PATH");
        String caminhoAtual = ambiente.getOrDefault(chavePath, "");
        ambiente.keySet().removeIf(k -> k.equalsIgnoreCase("PATH"));
        ambiente.put(chavePath, Paths.get(javaHome, "bin") + (caminhoAtual.isEmpty() ? "" : File.pathSeparator + caminhoAtual));
        Files.writeString(log, "\n$ " + String.join(" ", cmd) + "\n", StandardOpenOption.APPEND);
        Process p = pb.start();
        if (!p.waitFor(60, TimeUnit.MINUTES)) {
            p.destroyForcibly();
            throw new IOException("o Maven demorou demais (veja " + log + ")");
        }
        if (p.exitValue() != 0) {
            log("Últimas linhas de " + log.getFileName() + ":\n" + ultimasLinhas(log, 25));
            throw new IOException("falha ao executar 'mvnw " + String.join(" ", argsMaven.subList(0, 1))
                    + "' (código " + p.exitValue() + "). Detalhes em " + log);
        }
    }

    /** Converte as quebras de linha de todos os .cmd e .bat da pasta para CRLF (exigência do cmd.exe). */
    static void converterParaCrlf(Path raiz) throws IOException {
        List<Path> scripts;
        try (Stream<Path> s = Files.walk(raiz)) {
            scripts = s.filter(Files::isRegularFile).filter(p -> {
                String n = p.getFileName().toString().toLowerCase(Locale.ROOT);
                return n.endsWith(".cmd") || n.endsWith(".bat");
            }).toList();
        }
        for (Path p : scripts) {
            String texto = Files.readString(p, StandardCharsets.ISO_8859_1); // preserva os bytes como estão
            String crlf = texto.replace("\r\n", "\n").replace("\n", "\r\n");
            if (!crlf.equals(texto)) Files.writeString(p, crlf, StandardCharsets.ISO_8859_1);
        }
    }

    /** Baixa um arquivo para o disco; qualquer resposta diferente de 200 é erro. */
    static void baixar(String url, Path destino) throws IOException, InterruptedException {
        log("Baixando " + url);
        HttpResponse<Path> r = http.send(HttpRequest.newBuilder(URI.create(url))
                .header("User-Agent", "calculadora-rtc-facil").timeout(Duration.ofMinutes(10)).build(),
                HttpResponse.BodyHandlers.ofFile(destino));
        if (r.statusCode() != 200) {
            Files.deleteIfExists(destino);
            long esperar = r.headers().firstValue("Retry-After").filter(v -> v.matches("\\d{1,6}")).map(Long::parseLong).orElse(0L);
            throw new FalhaDeDownload(r.statusCode(), esperar, url);
        }
    }

    /** Download recusado pelo servidor. 429 (Too Many Requests) e 503 são passageiros: o servidor pede para
     *  esperar, às vezes dizendo quanto no cabeçalho Retry-After. Acontece no Maven Central quando muitas máquinas
     *  saem pelo mesmo IP (servidores do GitHub Actions, redes de empresa). */
    static final class FalhaDeDownload extends IOException {
        private static final long serialVersionUID = 1L;
        final int status;
        final long retryAfterSegundos;

        FalhaDeDownload(int status, long retryAfterSegundos, String url) {
            super("download falhou (HTTP " + status + (status == 429 ? ", servidor com excesso de pedidos" : "") + "): " + url);
            this.status = status;
            this.retryAfterSegundos = retryAfterSegundos;
        }

        boolean passageira() { return status == 429 || status == 503 || status == 502 || status == 504; }
    }

    /** Quanto esperar antes da tentativa seguinte: o que o servidor pediu (até 5 min) ou 30 s, 60 s, 120 s...
     *  para recusas passageiras; 5 s, 10 s... para as demais falhas. */
    static long esperaAntesDe(int tentativa, IOException falha) {
        if (falha instanceof FalhaDeDownload f && f.passageira()) {
            if (f.retryAfterSegundos > 0) return Math.min(f.retryAfterSegundos, 300) * 1000;
            return Math.min(30_000L << (tentativa - 1), 240_000L);
        }
        return 5_000L * tentativa;
    }

    /** Extrai o zip e devolve a pasta raiz do projeto (o GitHub coloca tudo dentro de uma pasta). */
    static Path extrairZip(Path zip, Path destino) throws IOException {
        Files.createDirectories(destino);
        Path destinoNorm = destino.toAbsolutePath().normalize();
        try (ZipInputStream z = new ZipInputStream(new BufferedInputStream(Files.newInputStream(zip)))) {
            for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
                Path alvo = destinoNorm.resolve(e.getName()).normalize();
                if (!alvo.startsWith(destinoNorm)) throw new IOException("zip com caminho inválido: " + e.getName());
                if (e.isDirectory()) Files.createDirectories(alvo);
                else {
                    Files.createDirectories(alvo.getParent());
                    Files.copy(z, alvo, StandardCopyOption.REPLACE_EXISTING);
                }
            }
        }
        try (Stream<Path> s = Files.list(destino)) {
            List<Path> itens = s.toList();
            if (itens.size() == 1 && Files.isDirectory(itens.get(0))) return itens.get(0);
        }
        return destino;
    }

    /** Apaga uma pasta inteira (como rm -rf), tirando antes a proteção contra escrita (o Windows a usa no .git). */
    static void apagar(Path p) throws IOException {
        if (!Files.exists(p)) return;
        try (Stream<Path> s = Files.walk(p)) {
            for (Path x : s.sorted(Comparator.reverseOrder()).toList()) {
                x.toFile().setWritable(true);
                Files.deleteIfExists(x);
            }
        }
    }

    /** Tamanho do arquivo em bytes, ou -1 se não existir. */
    static long tamanho(Path p) {
        try {
            return Files.size(p);
        } catch (IOException e) {
            return -1;
        }
    }

    /** Conteúdo de um arquivo de texto curto (sem espaços nas pontas), ou null se não existir ou estiver vazio. */
    static String lerTexto(Path p) {
        try {
            String s = Files.readString(p).trim();
            return s.isEmpty() ? null : s;
        } catch (IOException e) {
            return null;
        }
    }

    /** Porta livre escolhida pelo sistema, só na interface local. */
    static int portaLivre() throws IOException {
        try (ServerSocket s = new ServerSocket(0, 0, InetAddress.getLoopbackAddress())) {
            return s.getLocalPort();
        }
    }

    /** Caminho do executável java desta mesma instalação, usado para subir o motor. */
    static String javaExe() {
        return Paths.get(System.getProperty("java.home"), "bin", windows() ? "java.exe" : "java").toString();
    }

    static boolean windows() {
        return System.getProperty("os.name").toLowerCase().contains("win");
    }

    // ================================================================== instância única e encerramento
    static final String ARQ_PORTA = "painel.porta"; // porta do painel em uso, gravada dentro da pasta de dados

    /** Porta de uma calculadora já aberta com a mesma pasta de dados (que responde em /painel/status), ou -1. */
    static int painelJaAberto() {
        String texto = lerTexto(dados.resolve(ARQ_PORTA));
        if (texto == null || !texto.matches("\\d{1,5}")) return -1;
        int porta = Integer.parseInt(texto);
        try {
            var r = httpLocal.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + porta + "/painel/status"))
                    .timeout(Duration.ofSeconds(3)).build(), HttpResponse.BodyHandlers.ofString());
            return r.statusCode() == 200 && r.body().contains("\"versaoPainel\"") ? porta : -1;
        } catch (Exception e) {
            return -1; // arquivo de uma execução que terminou sem apagá-lo (queda de energia, kill -9...)
        }
    }

    /** Apaga o arquivo da porta, se ainda for o desta execução. */
    static void apagarArquivoDaPorta() {
        Path p = dados.resolve(ARQ_PORTA);
        if (String.valueOf(portaPainel).equals(lerTexto(p))) {
            try { Files.deleteIfExists(p); } catch (IOException ignored) { }
        }
    }

    /** Modo atalho: a cada minuto, confere há quanto tempo a tela não fala com o painel. Sem nenhuma aba aberta
     *  por minutosSemUso minutos (e sem instalação em andamento), encerra o painel e o motor. */
    static void vigiarUso() {
        ScheduledExecutorService vigia = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "vigia-de-uso");
            t.setDaemon(true);
            return t;
        });
        vigia.scheduleWithFixedDelay(() -> {
            long parado = (System.currentTimeMillis() - ultimoAcesso.get()) / 60_000;
            boolean ocupado = atualizando || !"pronto".equals(estado) && !"erro".equals(estado);
            if (parado >= minutosSemUso && !ocupado) {
                log("Nenhuma aba da calculadora aberta há " + parado + (parado == 1 ? " minuto" : " minutos") + ": encerrando.");
                System.exit(0);
            }
        }, 1, 1, TimeUnit.MINUTES);
    }

    /** Encerra o painel e o motor logo depois de responder (botão "Encerrar a calculadora" da aba Ajuda). */
    static void encerrarEmSeguida() {
        Thread t = new Thread(() -> {
            try { Thread.sleep(500); } catch (InterruptedException ignored) { }
            log("Encerrada pela tela.");
            System.exit(0);
        }, "encerrar");
        t.setDaemon(false);
        t.start();
    }

    // ================================================================== acesso pela rede (--rede)
    /** Encerrar, atualizar e ler o log mudam ou expõem esta máquina: só valem para quem está nela,
     *  mesmo com --rede e com o código de acesso. Responde 403 e devolve false para os outros. */
    static boolean soDestaMaquina(HttpExchange ex) throws IOException {
        if (ex.getRemoteAddress().getAddress().isLoopbackAddress()) return true;
        responderJson(ex, 403, "{\"erro\":\"só pelo computador em que a calculadora está aberta\"}");
        return false;
    }

    /**
     * Porteiro do acesso pela rede. Sem --rede ele nem é instalado (o servidor só escuta 127.0.0.1).
     * Com --rede, quem chega de outro computador vê a página /acesso e digita o código de 6 dígitos que
     * aparece no terminal; acertando, recebe um cookie (HttpOnly, SameSite=Strict) com um segredo aleatório
     * de 256 bits, que vale até a calculadora fechar. Quem usa o próprio computador passa direto.
     * Contra tentativa e erro: 5 erros seguidos de um mesmo endereço bloqueiam esse endereço por 1 minuto,
     * dobrando a cada novo bloqueio (até 1 hora).
     */
    static final class AcessoRede extends Filter {
        static final java.security.SecureRandom ALEATORIO = new java.security.SecureRandom();
        static final String CODIGO = String.format("%06d", ALEATORIO.nextInt(1_000_000));
        static final String SEGREDO = HexFormat.of().formatHex(bytes(32));
        static final String COOKIE = "calcrtc_acesso";
        /** endereço → {erros seguidos, bloqueios até agora, bloqueado até (ms)} */
        static final Map<InetAddress, long[]> tentativas = new ConcurrentHashMap<>();

        static byte[] bytes(int n) { byte[] b = new byte[n]; ALEATORIO.nextBytes(b); return b; }
        static String codigoFormatado() { return CODIGO.substring(0, 3) + " " + CODIGO.substring(3); }

        @Override public String description() { return "código de acesso para quem vem de outro computador"; }

        @Override public void doFilter(HttpExchange ex, Chain chain) throws IOException {
            if (ex.getRemoteAddress().getAddress().isLoopbackAddress() || temCookie(ex)) { chain.doFilter(ex); return; }
            try (ex) {
                String caminho = ex.getRequestURI().getPath();
                if (caminho.equals("/acesso")) {
                    if ("POST".equals(ex.getRequestMethod())) conferir(ex); else pagina(ex, 200, null);
                } else if (caminho.startsWith("/painel/") || caminho.startsWith("/api")) {
                    responderJson(ex, 401, "{\"erro\":\"digite o código de acesso em /acesso\"}");
                } else {
                    ex.getResponseHeaders().set("Location", "/acesso");
                    ex.sendResponseHeaders(303, -1);
                }
            }
        }

        static boolean temCookie(HttpExchange ex) {
            byte[] esperado = (COOKIE + "=" + SEGREDO).getBytes(StandardCharsets.UTF_8);
            for (String linha : ex.getRequestHeaders().getOrDefault("Cookie", List.of()))
                for (String c : linha.split(";"))
                    if (java.security.MessageDigest.isEqual(c.trim().getBytes(StandardCharsets.UTF_8), esperado)) return true;
            return false;
        }

        static void conferir(HttpExchange ex) throws IOException {
            InetAddress quem = ex.getRemoteAddress().getAddress();
            long agora = System.currentTimeMillis();
            long[] t = tentativas.computeIfAbsent(quem, k -> new long[3]);
            synchronized (t) {
                if (t[2] > agora) {
                    pagina(ex, 429, "Muitas tentativas erradas. Espere " + ((t[2] - agora) / 1000 + 1) + " segundos e tente de novo.");
                    return;
                }
                byte[] corpo = ex.getRequestBody().readNBytes(1024);
                String digitado = URLDecoder.decode(new String(corpo, StandardCharsets.UTF_8), StandardCharsets.UTF_8)
                        .replaceFirst("^codigo=", "").replaceAll("\\D", "");
                if (java.security.MessageDigest.isEqual(digitado.getBytes(StandardCharsets.UTF_8), CODIGO.getBytes(StandardCharsets.UTF_8))) {
                    tentativas.remove(quem);
                    log("Acesso liberado para " + quem.getHostAddress() + ".");
                    ex.getResponseHeaders().add("Set-Cookie", COOKIE + "=" + SEGREDO + "; Path=/; HttpOnly; SameSite=Strict");
                    ex.getResponseHeaders().set("Location", "/");
                    ex.sendResponseHeaders(303, -1);
                    return;
                }
                if (++t[0] >= 5) {
                    t[0] = 0;
                    t[2] = agora + Math.min(60_000L << Math.min(t[1]++, 6), 3_600_000L);
                    log("Código de acesso errado 5 vezes seguidas por " + quem.getHostAddress() + ": endereço bloqueado por um tempo.");
                }
                pagina(ex, 403, "Código errado. Confira o código no terminal do computador em que a calculadora está aberta.");
            }
        }

        static void pagina(HttpExchange ex, int status, String aviso) throws IOException {
            String html = """
                    <!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
                    <meta name="viewport" content="width=device-width, initial-scale=1">
                    <title>Calculadora RTC Fácil — código de acesso</title>
                    <style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem;color:#1f2933}
                    input{font-size:1.5rem;letter-spacing:.3em;width:9em;padding:.3em}button{font-size:1.1rem;padding:.5em 1.2em;margin-left:.5em}
                    .aviso{color:#b42318}</style></head><body>
                    <h1>Código de acesso</h1>
                    <p>A calculadora está aberta noutro computador. Digite o código de 6 dígitos que aparece no terminal dele
                    (ele muda a cada vez que a calculadora abre).</p>
                    %s
                    <form method="post" action="/acesso"><input name="codigo" inputmode="numeric" autocomplete="off" autofocus
                    maxlength="7" aria-label="Código de acesso"><button type="submit">Entrar</button></form>
                    </body></html>""".formatted(aviso == null ? "" : "<p class=\"aviso\">" + aviso + "</p>");
            byte[] b = html.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type", "text/html; charset=utf-8");
            ex.getResponseHeaders().set("Cache-Control", "no-store");
            ex.sendResponseHeaders(status, b.length);
            ex.getResponseBody().write(b);
        }
    }

    // ================================================================== servidor web + proxy
    /** Sobe o servidor HTTP do painel (só localhost, a menos que --rede): /painel/ (estado), /api/ (proxy para o motor)
     *  e / (arquivos da pasta web/). Se a porta estiver ocupada, tenta as 19 seguintes. */
    static int iniciarServidorWeb() throws IOException {
        InetAddress endereco = rede ? InetAddress.getByName("0.0.0.0") : InetAddress.getLoopbackAddress();
        IOException ultimo = null;
        for (int p = portaWeb; p < portaWeb + 20; p++) {
            try {
                HttpServer s = HttpServer.create(new InetSocketAddress(endereco, p), 64);
                var contextos = List.of(
                        s.createContext("/painel/", CalculadoraRTC::tratarPainel),
                        s.createContext("/api/", CalculadoraRTC::tratarProxy),
                        s.createContext("/api-simples/", CalculadoraRTC::tratarProxySimples),
                        s.createContext("/", CalculadoraRTC::tratarEstatico));
                // Com --rede, quem vem de outro computador precisa do código de acesso (veja AcessoRede)
                if (rede) for (var c : contextos) c.getFilters().add(new AcessoRede());
                s.setExecutor(Executors.newFixedThreadPool(16));
                s.start();
                if (p != portaWeb) log("A porta " + portaWeb + " estava ocupada; usando " + p + ".");
                return p;
            } catch (BindException e) {
                ultimo = e;
            }
        }
        throw new IOException("nenhuma porta livre entre " + portaWeb + " e " + (portaWeb + 19), ultimo);
    }

    /** Rotas do próprio gerenciador: status, pedido de atualização, relação NCM × classificação e log. */
    static void tratarPainel(HttpExchange ex) throws IOException {
        try (ex) {
            ultimoAcesso.set(System.currentTimeMillis());
            String caminho = ex.getRequestURI().getPath();
            switch (caminho) {
                case "/painel/status" -> responderJson(ex, 200, statusJson());
                case "/painel/encerrar" -> {
                    if (!"POST".equals(ex.getRequestMethod())) { responderJson(ex, 405, "{\"erro\":\"use POST\"}"); return; }
                    if (!soDestaMaquina(ex)) return;
                    responderJson(ex, 202, "{\"encerrando\":true}");
                    encerrarEmSeguida();
                }
                case "/painel/atualizar" -> {
                    if (!"POST".equals(ex.getRequestMethod())) { responderJson(ex, 405, "{\"erro\":\"use POST\"}"); return; }
                    if (!soDestaMaquina(ex)) return;
                    if (apiExterna != null) { responderJson(ex, 409, "{\"erro\":\"modo motor externo\"}"); return; }
                    Process m = motor;
                    boolean parado = m == null || !m.isAlive();
                    if (!parado && (semAtualizacao || versaoFixa != null)) { responderJson(ex, 409, "{\"erro\":\"atualização automática desativada\"}"); return; }
                    if (!atualizando) agendador.execute(parado ? () -> prepararNaInicializacao(true) : () -> verificarEAtualizar(false));
                    responderJson(ex, 202, statusJson());
                }
                case "/painel/ncm-classificacoes" -> {
                    Path a = arquivoRelacao();
                    if (a == null || !Files.isRegularFile(a)) { responderJson(ex, 404, "{\"erro\":\"relação indisponível\"}"); return; }
                    byte[] b = Files.readAllBytes(a);
                    ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
                    ex.getResponseHeaders().set("Cache-Control", "no-cache");
                    ex.sendResponseHeaders(200, b.length);
                    ex.getResponseBody().write(b);
                }
                case "/painel/ponte/proximo" -> Ponte.proximo(ex);
                case "/painel/ponte/saindo" -> Ponte.saindo(ex);
                case "/painel/ponte/resposta" -> Ponte.resposta(ex);
                case "/painel/ponte/assistente" -> Ponte.assistente(ex);
                case "/painel/ponte/abrir-assistente" -> Ponte.abrirAssistente(ex);
                case "/painel/ponte/instalar-assistente" -> Ponte.instalarAssistente(ex);
                case "/painel/log" -> {
                    if (!soDestaMaquina(ex)) return;
                    Path l = ultimoLog.get();
                    String txt = l == null ? "(sem log ainda)" : ultimasLinhas(l, 200);
                    byte[] b = txt.getBytes(StandardCharsets.UTF_8);
                    ex.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
                    ex.sendResponseHeaders(200, b.length);
                    ex.getResponseBody().write(b);
                }
                default -> responderJson(ex, 404, "{\"erro\":\"não encontrado\"}");
            }
        }
    }

    /** Estado atual em JSON, lido pela tela a cada poucos segundos. */
    static String statusJson() {
        Process m = motor;
        boolean pronto = apiExterna != null || (m != null && m.isAlive() && portaMotor > 0);
        String est = pronto ? "pronto" : (m != null && !m.isAlive() ? "erro" : estado);
        String msg = m != null && !m.isAlive() && apiExterna == null
                ? "O motor de cálculo parou inesperadamente. Feche e abra a calculadora de novo. (log: dados/logs/motor.log)"
                : mensagem;
        return "{"
                + q("estado") + ":" + q(est) + ","
                + q("mensagem") + ":" + q(msg) + ","
                + q("pronto") + ":" + pronto + ","
                + q("atualizando") + ":" + atualizando + ","
                + q("versaoInstalada") + ":" + q(versaoInstalada) + ","
                + q("versaoDisponivel") + ":" + q(versaoDisponivel) + ","
                + q("ultimaVerificacao") + ":" + q(ultimaVerificacao) + ","
                + q("erroAtualizacao") + ":" + q(erroAtualizacao) + ","
                + q("atualizacaoAutomatica") + ":" + (apiExterna == null && !semAtualizacao && versaoFixa == null) + ","
                + q("horasEntreVerificacoes") + ":" + horasEntreVerificacoes + ","
                + q("repositorio") + ":" + q(repo) + ","
                + q("simples") + ":{" + q("estado") + ":" + q(estadoSimples) + "," + q("mensagem") + ":" + q(mensagemSimples) + ","
                + q("pronto") + ":" + (apiExternaSimples != null || (motorSimples != null && motorSimples.isAlive() && portaMotorSimples > 0)) + ","
                + q("versaoInstalada") + ":" + q(versaoSimples) + "," + q("versaoDisponivel") + ":" + q(versaoSimplesDisponivel) + ","
                + q("repositorio") + ":" + q(repoSimples) + "},"
                + q("encerraSemUso") + ":" + (atalho && minutosSemUso > 0 ? String.valueOf(minutosSemUso) : "null") + ","
                + q("pastaDados") + ":" + q(dados.toString()) + ","
                + q("versaoPainel") + ":" + q(VERSAO_PAINEL)
                + "}";
    }

    // Cabeçalhos "hop-by-hop" que um proxy não deve repassar (e que o HttpClient do Java recusa)
    static final Set<String> CABECALHOS_PROIBIDOS = Set.of("connection", "content-length", "host", "upgrade",
            "expect", "keep-alive", "transfer-encoding", "te", "trailer", "proxy-connection", "http2-settings",
            // Origin e Referer ficam no navegador: para o motor, quem chama é o painel (mesma máquina), não uma página.
            // A calculadora do Simples Nacional recusa (403, CORS) um POST com Origin fora da lista dela
            // (por padrão, só http://localhost:4200).
            "origin", "referer");

    /** Repassa /api/** ao motor oficial (método, corpo, cabeçalhos e resposta) — o navegador fala com uma origem só. */
    static void tratarProxy(HttpExchange ex) throws IOException {
        try (ex) {
            ultimoAcesso.set(System.currentTimeMillis());
            String alvo = apiExterna != null ? apiExterna : (portaMotor > 0 ? "http://127.0.0.1:" + portaMotor : null);
            if (alvo == null || (apiExterna == null && (motor == null || !motor.isAlive()))) {
                responderJson(ex, 503, "{\"title\":\"Motor de cálculo ainda não está pronto\",\"detail\":" + q(mensagem) + "}");
                return;
            }
            repassar(ex, alvo, ex.getRequestURI().getRawPath());
        }
    }

    /** /api-simples/** → motor do Simples Nacional, como /api/** (o contexto da aplicação oficial é /api). */
    static void tratarProxySimples(HttpExchange ex) throws IOException {
        try (ex) {
            ultimoAcesso.set(System.currentTimeMillis());
            String alvo = apiExternaSimples != null ? apiExternaSimples
                    : (portaMotorSimples > 0 && motorSimples != null && motorSimples.isAlive() ? "http://127.0.0.1:" + portaMotorSimples : null);
            if (alvo == null) {
                responderJson(ex, 503, "{\"title\":\"Motor do Simples Nacional indisponível\",\"detail\":" + q(mensagemSimples) + "}");
                return;
            }
            repassar(ex, alvo, "/api" + ex.getRequestURI().getRawPath().substring("/api-simples".length()));
        }
    }

    /** Repassa a requisição (método, corpo, cabeçalhos) a alvo + caminho e devolve a resposta como veio. */
    static void repassar(HttpExchange ex, String alvo, String caminho) throws IOException {
        URI uri = URI.create(alvo + caminho
                + (ex.getRequestURI().getRawQuery() != null ? "?" + ex.getRequestURI().getRawQuery() : ""));
        byte[] corpo = ex.getRequestBody().readAllBytes();
        HttpRequest.Builder rb = HttpRequest.newBuilder(uri).timeout(Duration.ofMinutes(2))
                .method(ex.getRequestMethod(), corpo.length == 0 ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofByteArray(corpo));
        ex.getRequestHeaders().forEach((k, vs) -> {
            if (!CABECALHOS_PROIBIDOS.contains(k.toLowerCase(Locale.ROOT))) vs.forEach(v -> rb.header(k, v));
        });
        HttpResponse<byte[]> r;
        try {
            try {
                r = httpLocal.send(rb.build(), HttpResponse.BodyHandlers.ofByteArray());
            } catch (IOException e) {
                // O motor fechou uma conexão reaproveitada (keep-alive) no meio do caminho: acontece quando várias
                // contas chegam juntas (ex.: o lote de NF-e). Os cálculos não mudam nada no motor, então uma nova
                // tentativa, numa conexão nova, é segura.
                if (e instanceof java.net.http.HttpTimeoutException) throw e;
                r = httpLocal.send(rb.build(), HttpResponse.BodyHandlers.ofByteArray());
            }
        } catch (Exception e) {
            responderJson(ex, 502, "{\"title\":\"Falha ao falar com o motor de cálculo\",\"detail\":" + q(String.valueOf(e.getMessage())) + "}");
            return;
        }
        r.headers().map().forEach((k, vs) -> {
            String kl = k.toLowerCase(Locale.ROOT);
            if (!CABECALHOS_PROIBIDOS.contains(kl) && !kl.startsWith(":")) vs.forEach(v -> ex.getResponseHeaders().add(k, v));
        });
        byte[] b = r.body();
        boolean semCorpo = "HEAD".equals(ex.getRequestMethod()) || r.statusCode() == 204 || r.statusCode() == 304;
        ex.sendResponseHeaders(r.statusCode(), semCorpo ? -1 : (b.length == 0 ? -1 : b.length));
        if (!semCorpo && b.length > 0) ex.getResponseBody().write(b);
    }

    static final Map<String, String> TIPOS = Map.ofEntries(
            Map.entry("html", "text/html; charset=utf-8"), Map.entry("js", "text/javascript; charset=utf-8"),
            Map.entry("css", "text/css; charset=utf-8"), Map.entry("json", "application/json; charset=utf-8"),
            Map.entry("svg", "image/svg+xml"), Map.entry("png", "image/png"), Map.entry("ico", "image/x-icon"),
            Map.entry("md", "text/markdown; charset=utf-8"), Map.entry("txt", "text/plain; charset=utf-8"));

    /** Serve os arquivos da pasta web/, recusando caminhos que saiam dela (path traversal). */
    static void tratarEstatico(HttpExchange ex) throws IOException {
        try (ex) {
            String caminho = URLDecoder.decode(ex.getRequestURI().getRawPath(), StandardCharsets.UTF_8);
            if (caminho.equals("/")) caminho = "/index.html";
            Path raiz = dirWeb.toAbsolutePath().normalize();
            Path arq = raiz.resolve(caminho.substring(1)).normalize();
            if (!arq.startsWith(raiz) || !Files.isRegularFile(arq)) {
                responderJson(ex, 404, "{\"erro\":\"não encontrado\"}");
                return;
            }
            String nome = arq.getFileName().toString();
            String ext = nome.contains(".") ? nome.substring(nome.lastIndexOf('.') + 1) : "";
            ex.getResponseHeaders().set("Content-Type", TIPOS.getOrDefault(ext, "application/octet-stream"));
            ex.getResponseHeaders().set("Cache-Control", "no-cache");
            ex.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
            byte[] b = Files.readAllBytes(arq);
            ex.sendResponseHeaders(200, b.length);
            ex.getResponseBody().write(b);
        }
    }

    /** Responde com JSON e sem cache. */
    static void responderJson(HttpExchange ex, int status, String json) throws IOException {
        byte[] b = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        ex.getResponseHeaders().set("Cache-Control", "no-store");
        ex.sendResponseHeaders(status, b.length);
        ex.getResponseBody().write(b);
    }

    // ================================================================== Ponte Jano (Aprendiz)
    /**
     * Instala o Aprendiz a pedido da pessoa (botão da tela): pega a última versão publicada no GitHub, baixa o
     * instalador do sistema (.msi no Windows, .deb no Debian/Ubuntu, .rpm no Fedora), confere o SHA-256 com o
     * SHA256SUMS.txt da mesma versão e abre o instalador oficial. No Windows, o próprio Windows Installer pede o
     * administrador (UAC); no Linux, o pkexec pede a senha (sem ele, o arquivo abre no instalador do sistema).
     * O instalador do Aprendiz registra o aviso dele na máquina, e o botão "Perguntar ao Aprendiz" passa a abri-lo.
     */
    static final class InstalarAprendiz {
        // CALC_RTC_RELEASE_APRENDIZ: outro endereço, só para testar a instalação sem o GitHub (desenvolvimento)
        static final String RELEASE_OFICIAL = "https://api.github.com/repos/Jano-Projects/aprendiz-dev/releases/latest";
        static final String RELEASE = env("CALC_RTC_RELEASE_APRENDIZ", RELEASE_OFICIAL);
        static final String ORIGEM = "https://github.com/Jano-Projects/aprendiz-dev/releases/download/";
        static volatile String estado = "parado";      // parado, baixando, instalando, pronto, falhou
        static volatile String mensagem = "";

        /** Há instalador do Aprendiz para este sistema? (Windows, Debian/Ubuntu ou Fedora, em 64 bits x86.) */
        static boolean suportado() {
            String arq = System.getProperty("os.arch", "");
            if (!arq.equals("amd64") && !arq.equals("x86_64")) return false;
            return windows() || Files.exists(Paths.get("/usr/bin/dpkg")) || Files.exists(Paths.get("/usr/bin/rpm"));
        }

        static synchronized void iniciar() {
            if (estado.equals("baixando") || estado.equals("instalando")) return;
            estado = "baixando";
            mensagem = "Procurando a última versão do Aprendiz...";
            Thread t = new Thread(InstalarAprendiz::instalar, "instalar-aprendiz");
            t.setDaemon(true);
            t.start();
        }

        static void instalar() {
            try {
                HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(RELEASE))
                        .header("User-Agent", "calculadora-rtc-facil").header("Accept", "application/vnd.github+json")
                        .timeout(Duration.ofSeconds(30)).build(), HttpResponse.BodyHandlers.ofString());
                if (r.statusCode() != 200) throw new IOException("o GitHub respondeu HTTP " + r.statusCode());
                List<String> urls = new ArrayList<>();
                Matcher m = Pattern.compile("\"browser_download_url\"\\s*:\\s*\"([^\"]+)\"").matcher(r.body());
                while (m.find()) urls.add(m.group(1));
                String sufixo = windows() ? "-instalador-windows.msi"
                        : Files.exists(Paths.get("/usr/bin/dpkg")) ? "_amd64.deb" : ".x86_64.rpm";
                String url = urls.stream().filter(u -> u.endsWith(sufixo)).findFirst()
                        .orElseThrow(() -> new IOException("a versão publicada não tem instalador " + sufixo));
                String somas = urls.stream().filter(u -> u.endsWith("/SHA256SUMS.txt")).findFirst()
                        .orElseThrow(() -> new IOException("a versão publicada não tem SHA256SUMS.txt"));
                String nome = url.substring(url.lastIndexOf('/') + 1);
                if (!nome.matches("[A-Za-z0-9._-]+")) throw new IOException("nome de arquivo inesperado: " + nome);
                Path pasta = Files.createTempDirectory("aprendiz-");
                // Só baixa da página de versões do próprio Aprendiz (o endereço vem da resposta do GitHub).
                if (RELEASE.equals(RELEASE_OFICIAL) && !(url.startsWith(ORIGEM) && somas.startsWith(ORIGEM)))
                    throw new IOException("endereço de download fora da página de versões do Aprendiz");
                // O nome do arquivo local é fixo, escolhido aqui (não vem do que foi baixado): ele entra no
                // comando que abre o instalador.
                Path arquivo = pasta.resolve(windows() ? "aprendiz.msi" : sufixo.endsWith(".deb") ? "aprendiz.deb" : "aprendiz.rpm");
                mensagem = "Baixando " + nome + "...";
                baixar(url, arquivo);
                Path listaSomas = pasta.resolve("SHA256SUMS.txt");
                baixar(somas, listaSomas);
                String esperado = Files.readAllLines(listaSomas).stream().map(String::trim)
                        .filter(l -> l.endsWith(" " + nome) || l.endsWith("*" + nome)).map(l -> l.split("\\s+")[0])
                        .findFirst().orElseThrow(() -> new IOException(nome + " não está no SHA256SUMS.txt"));
                String obtido = HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(arquivo)));
                if (!obtido.equalsIgnoreCase(esperado)) throw new IOException("o arquivo baixado não confere com o SHA-256 publicado");
                estado = "instalando";
                List<String> cmd;
                if (windows()) {
                    mensagem = "Abrindo o instalador do Aprendiz. Confirme a permissão de administrador e siga as telas.";
                    cmd = List.of("msiexec", "/i", arquivo.toString());
                } else if (Files.isExecutable(Paths.get("/usr/bin/pkexec"))) {
                    mensagem = "Instalando o Aprendiz. O sistema vai pedir a sua senha.";
                    cmd = sufixo.endsWith(".deb") ? List.of("pkexec", "apt-get", "install", "-y", arquivo.toString())
                            : List.of("pkexec", "dnf", "install", "-y", arquivo.toString());
                } else {
                    mensagem = "Abri o arquivo no instalador do sistema: conclua a instalação por lá.";
                    new ProcessBuilder("xdg-open", arquivo.toString()).start();
                    estado = "pronto";
                    return;
                }
                Process p = new ProcessBuilder(cmd).redirectErrorStream(true)
                        .redirectOutput(ProcessBuilder.Redirect.to(dirLogs.resolve("instalar-aprendiz.log").toFile())).start();
                int codigo = p.waitFor();
                if (codigo == 0) {
                    estado = "pronto";
                    mensagem = "O Aprendiz foi instalado. Clique em Perguntar ao Aprendiz.";
                } else if (codigo == 1602 || codigo == 126) {   // msiexec: cancelado; pkexec: senha recusada
                    estado = "falhou";
                    mensagem = "A instalação foi cancelada.";
                } else {
                    throw new IOException("o instalador terminou com o código " + codigo
                            + " (detalhes em " + dirLogs.resolve("instalar-aprendiz.log") + ")");
                }
                log("Instalação do Aprendiz: " + mensagem);
            } catch (Exception e) {
                if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                estado = "falhou";
                mensagem = "Não consegui instalar o Aprendiz: " + descrever(e)
                        + ". Você pode baixá-lo na página de versões dele.";
                log(mensagem);
            }
        }
    }

    /**
     * Ponte Jano: o Aprendiz pede uma ação, a TELA executa (preenche os campos e mostra o resultado) e devolve
     * a resposta. Contrato: docs/referencia/ponte.md do Aprendiz (resumo em docs/como-funciona.md).
     * Este lado só faz o meio de campo: canal em 127.0.0.1 com token, fila para a tela (web/ponte.js) e espera
     * pela resposta. Não interpreta o pedido: quem valida e executa é a tela.
     */
    static final class Ponte {
        static final String ID = "calculadora-rtc";
        static final int MAX_CORPO = 64 * 1024;
        static final long ESPERA_RESPOSTA_MS = 90_000;  // a comparação calcula duas datas no motor oficial
        static final long TELA_VIVA_MS = 30_000;        // a tela pede /painel/ponte/proximo a cada ~20 s
        static final LinkedBlockingDeque<String[]> fila = new LinkedBlockingDeque<>();      // {interno, corpo}
        /** Telas que foram fechadas ou recarregadas (aviso do pagehide): a espera delas não recebe mais pedidos. */
        static final Set<String> telasFechadas = ConcurrentHashMap.newKeySet();
        static final ConcurrentHashMap<String, CompletableFuture<String[]>> esperando = new ConcurrentHashMap<>();
        static final AtomicLong sequencia = new AtomicLong();
        static final AtomicLong ultimaTela = new AtomicLong();
        static volatile String token;
        static volatile Path arquivoExecucao;

        /** Grava o manifesto, abre o canal e o arquivo de execução. Falhar aqui nunca impede a calculadora de abrir. */
        static void iniciar() {
            try {
                gravarManifesto();
                byte[] aleatorio = new byte[32];
                new java.security.SecureRandom().nextBytes(aleatorio);
                token = Base64.getUrlEncoder().withoutPadding().encodeToString(aleatorio);
                HttpServer s = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 16);
                s.createContext("/ponte/", Ponte::tratar);
                s.setExecutor(Executors.newFixedThreadPool(4));
                s.start();
                gravarExecucao(s.getAddress().getPort());
                Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                    Path a = arquivoExecucao;
                    if (a != null) try { Files.deleteIfExists(a); } catch (IOException ignored) { }
                }, "ponte-desligamento"));
                log("Ponte Jano aberta (o Aprendiz pode comandar esta calculadora).");
            } catch (Exception e) {
                log("Ponte Jano indisponível: " + e.getMessage());
            }
        }

        // ------------------------------------------------------------ pastas (iguais às do Aprendiz)
        /** Pasta do usuário pela mesma regra do Python (variável HOME no Linux), para os dois lados se acharem. */
        static String casa() {
            return windows() ? System.getProperty("user.home") : env("HOME", System.getProperty("user.home"));
        }

        static List<Path> pastasFerramentas() {
            String casa = casa();
            if (windows()) {
                String local = env("LOCALAPPDATA", casa + "\\AppData\\Local");
                return List.of(Paths.get(env("ProgramData", "C:\\ProgramData"), "Jano", "ferramentas"),
                        Paths.get(local, "Jano", "ferramentas"));
            }
            return List.of(Paths.get("/usr/share/jano/ferramentas"),
                    Paths.get(env("XDG_DATA_HOME", casa + "/.local/share"), "jano", "ferramentas"));
        }

        static Path pastaExecucao() {
            String casa = casa();
            if (windows()) return Paths.get(env("LOCALAPPDATA", casa + "\\AppData\\Local"), "Jano", "ponte");
            return Paths.get(env("XDG_STATE_HOME", casa + "/.local/state"), "jano", "ponte");
        }

        static void gravarManifesto() throws IOException {
            String manifesto = """
                    {
                      "ponte": 1,
                      "papel": "ferramenta",
                      "id": "%s",
                      "nome": "Calculadora RTC Fácil",
                      "versao": "%s",
                      "descricao": "Calcula CBS, IBS e Imposto Seletivo da Reforma Tributária com o motor oficial da Receita.",
                      "addon_recomendado": "aplicacao-calculadora-rtc",
                      "acoes": [
                        {
                          "nome": "comparar_tributacao",
                          "descricao": "Compara os tributos de um produto em duas datas (aba Comparar datas).",
                          "parametros": {
                            "item": {"tipo": "texto", "obrigatorio": true, "descricao": "Produto (nome ou NCM)"},
                            "data_1": {"tipo": "data", "obrigatorio": true, "descricao": "Primeira data"},
                            "data_2": {"tipo": "data", "obrigatorio": true, "descricao": "Segunda data"},
                            "origem": {"tipo": "uf", "lado": "origem", "obrigatorio": false, "descricao": "Estado de quem vende"},
                            "destino": {"tipo": "uf", "lado": "destino", "obrigatorio": false, "descricao": "Estado de quem compra"},
                            "cliente": {"tipo": "escolha", "opcoes": ["consumidor final", "pessoa física", "empresa", "uso"], "obrigatorio": false, "descricao": "Quem compra"},
                            "quem_vende": {"tipo": "escolha", "opcoes": ["indústria", "comércio"], "obrigatorio": false, "descricao": "Quem vende"}
                          },
                          "exemplos": [
                            "qual a diferença de imposto entre hoje e 01/03/2027",
                            "compara o imposto do produto de hoje com o de 01/01/2027",
                            "quanto muda o tributo entre 01/01/2026 e 01/01/2027",
                            "diferença de imposto do item hoje e em 01/07/2027",
                            "compara o imposto do produto de SP para BA entre hoje e 01/03/2027"
                          ],
                          "palavras": ["imposto", "impostos", "tributo", "tributos", "tributação", "cbs", "ibs", "compara", "comparar", "carga"],
                          "confirmar": false
                        },
                        {
                          "nome": "calcular_item",
                          "descricao": "Calcula os tributos de um produto numa data (troca a nota pelo produto, guardando a anterior).",
                          "parametros": {
                            "item": {"tipo": "texto", "obrigatorio": true, "descricao": "Produto (nome ou NCM)"},
                            "data": {"tipo": "data", "obrigatorio": true, "descricao": "Data da operação"}
                          },
                          "exemplos": ["calcula o produto em 01/07/2027", "faz o cálculo do item na data 01/01/2027", "calcula os tributos do item em 01/03/2027"],
                          "palavras": ["calcula", "calcular", "calcule"],
                          "confirmar": false
                        },
                        {
                          "nome": "adicionar_item",
                          "descricao": "Acrescenta um produto à nota da tela, sem apagar os outros itens.",
                          "parametros": {
                            "item": {"tipo": "texto", "obrigatorio": true, "descricao": "Produto (nome ou NCM)"},
                            "valor": {"tipo": "decimal", "obrigatorio": false, "descricao": "Valor do item em reais"}
                          },
                          "exemplos": ["adiciona o produto na nota", "inclui o item na nota com valor 50", "coloca o produto na nota"],
                          "palavras": ["adiciona", "adicionar", "inclui", "incluir", "acrescenta", "coloca"],
                          "confirmar": false
                        },
                        {
                          "nome": "calcular_nota",
                          "descricao": "Calcula a nota como está na tela e mostra o resumo.",
                          "parametros": {},
                          "exemplos": ["calcula a nota", "calcular a nota agora", "faz o cálculo da nota"],
                          "palavras": ["calcula", "calcular", "calcule"],
                          "confirmar": false
                        },
                        {
                          "nome": "resumir_nota",
                          "descricao": "Mostra o que está na nota da tela (itens, local, data) e o resultado do último cálculo.",
                          "parametros": {},
                          "exemplos": ["resume a nota", "o que tem na nota", "quais itens estão na nota", "mostra o resumo da nota", "descreve a nota", "fala da nota aberta"],
                          "palavras": ["nota", "resumo", "resume", "itens"],
                          "consulta": true,
                          "confirmar": false
                        },
                        {
                          "nome": "mostrar_resultado",
                          "descricao": "Mostra o resultado do último cálculo da nota: tributos novos, por item e no total, e os itens com erro.",
                          "parametros": {
                            "item": {"tipo": "inteiro", "obrigatorio": false, "descricao": "Número do item na nota; sem ele, todos"}
                          },
                          "exemplos": [
                            "mostra o resultado",
                            "mostra o resultado do cálculo da nota",
                            "qual o total da nota",
                            "qual o valor total da nota",
                            "quanto deu de imposto",
                            "quanto deu a cbs da nota",
                            "quanto deu o ibs da nota",
                            "qual o valor do ibs da nota",
                            "qual o imposto seletivo da nota",
                            "quais os tributos da nota", "qual o tributo da nota",
                            "quais tributos incidem na nota",
                            "qual a carga tributária da nota",
                            "quanto de imposto tem na nota",
                            "qual o imposto do item",
                            "quais itens deram erro no cálculo",
                            "tem algum item com erro",
                            "a nota tem imposto seletivo", "quanto de imposto pago no item", "a nota foi calculada"
                          ],
                          "palavras": ["nota", "deu", "deram", "total", "resultado", "cálculo", "item", "itens", "erro"],
                          "consulta": true,
                          "confirmar": false
                        },
                        {
                          "nome": "listar_itens",
                          "descricao": "Mostra os itens da nota com NCM ou NBS, classificação tributária, quantidade e valor.",
                          "parametros": {
                            "item": {"tipo": "inteiro", "obrigatorio": false, "descricao": "Número do item na nota; sem ele, todos"}
                          },
                          "exemplos": [
                            "lista os itens da nota",
                            "quais são os itens",
                            "quais os itens da nota",
                            "quantos itens tem na nota",
                            "qual o ncm do item",
                            "quais os ncms da nota",
                            "quais os códigos dos itens",
                            "qual a classificação do item",
                            "qual o cclasstrib dos itens",
                            "quais as classificações tributárias da nota",
                            "qual o cst do item",
                            "qual o valor do item",
                            "qual a quantidade do item",
                            "mostra o item"
                          ],
                          "palavras": ["item", "itens", "nota"],
                          "consulta": true,
                          "confirmar": false
                        },
                        {
                          "nome": "mostrar_aliquotas",
                          "descricao": "Mostra as alíquotas de CBS, IBS e Imposto Seletivo que a nota da tela está usando, e de onde elas vêm.",
                          "parametros": {},
                          "exemplos": [
                            "mostra as alíquotas",
                            "mostra as alíquotas da nota",
                            "quais alíquotas estão sendo usadas",
                            "quais alíquotas a nota está usando",
                            "qual a alíquota da cbs na tela",
                            "qual a alíquota do ibs da nota",
                            "qual a alíquota do imposto seletivo da nota",
                            "as alíquotas da tela são oficiais ou estimativa",
                            "de onde vêm as alíquotas da tela"
                          ],
                          "palavras": ["mostra", "mostre", "lista", "nota", "tela", "usada", "usadas", "usando", "oficiais"],
                          "consulta": true,
                          "confirmar": false
                        },
                        {
                          "nome": "mostrar_operacao",
                          "descricao": "Mostra a data, a origem, o destino, quem vende, quem compra e o regime de quem emite a nota.",
                          "parametros": {},
                          "exemplos": [
                            "mostra a operação da nota",
                            "qual a data da nota",
                            "qual o município da nota",
                            "qual a cidade da nota",
                            "qual o estado da nota",
                            "qual a origem e o destino da nota",
                            "de onde sai e para onde vai a nota", "de onde sai a nota", "para onde vai a nota",
                            "quem compra",
                            "quem vende",
                            "quem vende e quem compra na nota",
                            "qual o regime da empresa",
                            "qual o regime de quem emite a nota",
                            "qual o local da operação"
                          ],
                          "palavras": ["nota", "operação", "origem", "destino", "compra", "vende", "regime"],
                          "consulta": true,
                          "confirmar": false
                        },
                        {
                          "nome": "mostrar_comparacao",
                          "descricao": "Mostra o resultado da última comparação entre duas datas que está na tela.",
                          "parametros": {},
                          "exemplos": [
                            "mostra a comparação",
                            "qual foi o resultado da comparação",
                            "mostra o resultado da comparação das datas",
                            "qual a diferença entre as duas datas",
                            "qual a diferença na comparação",
                            "quais datas estão na comparação"
                          ],
                          "palavras": ["comparação", "comparacao", "duas datas"],
                          "consulta": true,
                          "confirmar": false
                        },
                        {
                          "nome": "mostrar_nfe",
                          "descricao": "Mostra os dados da NF-e aberta: número, emissão, emitente, destinatário e totais.",
                          "parametros": {},
                          "exemplos": [
                            "mostra a nf-e aberta",
                            "qual nota está aberta",
                            "qual nf-e está aberta",
                            "qual o número da nf-e aberta",
                            "qual o número da nota",
                            "quem é o emitente da nota",
                            "quem é o destinatário da nota",
                            "quem emitiu a nota",
                            "qual a data de emissão da nota",
                            "qual a chave da nota"
                          ],
                          "palavras": ["nf", "nfe", "nota", "emitente", "destinatário"],
                          "consulta": true,
                          "confirmar": false
                        },
                        {
                          "nome": "ver_ano_a_ano",
                          "descricao": "Mostra os tributos antigos e novos de um produto (ou da nota da tela) em cada ano, de 2026 a 2033.",
                          "parametros": {
                            "item": {"tipo": "texto", "obrigatorio": false, "descricao": "Produto (nome ou NCM); sem ele, a nota da tela"},
                            "origem": {"tipo": "uf", "lado": "origem", "obrigatorio": false, "descricao": "Estado de quem vende"},
                            "destino": {"tipo": "uf", "lado": "destino", "obrigatorio": false, "descricao": "Estado de quem compra"},
                            "cliente": {"tipo": "escolha", "opcoes": ["consumidor final", "pessoa física", "empresa", "uso"], "obrigatorio": false, "descricao": "Quem compra"},
                            "quem_vende": {"tipo": "escolha", "opcoes": ["indústria", "comércio"], "obrigatorio": false, "descricao": "Quem vende"}
                          },
                          "exemplos": ["mostra o ano a ano do produto", "mostra o ano a ano da nota", "ano a ano de 2026 a 2033", "mostra o imposto do item ano a ano"],
                          "palavras": ["ano a ano"],
                          "confirmar": false
                        },
                        {
                          "nome": "resumir_conferencia",
                          "descricao": "Resume a conferência da NF-e aberta: situação dos itens e outros pontos da nota.",
                          "parametros": {},
                          "exemplos": ["resume a conferência da nota", "mostra o resultado da conferência", "resume o resultado da conferência da nf-e", "lista os itens que divergiram na conferência",
                            "qual o resultado da conferência", "quais itens divergiram", "tem algum item que diverge", "a nota confere", "a nota já foi conferida", "o que deu errado na conferência", "quais pontos corrigir na nota"],
                          "palavras": ["conferência", "conferencia", "confere", "divergiram", "divergem", "diverge", "corrigir", "conferida"],
                          "consulta": true,
                          "confirmar": false
                        },
                        {
                          "nome": "consultar_ncm",
                          "descricao": "Procura o NCM de um produto pelo nome (aba Consultar códigos).",
                          "parametros": {
                            "termo": {"tipo": "texto", "obrigatorio": true, "descricao": "Nome do produto"}
                          },
                          "exemplos": ["qual o ncm do produto", "procura o código ncm", "consulta o ncm", "qual é o ncm"],
                          "palavras": ["ncm", "código", "codigo"],
                          "confirmar": false
                        }
                      ]
                    }
                    """.formatted(ID, VERSAO_PAINEL);
            Path pasta = pastasFerramentas().get(1);
            Files.createDirectories(pasta);
            Path destino = pasta.resolve(ID + ".json");
            if (manifesto.equals(lerTexto(destino))) return;   // já está certo: não reescreve
            Path tmp = pasta.resolve(ID + ".json.tmp");
            Files.writeString(tmp, manifesto, StandardCharsets.UTF_8);
            Files.move(tmp, destino, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        }

        /** Arquivo privado (só o usuário lê) com porta e token desta execução. */
        static void gravarExecucao(int porta) throws IOException {
            Path pasta = pastaExecucao();
            Files.createDirectories(pasta);
            boolean posix = FileSystems.getDefault().supportedFileAttributeViews().contains("posix");
            if (posix) Files.setPosixFilePermissions(pasta, java.nio.file.attribute.PosixFilePermissions.fromString("rwx------"));
            String json = "{\"ponte\": 1, \"id\": \"" + ID + "\", \"porta\": " + porta + ", \"token\": \"" + token
                    + "\", \"pid\": " + ProcessHandle.current().pid() + ", \"iniciado_em\": \""
                    + LocalDateTime.now().withNano(0) + "\"}";
            Path tmp = pasta.resolve(ID + ".json.tmp");
            Files.deleteIfExists(tmp);
            if (posix) {
                Files.createFile(tmp, java.nio.file.attribute.PosixFilePermissions.asFileAttribute(
                        java.nio.file.attribute.PosixFilePermissions.fromString("rw-------")));
            }
            Files.writeString(tmp, json, StandardCharsets.UTF_8);
            Path destino = pasta.resolve(ID + ".json");
            Files.move(tmp, destino, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            arquivoExecucao = destino;
        }

        // ------------------------------------------------------------ canal do Aprendiz (127.0.0.1 + token)
        static void tratar(HttpExchange ex) throws IOException {
            try (ex) {
                String caminho = ex.getRequestURI().getPath();
                if ("/ponte/saude".equals(caminho) && "GET".equals(ex.getRequestMethod())) {
                    responderJson(ex, 200, "{\"ok\": true, \"id\": \"" + ID + "\", \"versao\": \"" + VERSAO_PAINEL + "\", \"ponte\": 1}");
                    return;
                }
                if (!"/ponte/acao".equals(caminho) || !"POST".equals(ex.getRequestMethod())) {
                    responderJson(ex, 404, erro("rota_desconhecida", "Rota não existe."));
                    return;
                }
                String recebido = Objects.requireNonNullElse(ex.getRequestHeaders().getFirst("Authorization"), "");
                if (!java.security.MessageDigest.isEqual(recebido.getBytes(StandardCharsets.UTF_8),
                        ("Bearer " + token).getBytes(StandardCharsets.UTF_8))) {
                    responderJson(ex, 401, erro("nao_autorizado", "Token ausente ou inválido."));
                    return;
                }
                byte[] corpo = ex.getRequestBody().readNBytes(MAX_CORPO + 1);
                if (corpo.length > MAX_CORPO) {
                    responderJson(ex, 400, erro("pedido_invalido", "Pedido grande demais."));
                    return;
                }
                if (!garantirTela()) {
                    responderJson(ex, 500, erro("falha_execucao",
                            "A tela da Calculadora RTC não está aberta. Abra http://localhost:" + portaPainel + "/ e peça de novo."));
                    return;
                }
                String interno = String.valueOf(sequencia.incrementAndGet());
                CompletableFuture<String[]> resposta = new CompletableFuture<>();
                esperando.put(interno, resposta);
                fila.add(new String[]{interno, new String(corpo, StandardCharsets.UTF_8)});
                try {
                    String[] r = resposta.get(ESPERA_RESPOSTA_MS, TimeUnit.MILLISECONDS);
                    responderJson(ex, Integer.parseInt(r[0]), r[1]);
                } catch (TimeoutException e) {
                    responderJson(ex, 500, erro("falha_execucao", "A tela da Calculadora RTC não respondeu a tempo."));
                } catch (InterruptedException | ExecutionException e) {
                    responderJson(ex, 500, erro("falha_execucao", "A Calculadora RTC foi interrompida."));
                } finally {
                    esperando.remove(interno);
                }
            }
        }

        /** Se nenhuma aba está ouvindo a ponte, abre a tela no navegador e espera ela conectar (até 20 s). */
        static boolean garantirTela() throws IOException {
            if (System.currentTimeMillis() - ultimaTela.get() < TELA_VIVA_MS) return true;
            abrirNoNavegador("http://localhost:" + portaPainel + "/");
            long limite = System.currentTimeMillis() + 20_000;
            try {
                while (System.currentTimeMillis() < limite) {
                    if (System.currentTimeMillis() - ultimaTela.get() < 2_000) return true;
                    Thread.sleep(200);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            return false;
        }

        // ------------------------------------------------------------ lado da tela (/painel/ponte/*, só desta máquina)
        static boolean daPropriaMaquina(HttpExchange ex) throws IOException {
            if (ex.getRemoteAddress().getAddress().isLoopbackAddress()) return true;
            responderJson(ex, 403, "{\"erro\":\"a ponte só atende a própria máquina\"}");
            return false;
        }

        /** A tela pergunta se há pedido (espera até 20 s). 204 = nada; 200 = {"interno", "pedido" (texto JSON)}. */
        static void proximo(HttpExchange ex) throws IOException {
            if (!daPropriaMaquina(ex)) return;
            ultimaTela.set(System.currentTimeMillis());
            String[] p;
            try {
                p = fila.poll(20, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                p = null;
            }
            ultimaTela.set(System.currentTimeMillis());
            String tela = parametro(ex, "tela");
            if (p != null && tela != null && telasFechadas.remove(tela)) {
                fila.addFirst(p);   // a tela desta espera já foi embora: o pedido fica para a tela nova
                p = null;
            }
            if (p == null) { ex.sendResponseHeaders(204, -1); return; }
            responderJson(ex, 200, "{\"interno\": \"" + p[0] + "\", \"pedido\": \"" + escJson(p[1]) + "\"}");
        }

        /** A tela avisa que está saindo (recarregou ou fechou): POST /painel/ponte/saindo?tela=ID. */
        static void saindo(HttpExchange ex) throws IOException {
            if (!daPropriaMaquina(ex)) return;
            String tela = parametro(ex, "tela");
            if (tela != null && tela.matches("[a-z0-9]{1,16}") && telasFechadas.size() < 1000) telasFechadas.add(tela);
            ex.sendResponseHeaders(204, -1);
        }

        /** Valor de um parâmetro da URL (só letras e números), ou null. */
        static String parametro(HttpExchange ex, String nome) {
            for (String par : Objects.requireNonNullElse(ex.getRequestURI().getRawQuery(), "").split("&")) {
                if (par.startsWith(nome + "=")) {
                    String v = par.substring(nome.length() + 1);
                    return v.matches("[A-Za-z0-9]{1,16}") ? v : null;
                }
            }
            return null;
        }

        /** A tela devolve a resposta de um pedido: POST /painel/ponte/resposta?interno=N&status=200, corpo = JSON. */
        static void resposta(HttpExchange ex) throws IOException {
            if (!daPropriaMaquina(ex)) return;
            if (!"POST".equals(ex.getRequestMethod())) { responderJson(ex, 405, "{\"erro\":\"use POST\"}"); return; }
            Map<String, String> q = new HashMap<>();
            String consulta = Objects.requireNonNullElse(ex.getRequestURI().getRawQuery(), "");
            for (String par : consulta.split("&")) {
                int i = par.indexOf('=');
                if (i > 0) q.put(par.substring(0, i), par.substring(i + 1));
            }
            String interno = q.getOrDefault("interno", "");
            String status = q.getOrDefault("status", "");
            byte[] corpo = ex.getRequestBody().readNBytes(MAX_CORPO + 1);
            CompletableFuture<String[]> f = esperando.get(interno);
            if (f == null || !status.matches("[2-5]\\d\\d") || corpo.length > MAX_CORPO) {
                responderJson(ex, 400, "{\"erro\":\"pedido desconhecido ou resposta inválida\"}");
                return;
            }
            f.complete(new String[]{status, new String(corpo, StandardCharsets.UTF_8)});
            responderJson(ex, 200, "{\"ok\": true}");
        }

        /** A tela pergunta se o Aprendiz está instalado (para mostrar o botão). */
        static void assistente(HttpExchange ex) throws IOException {
            if (!daPropriaMaquina(ex)) return;
            // "procurei": onde o aviso de instalação foi procurado, para a tela explicar quando não acha
            StringBuilder onde = new StringBuilder();
            List<Path> pastas = new ArrayList<>(pastasFerramentas());
            Collections.reverse(pastas);
            for (Path p : pastas) onde.append(onde.length() == 0 ? "" : ", ").append('"').append(escJson(p.resolve("aprendiz.json").toString())).append('"');
            responderJson(ex, 200, "{\"disponivel\": " + (comandoDoAprendiz() != null) + ", \"procurei\": [" + onde + "]"
                    + ", \"instalacao\": {\"estado\": \"" + InstalarAprendiz.estado + "\", \"mensagem\": \""
                    + escJson(InstalarAprendiz.mensagem) + "\"}, \"pode_instalar\": " + InstalarAprendiz.suportado()
                    // Com motor externo (desenvolvimento e testes automáticos), a oferta da primeira abertura não aparece
                    // sozinha: a janela cobriria a tela que o teste usa. O botão continua oferecendo.
                    + ", \"oferecer\": " + (apiExterna == null) + "}");
        }

        /** Começa a instalar o Aprendiz (baixa o instalador oficial e o abre). A tela acompanha por /assistente. */
        static void instalarAssistente(HttpExchange ex) throws IOException {
            if (!daPropriaMaquina(ex)) return;
            if (!"POST".equals(ex.getRequestMethod())) { responderJson(ex, 405, "{\"erro\":\"use POST\"}"); return; }
            InstalarAprendiz.iniciar();
            responderJson(ex, 202, "{\"estado\": \"" + InstalarAprendiz.estado + "\"}");
        }

        /** Abre o Aprendiz em modo ferramenta, como painel desta calculadora. */
        static void abrirAssistente(HttpExchange ex) throws IOException {
            if (!daPropriaMaquina(ex)) return;
            if (!"POST".equals(ex.getRequestMethod())) { responderJson(ex, 405, "{\"erro\":\"use POST\"}"); return; }
            ProcessBuilder pb = comandoDoAprendiz();
            if (pb == null) { responderJson(ex, 404, "{\"erro\":\"O Aprendiz não está instalado.\"}"); return; }
            Path log = dirLogs.resolve("aprendiz.log");   // a saída do Aprendiz, para entender uma falha
            try {
                Process p = pb.redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.to(log.toFile())).start();
                // Se ele cair logo (pasta errada, Python faltando...), a tela mostra o motivo em vez de ficar calada.
                if (p.waitFor(3, TimeUnit.SECONDS) && p.exitValue() != 0) {
                    log("O Aprendiz não abriu (código " + p.exitValue() + "). Detalhes em " + log);
                    responderJson(ex, 500, "{\"erro\":\"" + escJson("O Aprendiz não abriu: "
                            + ultimasLinhas(log, 3).strip() + " (registro completo em " + log + ")") + "\"}");
                    return;
                }
                responderJson(ex, 202, "{\"abrindo\": true}");
            } catch (IOException e) {
                responderJson(ex, 500, "{\"erro\":\"" + escJson("Não consegui abrir o Aprendiz: " + e.getMessage()) + "\"}");
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                responderJson(ex, 202, "{\"abrindo\": true}");
            }
        }

        /** Comando para abrir o Aprendiz, lido do manifesto aprendiz.json (o do usuário prevalece), já na
         *  pasta de trabalho que ele pede (`python -m aprendiz` só acha o pacote de dentro da pasta dele). */
        static ProcessBuilder comandoDoAprendiz() {
            List<Path> pastas = new ArrayList<>(pastasFerramentas());
            Collections.reverse(pastas);
            for (Path pasta : pastas) {
                String json = lerTexto(pasta.resolve("aprendiz.json"));
                if (json == null || !json.matches("(?s).*\"papel\"\\s*:\\s*\"assistente\".*")) continue;
                String exe = textoJson(json, "executavel");
                if (exe == null || !Files.isRegularFile(Paths.get(exe))) continue;
                List<String> comando = new ArrayList<>(List.of(exe));
                for (String a : listaJson(json, "abrir_em_ferramenta")) comando.add(a.replace("{id}", ID));
                ProcessBuilder pb = new ProcessBuilder(comando);
                String trabalho = textoJson(json, "pasta_trabalho");
                if (trabalho != null && Files.isDirectory(Paths.get(trabalho))) pb.directory(new File(trabalho));
                return pb;
            }
            return null;
        }

        // ------------------------------------------------------------ JSON mínimo (sem bibliotecas)
        static final String STR = "\"((?:[^\"\\\\]|\\\\.)*)\"";

        static String textoJson(String json, String chave) {
            Matcher m = Pattern.compile("\"" + Pattern.quote(chave) + "\"\\s*:\\s*" + STR).matcher(json);
            return m.find() ? desescapar(m.group(1)) : null;
        }

        static List<String> listaJson(String json, String chave) {
            Matcher m = Pattern.compile("\"" + Pattern.quote(chave) + "\"\\s*:\\s*\\[([^\\]]*)\\]").matcher(json);
            List<String> itens = new ArrayList<>();
            if (m.find()) {
                Matcher s = Pattern.compile(STR).matcher(m.group(1));
                while (s.find()) itens.add(desescapar(s.group(1)));
            }
            return itens;
        }

        static String desescapar(String s) {
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                if (c != '\\' || i + 1 >= s.length()) { b.append(c); continue; }
                char n = s.charAt(++i);
                switch (n) {
                    case 'n' -> b.append('\n');
                    case 't' -> b.append('\t');
                    case 'r' -> b.append('\r');
                    case 'b' -> b.append('\b');
                    case 'f' -> b.append('\f');
                    case 'u' -> {
                        if (i + 4 < s.length()) { b.append((char) Integer.parseInt(s.substring(i + 1, i + 5), 16)); i += 4; }
                    }
                    default -> b.append(n);   // \" \\ \/
                }
            }
            return b.toString();
        }

        static String escJson(String s) {
            StringBuilder b = new StringBuilder();
            for (char c : s.toCharArray()) {
                switch (c) {
                    case '"' -> b.append("\\\"");
                    case '\\' -> b.append("\\\\");
                    case '\n' -> b.append("\\n");
                    case '\r' -> b.append("\\r");
                    case '\t' -> b.append("\\t");
                    default -> { if (c < 0x20) b.append(String.format("\\u%04x", (int) c)); else b.append(c); }
                }
            }
            return b.toString();
        }

        static String erro(String codigo, String mensagem) {
            return "{\"ok\": false, \"erro\": {\"codigo\": \"" + codigo + "\", \"mensagem\": \"" + escJson(mensagem) + "\"}}";
        }
    }

    // ================================================================== utilidades
    /** Muda o estado mostrado na tela e registra a mensagem no terminal. */
    static void definir(String e, String m) {
        estado = e;
        mensagem = m;
        log(m);
    }

    /** Na primeira instalação muda o estado (tela de espera); nas atualizações só informa. */
    static void definirSe(boolean mudarEstado, String e, String m) {
        if (mudarEstado) definir(e, m);
        else { mensagem = m; log(m); }
    }

    /** Texto como string JSON (com aspas e escapes); null vira null. */
    static String q(String s) {
        if (s == null) return "null";
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            switch (c) {
                case '"' -> b.append("\\\"");
                case '\\' -> b.append("\\\\");
                case '\n' -> b.append("\\n");
                case '\r' -> b.append("\\r");
                case '\t' -> b.append("\\t");
                default -> { if (c < 0x20) b.append(String.format("\\u%04x", (int) c)); else b.append(c); }
            }
        }
        return b.append('"').toString();
    }

    /** Últimas n linhas de um log (tenta UTF-8 e, se falhar, ISO-8859-1, comum no Maven do Windows). */
    static String ultimasLinhas(Path p, int n) {
        try {
            List<String> l = Files.readAllLines(p, StandardCharsets.UTF_8);
            return String.join("\n", l.subList(Math.max(0, l.size() - n), l.size()));
        } catch (IOException e) {
            try {
                List<String> l = Files.readAllLines(p, StandardCharsets.ISO_8859_1);
                return String.join("\n", l.subList(Math.max(0, l.size() - n), l.size()));
            } catch (IOException e2) {
                return "(não foi possível ler o log: " + e2.getMessage() + ")";
            }
        }
    }

    /** Mensagem curta e compreensível para uma exceção (sem rede, tempo esgotado ou a própria mensagem). */
    static String descrever(Throwable e) {
        if (e instanceof ConnectException || e instanceof UnknownHostException || e instanceof HttpConnectTimeoutException
                || (e.getCause() != null && (e.getCause() instanceof ConnectException || e.getCause() instanceof UnknownHostException))) {
            return "sem conexão com o GitHub (verifique a internet ou o proxy)";
        }
        if (e instanceof HttpTimeoutException) return "o GitHub demorou demais para responder";
        return e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
    }

    /** Data e hora atuais no formato brasileiro. */
    static String agora() {
        return LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm"));
    }

    /** Mensagem no terminal, com horário. */
    static void log(String m) {
        System.out.println("[" + LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss")) + "] " + m);
    }

    /** Variável de ambiente, ou o padrão se não existir ou estiver vazia. */
    static String env(String k, String padrao) {
        String v = System.getenv(k);
        return v == null || v.isBlank() ? padrao : v;
    }

    /** Abre o painel no navegador padrão (Desktop do Java; se não houver, rundll32 no Windows ou xdg-open no Linux). */
    static void abrirNoNavegador(String url) {
        new Thread(() -> {
            try {
                Thread.sleep(800);
                if (Desktop.isDesktopSupported() && Desktop.getDesktop().isSupported(Desktop.Action.BROWSE)) {
                    Desktop.getDesktop().browse(URI.create(url));
                    return;
                }
            } catch (Throwable ignored) {
            }
            try {
                if (windows()) new ProcessBuilder("rundll32", "url.dll,FileProtocolHandler", url).start();
                else new ProcessBuilder("xdg-open", url).redirectErrorStream(true)
                        .redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
            } catch (Throwable e) {
                log("Abra no navegador: " + url);
            }
        }, "navegador").start();
    }
}
