// test_logic.js — testes da lógica do Adna Vendas
// Roda com: node test_logic.js
// Não usa nomes reais de clientes, só fictícios.

var L = require("./logic.js");

var passaram = 0;
var falharam = 0;

function testar(nome, condicao) {
  if (condicao) {
    passaram++;
    console.log("OK  " + nome);
  } else {
    falharam++;
    console.log("FALHOU  " + nome);
  }
}

function igual(a, b) { return a === b; }

// --- preço digitado: só números, 2 últimos dígitos são centavos ---
testar("1990 vira R$ 19,90 (1990 centavos)", igual(L.digitosParaCentavos("1990"), 1990));
testar("5000 vira R$ 50,00", igual(L.digitosParaCentavos("5000"), 5000));
testar("50 sem centavos vira 50 centavos, não R$ 50", igual(L.digitosParaCentavos("50"), 50));

// --- cliente duplicado e busca sem acento ---
var clientes = [{ id: "1", nome: "João Silva" }];
testar("'Joao Silva' é duplicado de 'João Silva'", L.nomeDuplicado(clientes, "Joao Silva", null));
testar("'Maria' não é duplicada", !L.nomeDuplicado(clientes, "Maria", null));
testar("buscar 'joao' acha 'João Silva'", L.buscarClientes(clientes, "joao", false).length === 1);
testar("cliente vazio nasce pendente, sem nome e sem campo de limite", (function () {
  var c = L.criarClienteVazio();
  return c.nome === "" && c.pendente === true && c.limiteCentavos === undefined;
})());

// --- compra com quantidade: preço de 1 unidade x quantidade ---
var compra = L.registrarCompra({
  clienteId: "1", produto: "Perfume Exemplo", quantidade: 2,
  precoDigitado: "5000", forma: "crediario", data: "2026-12-09",
});
testar("compra 2 x R$ 50,00 totaliza R$ 100,00", compra.ok && compra.compra.valorCentavos === 10000);
testar("compra à vista não aumenta a dívida", (function () {
  var vista = L.registrarCompra({
    clienteId: "1", produto: "Perfume Exemplo", quantidade: 1,
    precoDigitado: "5000", forma: "dinheiro", data: "2026-12-09",
  });
  return L.saldoCliente([vista.compra], "1") === 0;
})());

// --- compra mista: R$ 100 = R$ 40 à vista + R$ 60 no crediário ---
var mista = L.registrarCompra({
  clienteId: "1", produto: "Perfume Exemplo", quantidade: 1,
  precoDigitado: "10000", forma: "mista", valorAVistaDigitado: "4000",
  data: "2026-12-09",
});
testar("mista: R$ 40 à vista e R$ 60 no crediário",
  mista.ok && mista.compra.valorAVistaCentavos === 4000 && mista.compra.valorCrediarioCentavos === 6000);
testar("mista aumenta a dívida só em R$ 60",
  L.saldoCliente([mista.compra], "1") === -6000);

// --- saldo, pagamento parcial e crédito ---
var lancamentos = [compra.compra]; // deve R$ 100,00
var pag10 = L.registrarPagamento({
  clienteId: "1", valorDigitado: "1000", forma: "pix", data: "2026-12-09",
});
lancamentos.push(pag10.pagamento);
testar("pagou R$ 10 de R$ 100: deve R$ 90", L.quantoDeve(lancamentos, "1") === 9000);
testar("resumo: pago R$ 10, falta R$ 90, não quitou", (function () {
  var r = L.resumoCliente(lancamentos, clientes[0]);
  return r.pagoCentavos === 1000 && r.deveCentavos === 9000 && r.quitado === false;
})());

var pagMais = L.registrarPagamento({
  clienteId: "1", valorDigitado: "11000", forma: "dinheiro", data: "2026-12-09",
});
var comCredito = [compra.compra, pagMais.pagamento];
testar("pagou R$ 110 de uma dívida de R$ 100: fica crédito de R$ 10",
  L.saldoCliente(comCredito, "1") === 1000);
testar("crédito abate a próxima compra no crediário", (function () {
  var nova = L.registrarCompra({
    clienteId: "1", produto: "Perfume Exemplo", quantidade: 1,
    precoDigitado: "1000", forma: "crediario", data: "2026-12-09",
  });
  return L.saldoCliente(comCredito.concat([nova.compra]), "1") === 0;
})());

// --- estorno recalcula os saldos e volta "ainda não houve pagamento" ---
var soPagamento = [pag10.pagamento];
L.estornar(soPagamento[0]);
testar("estorno tira o pagamento do saldo", L.saldoCliente(soPagamento, "1") === 0);
testar("único pagamento estornado: sem último pagamento",
  L.ultimoPagamento(soPagamento, "1") === null);
testar("histórico recalcula ignorando linha estornada", (function () {
  var linhas = [compra.compra, pag10.pagamento];
  var hist = L.historicoComSaldo(linhas, "1");
  // compra: -10000; pagamento estornado: saldo continua -10000
  return hist[0].saldoDepoisCentavos === -10000 && hist[1].saldoDepoisCentavos === -10000;
})());
testar("histórico é do mais antigo para o mais recente", (function () {
  var velha = L.registrarCompra({
    clienteId: "1", produto: "A", quantidade: 1, precoDigitado: "1000",
    forma: "crediario", data: "2026-12-01",
  });
  var hist = L.historicoComSaldo([compra.compra, velha.compra], "1");
  return hist[0].linha.data === "2026-12-01";
})());

// --- prazo de 30 dias e aviso de saldo alto (R$ 300, sem limite) ---
testar("vencimento é 30 dias depois da compra",
  L.vencimentoCompra(compra.compra) === "2027-01-08");
testar("compra de 2026-11-01 está vencida em 2026-12-09", (function () {
  var antiga = L.registrarCompra({
    clienteId: "1", produto: "A", quantidade: 1, precoDigitado: "1000",
    forma: "crediario", data: "2026-11-01",
  });
  return L.compraVencida(antiga.compra, "2026-12-09") === true;
})());
testar("saldo alto: dívida de R$ 100 não é saldo alto", (function () {
  var aviso = L.avisoSaldoAlto([compra.compra], clientes[0]);
  return aviso.alto === false && aviso.dividaCentavos === 10000;
})());
testar("saldo alto: dívida de exatamente R$ 300 é saldo alto", (function () {
  var grande = L.registrarCompra({
    clienteId: "1", produto: "A", quantidade: 1, precoDigitado: "30000",
    forma: "crediario", data: "2026-12-09",
  });
  var aviso = L.avisoSaldoAlto([grande.compra], clientes[0]);
  return aviso.alto === true && aviso.dividaCentavos === 30000;
})());
testar("saldo alto: dívida de R$ 350 é saldo alto", (function () {
  var extra = L.registrarCompra({
    clienteId: "1", produto: "A", quantidade: 1, precoDigitado: "25000",
    forma: "crediario", data: "2026-12-09",
  });
  var aviso = L.avisoSaldoAlto([compra.compra, extra.compra], clientes[0]);
  return aviso.alto === true && aviso.dividaCentavos === 35000;
})());
testar("saldo alto: quem tem crédito não tem dívida, não é saldo alto", (function () {
  var aviso = L.avisoSaldoAlto(comCredito, clientes[0]);
  return aviso.alto === false && aviso.dividaCentavos === 0;
})());

// --- vendas e total na rua ---
testar("vendas de hoje somam à vista e crediário", (function () {
  var vista = L.registrarCompra({
    clienteId: "1", produto: "A", quantidade: 1, precoDigitado: "5000",
    forma: "dinheiro", data: "2026-12-09",
  });
  return L.vendasNoDia([compra.compra, vista.compra], "2026-12-09") === 15000;
})());
testar("venda estornada sai das vendas do dia",
  L.vendasNoDia([compra.compra], "2026-12-09") === 10000 &&
  (function () { var c = Object.assign({}, compra.compra, { estornado: true }); return L.vendasNoDia([c], "2026-12-09") === 0; })());
testar("venda de ontem não entra em vendas de hoje",
  L.vendasNoDia([compra.compra], "2026-12-08") === 0);
testar("total na rua soma só dívidas (R$ 100)", (function () {
  var outro = { id: "2", nome: "Cliente Teste 2" };
  var pag = L.registrarPagamento({
    clienteId: "2", valorDigitado: "5000", forma: "pix", data: "2026-12-09",
  });
  // cliente 2 tem crédito de R$ 50: não desconta do total na rua
  return L.totalNaRua([clientes[0], outro], [compra.compra, pag.pagamento]) === 10000;
})());
testar("série de 30 dias tem 30 dias e soma o dia certo", (function () {
  var serie = L.serieUltimos30Dias([compra.compra], "2026-12-09");
  return serie.length === 30 && serie[29].data === "2026-12-09" && serie[29].vendasCentavos === 10000;
})());

// --- excluir cliente apaga tudo, mesmo com dívida ---
testar("excluir cliente apaga o cliente e os lançamentos dele", (function () {
  var c2 = { id: "2", nome: "Cliente Teste 2" };
  var res = L.excluirCliente([clientes[0], c2], [compra.compra, pag10.pagamento], "1");
  return res.clientes.length === 1 && res.clientes[0].id === "2" && res.lancamentos.length === 0;
})());
testar("excluir cliente com dívida tira a dívida do Total na rua", (function () {
  var res = L.excluirCliente([clientes[0]], [compra.compra], "1");
  return L.totalNaRua(res.clientes, res.lancamentos) === 0;
})());
testar("excluir um cliente não apaga o outro", (function () {
  var c2 = { id: "2", nome: "Cliente Teste 2" };
  var compra2 = L.registrarCompra({
    clienteId: "2", produto: "A", quantidade: 1, precoDigitado: "5000",
    forma: "crediario", data: "2026-12-09",
  });
  var res = L.excluirCliente([clientes[0], c2], [compra.compra, compra2.compra], "1");
  return res.clientes.length === 1 && res.lancamentos.length === 1 && res.lancamentos[0].clienteId === "2";
})());

console.log("\n" + passaram + " passaram, " + falharam + " falharam.");
if (falharam > 0) process.exit(1);
