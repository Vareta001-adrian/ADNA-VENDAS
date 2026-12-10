# Adna Vendas

Aplicativo de controle de vendas a crediário da loja Adna Vendas
(Perfumaria e Variedades). Substitui o caderno: cerca de 80 clientes,
compras à vista e no crediário, pagamentos, saldo calculado e gráfico
de vendas. Feito em HTML, CSS e JavaScript puros, sem framework,
como PWA instalável no Android e no Windows 10.

## Arquivos

| Arquivo | Para que serve |
| --- | --- |
| `index.html` | Todas as telas (login, início, clientes, ficha, compra, pagamento). |
| `styles.css` | Visual: rosa claro, vinho, letras grandes, vidro líquido do gráfico. |
| `app.js` | Telas, assistentes de compra e pagamento, gráfico, login e sincronização. |
| `logic.js` | Regras de negócio (saldo, vendas, prazo, estorno, crédito). Sem tela aqui. |
| `test_logic.js` | Testes da lógica. Roda com `node test_logic.js`. |
| `config.js` | URL do projeto Supabase e chave anon. **É aqui que o Adrian cola os valores.** |
| `supabase.sql` | SQL da tabela `dados` (já rodado no passo 5 do `SUPABASE.md`). |
| `SUPABASE.md` | Passo a passo para criar o projeto no Supabase. |
| `manifest.webmanifest` | Nome e ícones do aplicativo instalado. |
| `sw.js` | Service worker: deixa o aplicativo abrir rápido e ser instalado. |
| `icons/icon-192.svg`, `icons/icon-512.svg` | Ícones do aplicativo. |

## Regras de negócio (resumo)

- Valores em centavos (inteiros). Saldo é calculado, nunca digitado:
  pagamentos menos compras no crediário. Negativo = deve. Zero = "Quitado".
- Compra à vista (Dinheiro, Pix, Cartão Crédito, Cartão Débito) conta
  como recebida. Compra no crediário aumenta a dívida.
- Pagamento reduz a dívida. Não é nova venda. "Crediário" nunca é
  forma de pagamento.
- Pagou mais do que devia: avisa, pede confirmação e o excedente vira
  crédito, que abate a próxima compra no crediário.
- Nada é apagado: compras e pagamentos são desfeitos ("Desfazer") e
  ficam riscados no histórico. Clientes são arquivados, não excluídos.
  Arquivado entra no Total na rua e pode comprar e pagar normalmente.
- **Não existe limite de crediário.** Não há campo de limite, bloqueio
  nem confirmação extra por valor. Só há um aviso visual quando a
  dívida do cliente chega a **R$ 300,00 ou mais** ("Dívida muito alta"),
  na lista de clientes e na ficha. O aviso não impede nada.
- Prazo do crediário: 30 dias a partir da compra, sem juros. Vencido
  só avisa, não bloqueia.
- Compra tem produto e quantidade. Preço digitado é só números, preço
  de 1 unidade; total = preço unitário x quantidade. Os 2 últimos
  dígitos são centavos (1990 = R$ 19,90).
- Compra mista: ex. total R$ 100, R$ 40 em dinheiro + R$ 60 no crediário.
- Nome duplicado não deixa salvar: mostra "cliente duplicado".
- Busca ignora acentos ("Joao" acha "João"). Lista com pendentes no topo.
- Sem controle de despesas. Sem campo e sem exibição de telefone.
- Não há exportar/importar backup nesta versão.

## Para colocar no ar (Adrian)

1. **Preencha o `config.js`** com a URL e a chave anon copiadas no
   passo 3 do `SUPABASE.md`. Nunca coloque a chave `service_role`.
   Depois, recarregue com Ctrl+F5.
2. **Publique em HTTPS** (GitHub Pages ou Netlify). O PWA só instala
   em HTTPS (o endereço `http://localhost` também serve para testar).
   Para testar no computador antes de publicar:
   `python3 -m http.server` dentro da pasta, e abra
   `http://localhost:8000`.
3. **Crie a conta no aplicativo** com o Gmail da Adna (botão
   "Criar conta" na tela de login). A confirmação de e-mail já está
   desligada no Supabase. Depois é só entrar com esse e-mail e senha.
4. **Instale como aplicativo:** no Android, no Chrome, toque em
   "Instalar aplicativo" / "Adicionar à tela inicial". No Windows 10,
   no Chrome ou Edge, clique no ícone de instalar na barra de endereço.
   Abre em tela cheia, sem barra de navegador, igual a um aplicativo.

Enquanto o `config.js` estiver sem preencher, o aplicativo mostra um
aviso e oferece o modo local ("Entrar sem nuvem, só neste aparelho"),
só para testar. Nesse modo os dados não sincronizam com o outro aparelho.

## Testes

```
node test_logic.js
```

Tem que aparecer `30 passaram, 0 falharam.` Os testes cobrem: preço
digitado, quantidade, compra mista, saldo, pagamento parcial, crédito,
estorno, histórico, prazo de 30 dias, aviso de saldo alto (R$ 300),
vendas do dia e dos últimos 30 dias, e Total na rua. Os testes usam
só nomes fictícios ("Cliente Teste 1").

## O que foi testado e o que NÃO foi testado

- **Testado:** a lógica, com `node test_logic.js` (30 testes passando).
  Verificado também que não sobrou nenhum campo, bloqueio ou
  confirmação de limite no código.
- **NÃO testado em navegador real:** layout, animações de papel
  recortado, efeito de vidro líquido, toque no gráfico no celular,
  instalação do PWA e a conexão real com o Supabase. Teste no Android
  e no Windows 10 antes de usar na loja, primeiro com clientes
  fictícios.
