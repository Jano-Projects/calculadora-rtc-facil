# Segurança

## Como avisar sobre uma falha

Não abra uma *issue* pública. Use **[Reportar uma vulnerabilidade](https://github.com/Jano-Projects/calculadora-rtc-facil/security/advisories/new)**, na aba *Security* do repositório. A mensagem fica visível só para quem mantém o projeto.

Diga o que acontece, como reproduzir e qual versão você usa. A resposta vem em alguns dias, e a correção sai numa versão nova com crédito para quem avisou, se você quiser.

## O que a ferramenta faz para proteger os seus dados

- Os instaladores são gerados e homologados pelo GitHub Actions a partir do código deste repositório, e cada release traz o `SHA256SUMS.txt` com as somas de conferência. Eles não têm assinatura digital paga, por isso o Windows avisa que o editor é desconhecido.
- Os cálculos rodam no seu computador. A internet só é usada para baixar o Java, a calculadora oficial e as atualizações dela, sempre de `github.com` e `api.adoptium.net`, por HTTPS.
- O painel só aceita conexões do próprio computador (`127.0.0.1`). A opção `--rede` libera o acesso pela rede com um **código de 6 dígitos**, que muda a cada abertura e aparece no terminal; encerrar, atualizar e ver o registro continuam só no próprio computador. A conexão não é criptografada: use só em redes de confiança.
- O XML de notas fiscais é lido no navegador e não é enviado a nenhum servidor. O **link da nota** leva os dados dentro do próprio endereço, depois de `#`, que o navegador não envia a servidores. Mesmo assim, quem receber o link vê a nota inteira.
- Os dados da tela ficam no armazenamento do navegador. **Começar do zero** apaga tudo, inclusive as alíquotas próprias guardadas por município.
- O Java portátil (pasta `dados/jdk`) é baixado de novo a cada 90 dias, para receber as correções de segurança do Java. Se o download falhar, a cópia atual continua em uso e a troca é tentada na próxima vez.
- O painel e o motor oficial sobem com `-XX:-UseBASE64Intrinsics`, a mitigação da falha **Java4Shell** (CVE-2026-114938, de 17/11/2026), a mesma que a Receita adotou na versão oficial 1.7.1. Com isso a proteção vale mesmo antes de o Java portátil ser atualizado. Quem usa um Java próprio (`CALC_RTC_JAVA_HOME`) deve mantê-lo atualizado.

## Versões que recebem correção

Só a versão mais recente. Instale a versão nova da página de releases ou, na portátil com Git, use `git pull`.
