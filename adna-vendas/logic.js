// logic.js — Adna Vendas
// Regras de negócio, sem nenhuma tela aqui dentro.
// Este arquivo pode rodar no navegador e no Node (node test_logic.js).
// Valores sempre em centavos (números inteiros): R$ 19,90 = 1990.
// Nada é apagado: estorno só marca a linha como estornada.
//
// Decisões travadas com o Adrian em 2026-12-09:
// - 1 conta só, por enquanto. Prazo do crediário: 30 dias a partir da
//   compra, sem juros. Venceu, só avisa, não bloqueia.
// - NÃO existe limite de crediário. Nenhum campo de limite, nenhum
//   bloqueio e nenhuma confirmação extra por valor. Só um aviso
//   visual quando a dívida do cliente chega a R$ 300,00 ou mais:
//   "dívida muito alta". O aviso não impede nada.
// - Preço: só números, os 2 últimos dígitos são os centavos
//   (1990 = R$ 19,90). Preço digitado é o de 1 unidade;
//   total = preço unitário x quantidade.
// - Pagamento parcial de qualquer valor maior que zero.
// - Pagamento maior que a dívida vira crédito (saldo positivo) e abate
//   sozinho a próxima compra no crediário.
// - Saldo = pagamentos - compras no crediário. Negativo = deve.
//   Zero = "Quitado". Saldo depois de cada linha é recalculado
//   ignorando as linhas estornadas.
// - Vendas de hoje e dos últimos 30 dias somam à vista e crediário,
//   excluem estornadas. Compra mista conta pelo valor total.
//   Venda com data passada conta no dia da venda, não no dia do lançamento.
// - Total na rua soma só as dívidas (clientes com saldo negativo).
// - Histórico da ficha: do mais antigo para o mais recente.
// - Nome duplicado não deixa salvar: mostra "cliente duplicado".
// - Busca por nome ignora acentos: "Joao" acha "João".
// - Cliente arquivado entra no Total na rua e pode receber compra,
//   pagamento e demais ações normalmente.
// - Decisão nova com o Adrian em 2026-12-10: excluir cliente apaga
//   TUDO, cliente + todas as compras e pagamentos dele, mesmo com
//   dívida. A dívida some do Total na rua. Não dá para desfazer.
//   Por isso a exclusão sempre pede confirmação antes.

(function (global) {
  "use strict";

  var AVISO_SALDO_ALTO_CENTAVOS = 30000; // R$ 300,00 — só aviso, não é limite
  var PRAZO_CREDIARIO_DIAS = 30;

  // ---------- texto e datas ----------

  // Tira acento, deixa minúsculo e tira espaços das pontas.
  // Serve para a busca e para comparar nomes duplicados.
  function normalizarTexto(texto) {
    return String(texto || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  // "2026-12-09" -> data. Usa UTC para o dia não mudar com fuso horário.
  function dataDeTexto(texto) {
    var partes = String(texto).split("-");
    return new Date(Date.UTC(+partes[0], +partes[1] - 1, +partes[2]));
  }

  function textoDeData(data) {
    return data.toISOString().slice(0, 10);
  }

  function hojeTexto() {
    return textoDeData(new Date());
  }

  function somarDias(textoData, dias) {
    var data = dataDeTexto(textoData);
    data.setUTCDate(data.getUTCDate() + dias);
    return textoDeData(data);
  }

  // ---------- dinheiro ----------

  // Só números digitados: "1990" vira 1990 centavos (R$ 19,90).
  function digitosParaCentavos(digitos) {
    var soNumeros = String(digitos == null ? "" : digitos).replace(/\D/g, "");
    if (!soNumeros) return 0;
    return parseInt(soNumeros, 10);
  }

  function formatarReais(centavos) {
    return (centavos / 100).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }

  // ---------- clientes ----------

  function novoId() {
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  // Cadastro novo cria um cliente vazio, pendente de completar.
  // Não inventa nome nenhum.
  function criarClienteVazio() {
    return {
      id: novoId(),
      nome: "",
      observacao: "",
      arquivado: false,
      pendente: true,
      criadoEm: hojeTexto(),
    };
  }

  // true se já existe outro cliente com o mesmo nome (ignora acento
  // e maiúscula/minúscula). Nome vazio não conta como duplicado.
  function nomeDuplicado(clientes, nome, ignorarId) {
    var alvo = normalizarTexto(nome);
    if (!alvo) return false;
    return clientes.some(function (c) {
      return c.id !== ignorarId && normalizarTexto(c.nome) === alvo;
    });
  }

  // Busca por parte do nome, ignorando acentos.
  function buscarClientes(clientes, termo, mostrarArquivados) {
    var busca = normalizarTexto(termo);
    return clientes.filter(function (c) {
      if (c.arquivado && !mostrarArquivados) return false;
      if (!busca) return true;
      return normalizarTexto(c.nome).indexOf(busca) !== -1;
    });
  }

  // ---------- lançamentos (compras e pagamentos) ----------
  //
  // Compra: { tipo: "compra", produto, quantidade, precoUnitarioCentavos,
  //   valorCentavos (total), forma, valorAVistaCentavos,
  //   valorCrediarioCentavos, data, estornado }
  // Forma da compra: "dinheiro", "pix", "cartao_credito",
  //   "cartao_debito", "crediario" ou "mista".
  // Compra mista: valorAVistaCentavos + valorCrediarioCentavos = total.
  // Pagamento: { tipo: "pagamento", valorCentavos, forma, data, estornado }
  // Forma do pagamento: "dinheiro", "pix", "cartao_credito" ou
  //   "cartao_debito". "crediario" nunca é forma de pagamento.

  function linhasDoCliente(lancamentos, clienteId) {
    return lancamentos.filter(function (l) { return l.clienteId === clienteId; });
  }

  function linhasValidas(lancamentos) {
    return lancamentos.filter(function (l) { return !l.estornado; });
  }

  // Parte da compra que vai para o crediário (aumenta a dívida).
  function parteCrediario(compra) {
    if (compra.forma === "crediario") return compra.valorCentavos;
    if (compra.forma === "mista") return compra.valorCrediarioCentavos || 0;
    return 0;
  }

  // Registra uma compra. Devolve { ok: true, compra } ou
  // { ok: false, erro: "..." }. Não salva nada sozinha: quem chama
  // é que guarda a compra na lista (app.js faz isso).
  function registrarCompra(dados) {
    var quantidade = Math.floor(dados.quantidade || 0);
    var preco = digitosParaCentavos(dados.precoDigitado);
    if (!dados.produto || !String(dados.produto).trim()) {
      return { ok: false, erro: "Escreva o nome do produto." };
    }
    if (quantidade < 1) {
      return { ok: false, erro: "A quantidade precisa ser 1 ou mais." };
    }
    if (preco <= 0) {
      return { ok: false, erro: "O preço precisa ser maior que zero." };
    }
    var total = preco * quantidade;
    var compra = {
      id: novoId(),
      clienteId: dados.clienteId,
      tipo: "compra",
      produto: String(dados.produto).trim(),
      quantidade: quantidade,
      precoUnitarioCentavos: preco,
      valorCentavos: total,
      forma: dados.forma,
      valorAVistaCentavos: 0,
      valorCrediarioCentavos: 0,
      data: dados.data || hojeTexto(),
      dataRegistro: hojeTexto(),
      estornado: false,
    };
    if (dados.forma === "mista") {
      var aVista = digitosParaCentavos(dados.valorAVistaDigitado);
      if (aVista < 0 || aVista > total) {
        return { ok: false, erro: "O valor à vista não pode passar do total." };
      }
      compra.valorAVistaCentavos = aVista;
      compra.valorCrediarioCentavos = total - aVista;
    } else if (dados.forma === "crediario") {
      compra.valorCrediarioCentavos = total;
    } else {
      compra.valorAVistaCentavos = total;
    }
    return { ok: true, compra: compra };
  }

  // Registra um pagamento. Pagamento parcial é permitido:
  // qualquer valor maior que zero.
  function registrarPagamento(dados) {
    var valor = digitosParaCentavos(dados.valorDigitado);
    if (valor <= 0) {
      return { ok: false, erro: "O valor precisa ser maior que zero." };
    }
    if (dados.forma === "crediario") {
      return { ok: false, erro: "Crediário não é forma de pagamento." };
    }
    return {
      ok: true,
      pagamento: {
        id: novoId(),
        clienteId: dados.clienteId,
        tipo: "pagamento",
        valorCentavos: valor,
        forma: dados.forma,
        data: dados.data || hojeTexto(),
        dataRegistro: hojeTexto(),
        estornado: false,
      },
    };
  }

  // Estorno: só marca como estornado. A linha continua no histórico.
  function estornar(lancamento) {
    lancamento.estornado = true;
    return lancamento;
  }

  // Excluir cliente: apaga o cliente E todos os lançamentos dele
  // (compras e pagamentos), mesmo com dívida. Não dá para desfazer.
  // Devolve listas novas, sem o cliente e sem os lançamentos dele.
  function excluirCliente(clientes, lancamentos, clienteId) {
    return {
      clientes: clientes.filter(function (c) { return c.id !== clienteId; }),
      lancamentos: lancamentos.filter(function (l) { return l.clienteId !== clienteId; }),
    };
  }

  // ---------- saldo ----------

  // Saldo em centavos: pagamentos - compras no crediário.
  // Negativo = o cliente deve. Positivo = crédito do cliente.
  // Zero = quitado. Linhas estornadas não entram.
  function saldoCliente(lancamentos, clienteId) {
    var saldo = 0;
    linhasDoCliente(lancamentos, clienteId).forEach(function (l) {
      if (l.estornado) return;
      if (l.tipo === "pagamento") saldo += l.valorCentavos;
      if (l.tipo === "compra") saldo -= parteCrediario(l);
    });
    return saldo;
  }

  // Quanto o cliente deve (0 se quitou ou se tem crédito).
  function quantoDeve(lancamentos, clienteId) {
    return Math.max(0, -saldoCliente(lancamentos, clienteId));
  }

  // Quanto já foi pago (soma dos pagamentos, sem os estornados).
  function quantoFoiPago(lancamentos, clienteId) {
    var pago = 0;
    linhasDoCliente(lancamentos, clienteId).forEach(function (l) {
      if (!l.estornado && l.tipo === "pagamento") pago += l.valorCentavos;
    });
    return pago;
  }

  // Resumo da ficha: o que deve, o que foi pago, o que falta e se quitou.
  function resumoCliente(lancamentos, cliente) {
    var saldo = saldoCliente(lancamentos, cliente.id);
    return {
      saldoCentavos: saldo,
      deveCentavos: Math.max(0, -saldo),
      creditoCentavos: Math.max(0, saldo),
      pagoCentavos: quantoFoiPago(lancamentos, cliente.id),
      quitado: saldo >= 0,
      textoSaldo: saldo === 0 ? "Quitado" : formatarReais(saldo),
    };
  }

  // Data do último pagamento (sem os estornados) ou null.
  // Se o único pagamento for estornado, volta a não haver pagamento.
  function ultimoPagamento(lancamentos, clienteId) {
    var datas = linhasDoCliente(lancamentos, clienteId)
      .filter(function (l) { return !l.estornado && l.tipo === "pagamento"; })
      .map(function (l) { return l.data; })
      .sort();
    return datas.length ? datas[datas.length - 1] : null;
  }

  // Histórico do mais antigo para o mais recente, com o saldo depois
  // de cada linha, recalculado ignorando as linhas estornadas.
  function historicoComSaldo(lancamentos, clienteId) {
    var linhas = linhasDoCliente(lancamentos, clienteId).slice().sort(function (a, b) {
      if (a.data !== b.data) return a.data < b.data ? -1 : 1;
      return a.dataRegistro < b.dataRegistro ? -1 : 1;
    });
    var saldo = 0;
    return linhas.map(function (l) {
      if (!l.estornado) {
        if (l.tipo === "pagamento") saldo += l.valorCentavos;
        if (l.tipo === "compra") saldo -= parteCrediario(l);
      }
      return { linha: l, saldoDepoisCentavos: saldo };
    });
  }

  // ---------- prazo do crediário e aviso de saldo alto ----------

  function vencimentoCompra(compra) {
    return somarDias(compra.data, PRAZO_CREDIARIO_DIAS);
  }

  function compraVencida(compra, dataReferencia) {
    if (compra.tipo !== "compra" || compra.estornado) return false;
    if (parteCrediario(compra) <= 0) return false;
    return vencimentoCompra(compra) < (dataReferencia || hojeTexto());
  }

  // Aviso de saldo alto: quando a dívida do cliente está em
  // R$ 300,00 ou mais, devolve um aviso para mostrar na ficha e
  // na lista. É SÓ um aviso visual: não bloqueia, não impede nada
  // e não pede confirmação extra. Não existe limite de crediário.
  function avisoSaldoAlto(lancamentos, cliente) {
    var divida = quantoDeve(lancamentos, cliente.id);
    if (divida >= AVISO_SALDO_ALTO_CENTAVOS) {
      return {
        alto: true,
        dividaCentavos: divida,
        mensagem: "Dívida muito alta: " + formatarReais(divida) + ".",
      };
    }
    return { alto: false, dividaCentavos: divida };
  }

  // ---------- totais da tela Início ----------

  // Total na rua: soma só as dívidas. Cliente arquivado entra.
  // Crédito de quem pagou a mais não desconta do total.
  function totalNaRua(clientes, lancamentos) {
    var total = 0;
    clientes.forEach(function (c) {
      total += quantoDeve(lancamentos, c.id);
    });
    return total;
  }

  // Vendas de um dia: à vista + crediário, sem as estornadas.
  // Compra mista conta pelo valor total. Conta no dia da venda.
  function vendasNoDia(lancamentos, dataTexto) {
    var total = 0;
    lancamentos.forEach(function (l) {
      if (l.tipo === "compra" && !l.estornado && l.data === dataTexto) {
        total += l.valorCentavos;
      }
    });
    return total;
  }

  // Vendas dos últimos 30 dias, incluindo hoje.
  function vendasUltimos30Dias(lancamentos, dataReferencia) {
    var fim = dataReferencia || hojeTexto();
    var inicio = somarDias(fim, -29);
    var total = 0;
    lancamentos.forEach(function (l) {
      if (l.tipo === "compra" && !l.estornado && l.data >= inicio && l.data <= fim) {
        total += l.valorCentavos;
      }
    });
    return total;
  }

  // Série de 30 dias para o gráfico, com zero nos dias sem venda.
  function serieUltimos30Dias(lancamentos, dataReferencia) {
    var fim = dataReferencia || hojeTexto();
    var serie = [];
    for (var i = 29; i >= 0; i--) {
      var dia = somarDias(fim, -i);
      serie.push({ data: dia, vendasCentavos: vendasNoDia(lancamentos, dia) });
    }
    return serie;
  }

  var API = {
    AVISO_SALDO_ALTO_CENTAVOS: AVISO_SALDO_ALTO_CENTAVOS,
    PRAZO_CREDIARIO_DIAS: PRAZO_CREDIARIO_DIAS,
    normalizarTexto: normalizarTexto,
    hojeTexto: hojeTexto,
    somarDias: somarDias,
    digitosParaCentavos: digitosParaCentavos,
    formatarReais: formatarReais,
    criarClienteVazio: criarClienteVazio,
    nomeDuplicado: nomeDuplicado,
    buscarClientes: buscarClientes,
    registrarCompra: registrarCompra,
    registrarPagamento: registrarPagamento,
    estornar: estornar,
    excluirCliente: excluirCliente,
    parteCrediario: parteCrediario,
    saldoCliente: saldoCliente,
    quantoDeve: quantoDeve,
    quantoFoiPago: quantoFoiPago,
    resumoCliente: resumoCliente,
    ultimoPagamento: ultimoPagamento,
    historicoComSaldo: historicoComSaldo,
    vencimentoCompra: vencimentoCompra,
    compraVencida: compraVencida,
    avisoSaldoAlto: avisoSaldoAlto,
    totalNaRua: totalNaRua,
    vendasNoDia: vendasNoDia,
    vendasUltimos30Dias: vendasUltimos30Dias,
    serieUltimos30Dias: serieUltimos30Dias,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  } else {
    global.AdnaLogica = API;
  }
})(typeof window !== "undefined" ? window : globalThis);
