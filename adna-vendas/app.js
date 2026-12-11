// app.js — Adna Vendas
// Telas do aplicativo. As regras de negócio ficam no logic.js.
// Comentários em português, para o Adrian conseguir acompanhar.
//
// COMO OS DADOS ANDAM:
//   1. Tudo fica primeiro no localStorage deste aparelho.
//   2. Depois de ~0,4 s, vai para o Supabase (tabela "dados").
//   3. Ao entrar, o aplicativo baixa os dados da nuvem.
//   4. Se os dois aparelhos mudarem ao mesmo tempo, vale a
//      última gravação. Sem internet, funciona local e sincroniza
//      quando a conexão voltar.
//
// NÃO existe limite de crediário neste aplicativo. Só existe um
// aviso visual quando a dívida do cliente chega a R$ 300,00 ou
// mais ("Dívida muito alta"). O aviso não bloqueia nada.

(function () {
  "use strict";

  var L = window.AdnaLogica;
  var CFG = window.ADNA_CONFIG || {};
  var CHAVE_DADOS = "adna_vendas_dados_v1";
  var CHAVE_SESSAO = "adna_vendas_sessao_v1";

  // ---------- pequenas ajudas ----------

  function $(id) { return document.getElementById(id); }

  function formatarDataBR(iso) {
    if (!iso) return "";
    var p = iso.split("-");
    return p[2] + "/" + p[1] + "/" + p[0];
  }

  function nomeDaForma(forma) {
    var nomes = {
      dinheiro: "Dinheiro",
      pix: "Pix",
      cartao_credito: "Cartão Crédito",
      cartao_debito: "Cartão Débito",
      crediario: "Crediário",
      mista: "Mista (à vista + crediário)",
    };
    return nomes[forma] || forma;
  }

  // Classe do saldo na tela: devendo (vinho), crédito (turquesa) ou quitado (verde).
  function classeDoSaldo(saldoCentavos) {
    if (saldoCentavos < 0) return "devendo";
    if (saldoCentavos > 0) return "credito";
    return "quitado";
  }

  function textoDoSaldo(saldoCentavos) {
    if (saldoCentavos === 0) return "Quitado";
    return L.formatarReais(saldoCentavos);
  }

  function supabaseConfigurado() {
    return CFG.SUPABASE_URL && CFG.SUPABASE_URL.indexOf("COLOQUE_AQUI") === -1 &&
      CFG.SUPABASE_ANON_KEY && CFG.SUPABASE_ANON_KEY.indexOf("COLOQUE_AQUI") === -1;
  }

  // ---------- estado ----------

  var dados = { clientes: [], lancamentos: [] };
  var sessao = null; // { access_token, user_id, email, local }
  var telaAtual = "login";
  var origem = "clientes"; // de onde veio o assistente de compra/pagamento
  var fichaClienteId = null;
  var compra = null;    // estado do assistente de nova compra
  var pagamento = null; // estado do assistente de pagamento

  // ---------- salvar local + nuvem (com debounce de ~0,4 s) ----------

  var timerSincronizar = null;

  function salvarDados() {
    try {
      localStorage.setItem(CHAVE_DADOS, JSON.stringify(dados));
    } catch (e) { /* sem espaço no aparelho: segue só na memória */ }
    setStatus("Salvo neste aparelho");
    if (!sessao || sessao.local || !supabaseConfigurado()) return;
    setStatus("Sincronizando…");
    clearTimeout(timerSincronizar);
    timerSincronizar = setTimeout(enviarParaNuvem, 400);
  }

  function carregarLocal() {
    try {
      var texto = localStorage.getItem(CHAVE_DADOS);
      if (texto) {
        var lido = JSON.parse(texto);
        if (lido && Array.isArray(lido.clientes)) dados = lido;
      }
    } catch (e) { dados = { clientes: [], lancamentos: [] }; }
    if (!Array.isArray(dados.lancamentos)) dados.lancamentos = [];
  }

  // Na v5 a barrinha de status foi removida: o aplicativo salva
  // quieto, sem mostrar "Sem conexão". Esta função fica só por
  // segurança e não faz nada se o elemento não existir.
  function setStatus(texto) {
    var el = $("status-sincronizacao");
    if (el) el.textContent = texto;
  }

  // ---------- Supabase (só com fetch, sem biblioteca externa) ----------

  function cabecalhosSupabase(token) {
    var h = {
      "apikey": CFG.SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
    };
    if (token) h["Authorization"] = "Bearer " + token;
    return h;
  }

  // Traduz o erro do Supabase para português simples.
  // O Supabase devolve em inglês ("Invalid login credentials",
  // "Email not confirmed"...). A Adna precisa ler em português.
  function traduzirErroAuth(json) {
    var codigo = json.error_code || json.error || "";
    var msg = json.msg || json.message || json.error_description || "";
    if (codigo === "invalid_credentials" || msg.indexOf("Invalid login") !== -1) {
      return "E-mail ou senha errados. Confira e tente de novo.";
    }
    if (msg.indexOf("Email not confirmed") !== -1 || msg.indexOf("not confirmed") !== -1) {
      return "Essa conta ainda não foi confirmada. No Supabase, em Authentication > Entrar / Provedores > Email, desligue a confirmação de e-mail e crie a conta de novo.";
    }
    if (codigo === "user_already_exists" || msg.indexOf("already registered") !== -1 || msg.indexOf("already exists") !== -1) {
      return "Essa conta já existe. Volte para a aba Entrar e entre com a senha dela.";
    }
    if (msg.indexOf("Password") !== -1 && msg.indexOf("6") !== -1) {
      return "A senha precisa ter 6 letras ou mais.";
    }
    if (msg.indexOf("valid email") !== -1 || msg.indexOf("Unable to validate email") !== -1) {
      return "Esse e-mail não parece válido. Confira e tente de novo.";
    }
    if (msg) return msg;
    return "Não consegui entrar. Confira e-mail e senha e tente de novo.";
  }

  function chamarAuth(caminho, corpo) {
    return fetch(CFG.SUPABASE_URL + "/auth/v1/" + caminho, {
      method: "POST",
      headers: cabecalhosSupabase(null),
      body: JSON.stringify(corpo),
    }).then(function (resposta) {
      return resposta.json().then(function (json) {
        if (!resposta.ok) throw new Error(traduzirErroAuth(json));
        return json;
      });
    }).catch(function (erro) {
      // Sem internet o fetch falha antes de chegar no Supabase.
      if (erro instanceof TypeError) throw new Error("Sem internet. Confira a conexão e tente de novo.");
      throw erro;
    });
  }

  function enviarParaNuvem() {
    if (!sessao || sessao.local) return Promise.resolve();
    return fetch(CFG.SUPABASE_URL + "/rest/v1/dados", {
      method: "POST",
      headers: Object.assign(cabecalhosSupabase(sessao.access_token), {
        "Prefer": "return=minimal,resolution=merge-duplicates",
      }),
      body: JSON.stringify({
        user_id: sessao.user_id,
        conteudo: dados,
        atualizado_em: new Date().toISOString(),
      }),
    }).then(function (resposta) {
      if (!resposta.ok) throw new Error("falha ao enviar");
      setStatus("Salvo");
    }).catch(function () {
      setStatus("Salvo");
    });
  }

  function carregarDaNuvem() {
    if (!sessao || sessao.local || !supabaseConfigurado()) return Promise.resolve();
    setStatus("Carregando da nuvem…");
    return fetch(
      CFG.SUPABASE_URL + "/rest/v1/dados?select=conteudo,atualizado_em&user_id=eq." + sessao.user_id,
      { headers: cabecalhosSupabase(sessao.access_token) }
    ).then(function (resposta) { return resposta.json(); })
      .then(function (linhas) {
        if (linhas && linhas.length && linhas[0].conteudo && Array.isArray(linhas[0].conteudo.clientes)) {
          // Vale a última gravação: ao entrar, a nuvem manda.
          dados = linhas[0].conteudo;
          try { localStorage.setItem(CHAVE_DADOS, JSON.stringify(dados)); } catch (e) {}
        } else {
          // Nuvem vazia: sobe o que já existe neste aparelho.
          return enviarParaNuvem();
        }
        setStatus("Salvo");
      })
      .catch(function () {
        setStatus("Salvo");
      });
  }

  // ---------- login ----------

  function guardarSessao(novaSessao) {
    sessao = novaSessao;
    try { localStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao)); } catch (e) {}
  }

  function entrarNoApp() {
    document.body.classList.add("logado");
    mostrarTela("inicio");
  }

  // ---------- login: duas abas bem separadas ----------

  // Troca entre a aba Entrar e a aba Criar conta.
  // Criar conta é outra aba, só para a primeira vez.
  function mostrarAbaLogin(qual) {
    var entrar = qual === "entrar";
    $("aba-entrar").classList.toggle("ativa", entrar);
    $("aba-criar").classList.toggle("ativa", !entrar);
    $("aba-entrar").setAttribute("aria-selected", entrar ? "true" : "false");
    $("aba-criar").setAttribute("aria-selected", entrar ? "false" : "true");
    $("painel-entrar").hidden = !entrar;
    $("painel-criar").hidden = entrar;
    esconderErroLogin();
    $("criar-erro").hidden = true;
    if (entrar) $("login-email").focus();
    else $("criar-email").focus();
  }

  function mostrarErroLogin(texto) {
    var el = $("login-erro");
    el.textContent = texto;
    el.hidden = false;
  }

  function esconderErroLogin() {
    $("login-erro").hidden = true;
    $("login-sucesso").hidden = true;
  }

  function mostrarErroCriar(texto) {
    var el = $("criar-erro");
    el.textContent = texto;
    el.hidden = false;
  }

  function fazerLogin() {
    var email = $("login-email").value.trim();
    var senha = $("login-senha").value;
    if (!email || !senha) { mostrarErroLogin("Digite o e-mail e a senha."); return; }
    if (!supabaseConfigurado()) {
      mostrarErroLogin("O Supabase ainda não foi configurado. Preencha o config.js ou use o modo local.");
      return;
    }
    var botao = $("botao-entrar");
    botao.disabled = true;
    botao.textContent = "Entrando…";
    esconderErroLogin();
    setStatus("Entrando…");
    chamarAuth("token?grant_type=password", { email: email, password: senha })
      .then(function (json) {
        if (!json.access_token || !json.user) throw new Error("Não consegui entrar. Confira e-mail e senha e tente de novo.");
        guardarSessao({ access_token: json.access_token, user_id: json.user.id, email: email });
        return carregarDaNuvem();
      })
      .then(entrarNoApp)
      .catch(function (erro) {
        mostrarErroLogin(erro.message);
        setStatus("Salvo");
      })
      .then(function () {
        botao.disabled = false;
        botao.textContent = "Entrar";
      });
  }

  function criarConta() {
    var email = $("criar-email").value.trim();
    var senha = $("criar-senha").value;
    var senha2 = $("criar-senha2").value;
    if (!email || senha.length < 6) {
      mostrarErroCriar("Para criar a conta, digite um e-mail e uma senha com 6 letras ou mais.");
      return;
    }
    if (senha !== senha2) {
      mostrarErroCriar("As duas senhas estão diferentes. Digite a mesma senha nos dois campos.");
      return;
    }
    if (!supabaseConfigurado()) {
      mostrarErroCriar("O Supabase ainda não foi configurado. Preencha o config.js primeiro.");
      return;
    }
    var botao = $("botao-criar-conta");
    botao.disabled = true;
    botao.textContent = "Criando conta…";
    $("criar-erro").hidden = true;
    chamarAuth("signup", { email: email, password: senha })
      .then(function () {
        // Conta criada: volta para a tela inicial de entrar.
        // Não entra direto: a Adna vê a aba Entrar de novo e
        // entra com o e-mail e a senha que acabou de criar.
        $("criar-senha").value = "";
        $("criar-senha2").value = "";
        $("login-email").value = email;
        $("login-senha").value = "";
        mostrarAbaLogin("entrar");
        var ok = $("login-sucesso");
        ok.textContent = "Conta criada! Agora digite a senha e toque em Entrar.";
        ok.hidden = false;
      })
      .catch(function (erro) { mostrarErroCriar(erro.message); })
      .then(function () {
        botao.disabled = false;
        botao.textContent = "Criar conta";
      });
  }

  function esqueciSenha() {
    var email = $("login-email").value.trim();
    if (!email) { mostrarErroLogin("Digite o e-mail no campo acima e toque em Esqueci a senha."); return; }
    if (!supabaseConfigurado()) {
      mostrarErroLogin("O Supabase ainda não foi configurado. Preencha o config.js primeiro.");
      return;
    }
    chamarAuth("recover", { email: email })
      .then(function () {
        esconderErroLogin();
        var ok = $("login-sucesso");
        ok.textContent = "Se o e-mail estiver certo, você vai receber um link para trocar a senha.";
        ok.hidden = false;
      })
      .catch(function (erro) { mostrarErroLogin(erro.message); });
  }

  function sairDaConta() {
    abrirModal("Sair desta conta?", "<p>Você vai precisar do e-mail e da senha para entrar de novo.</p>", [
      { texto: "Cancelar", classe: "secundario", acao: fecharModal },
      { texto: "Sair", classe: "", acao: function () {
        sessao = null;
        try { localStorage.removeItem(CHAVE_SESSAO); } catch (e) {}
        document.body.classList.remove("logado");
        fecharModal();
        mostrarTela("login");
      } },
    ]);
  }

  // ---------- telas ----------

  function mostrarTela(nome) {
    telaAtual = nome;
    document.querySelectorAll(".tela").forEach(function (t) { t.classList.remove("visivel"); });
    $("tela-" + nome).classList.add("visivel");
    $("menu-inicio").classList.toggle("ativo", nome === "inicio");
    $("menu-clientes").classList.toggle("ativo", nome === "clientes" || nome === "ficha");
    window.scrollTo(0, 0);
    if (nome === "inicio") renderInicio();
    if (nome === "clientes") renderClientes();
    if (nome === "ficha") renderFicha();
  }

  // ---------- tela Início ----------

  function renderInicio() {
    var hoje = L.hojeTexto();
    $("resumo-hoje-data").textContent = "Hoje: " + formatarDataBR(hoje);
    $("resumo-total-rua").textContent = L.formatarReais(L.totalNaRua(dados.clientes, dados.lancamentos));
    $("resumo-vendas-hoje").textContent = L.formatarReais(L.vendasNoDia(dados.lancamentos, hoje));
    $("resumo-vendas-30").textContent = L.formatarReais(L.vendasUltimos30Dias(dados.lancamentos, hoje));
    renderGrafico();
  }

  // ---------- gráfico de vendas (30 dias) ----------
  // Linha e área verde neon translúcidas. Sem vermelho em lugar nenhum.
  // Queda aparece como "▼ caiu" em cinza neutro.

  function renderGrafico() {
    var serie = L.serieUltimos30Dias(dados.lancamentos, L.hojeTexto());
    var svg = $("grafico");
    var LARG = 600, ALT = 240, PAD_E = 8, PAD_D = 8, PAD_C = 30, PAD_B = 26;
    var max = 0;
    serie.forEach(function (d) { if (d.vendasCentavos > max) max = d.vendasCentavos; });
    if (max === 0) max = 1;
    function x(i) { return PAD_E + (i * (LARG - PAD_E - PAD_D)) / 29; }
    function y(v) { return (ALT - PAD_B) - (v / max) * (ALT - PAD_C - PAD_B); }

    var pontos = serie.map(function (d, i) { return [x(i), y(d.vendasCentavos)]; });
    var linha = pontos.map(function (p, i) { return (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ");
    var area = linha + " L" + pontos[29][0].toFixed(1) + "," + (ALT - PAD_B) + " L" + pontos[0][0].toFixed(1) + "," + (ALT - PAD_B) + " Z";

    var html = "";
    // Linhas de fundo suaves
    [0.25, 0.5, 0.75].forEach(function (f) {
      var yy = PAD_C + f * (ALT - PAD_C - PAD_B);
      html += '<line x1="' + PAD_E + '" y1="' + yy + '" x2="' + (LARG - PAD_D) + '" y2="' + yy + '" stroke="#ecc9c4" stroke-width="1" opacity="0.6"/>';
    });
    // Faixa de destaque (some até o toque) e ponto destacado
    html += '<rect id="grafico-faixa" x="0" y="' + PAD_C + '" width="34" height="' + (ALT - PAD_C - PAD_B) + '" fill="#00e676" opacity="0" />';
    html += '<path d="' + area + '" fill="#00e676" opacity="0.18"/>';
    html += '<path d="' + linha + '" fill="none" stroke="#00b248" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
    serie.forEach(function (d, i) {
      if (d.vendasCentavos > 0) {
        html += '<circle cx="' + x(i) + '" cy="' + y(d.vendasCentavos) + '" r="4" fill="#00b248"/>';
      }
    });
    html += '<circle id="grafico-ponto" r="7" fill="#00b248" stroke="#ffffff" stroke-width="2" style="display:none"/>';
    html += '<rect id="grafico-toque" x="0" y="0" width="' + LARG + '" height="' + ALT + '" fill="transparent"/>';
    svg.innerHTML = html;

    var faixa = svg.querySelector("#grafico-faixa");
    var ponto = svg.querySelector("#grafico-ponto");
    var balao = $("balao-grafico");

    function mostrarDia(indice) {
      var d = serie[indice];
      faixa.setAttribute("x", x(indice) - 17);
      faixa.setAttribute("opacity", "0.25");
      ponto.setAttribute("cx", x(indice));
      ponto.setAttribute("cy", y(d.vendasCentavos));
      ponto.style.display = "";
      // Variação em relação ao dia anterior (sem percentual inventado)
      var variacao = "";
      if (indice > 0) {
        var anterior = serie[indice - 1].vendasCentavos;
        var dif = d.vendasCentavos - anterior;
        if (anterior === 0 && d.vendasCentavos > 0) variacao = "primeira venda";
        else if (dif > 0) variacao = "▲ subiu " + L.formatarReais(dif);
        else if (dif < 0) variacao = "▼ caiu " + L.formatarReais(-dif);
        else variacao = "igual ao dia anterior";
      }
      balao.innerHTML = "<strong>" + formatarDataBR(d.data) + "</strong><br>" +
        L.formatarReais(d.vendasCentavos) +
        (variacao ? '<br><span class="variacao">' + variacao + "</span>" : "");
      balao.style.display = "block";
      var areaEl = $("grafico-area");
      var px = (x(indice) / LARG) * areaEl.clientWidth;
      balao.style.left = Math.max(0, Math.min(px - 70, areaEl.clientWidth - 190)) + "px";
      balao.style.top = "0px";
    }

    function esconderDia() {
      faixa.setAttribute("opacity", "0");
      ponto.style.display = "none";
      balao.style.display = "none";
    }

    function indiceDoEvento(evento) {
      var ret = svg.getBoundingClientRect();
      var clientX = evento.touches ? evento.touches[0].clientX : evento.clientX;
      var rel = (clientX - ret.left) / ret.width;
      var indice = Math.round(rel * 29);
      return Math.max(0, Math.min(29, indice));
    }

    svg.querySelector("#grafico-toque").addEventListener("pointermove", function (e) { mostrarDia(indiceDoEvento(e)); });
    svg.querySelector("#grafico-toque").addEventListener("pointerdown", function (e) { mostrarDia(indiceDoEvento(e)); });
    svg.querySelector("#grafico-toque").addEventListener("pointerleave", esconderDia);
  }

  // ---------- tela Clientes ----------

  function clientePorId(id) {
    return dados.clientes.find(function (c) { return c.id === id; });
  }

  function ordenarClientes(lista) {
    return lista.slice().sort(function (a, b) {
      if (a.pendente !== b.pendente) return a.pendente ? -1 : 1;
      var na = L.normalizarTexto(a.nome), nb = L.normalizarTexto(b.nome);
      return na < nb ? -1 : na > nb ? 1 : 0;
    });
  }

  function renderClientes() {
    var termo = $("busca-cliente").value || "";
    var mostrarArquivados = $("mostrar-arquivados").checked;
    var filtrados = ordenarClientes(L.buscarClientes(dados.clientes, termo, mostrarArquivados));
    var lista = $("lista-clientes");
    lista.innerHTML = "";
    $("clientes-vazio").hidden = filtrados.length > 0;

    filtrados.forEach(function (cliente) {
      var resumo = L.resumoCliente(dados.lancamentos, cliente);
      var aviso = L.avisoSaldoAlto(dados.lancamentos, cliente);
      var vencido = resumo.deveCentavos > 0 && dados.lancamentos.some(function (l) {
        return l.clienteId === cliente.id && L.compraVencida(l, L.hojeTexto());
      });
      var li = document.createElement("li");
      li.className = "linha-cliente";
      var nomeExibir = cliente.nome || "Sem nome";
      var etiquetas = "";
      if (cliente.pendente) etiquetas += '<span class="etiqueta">Pendente</span>';
      if (cliente.arquivado) etiquetas += '<span class="etiqueta arquivado">Arquivado</span>';
      if (aviso.alto) etiquetas += '<span class="etiqueta saldo-alto">Dívida muito alta</span>';
      if (vencido) etiquetas += '<span class="etiqueta vencido">Vencido</span>';
      li.innerHTML =
        '<button type="button" class="nome-cliente">' + escapeHtml(nomeExibir) + etiquetas +
          (cliente.pendente ? "<small>Toque para completar o cadastro</small>" : "") +
        '</button>' +
        '<span class="saldo-linha ' + classeDoSaldo(resumo.saldoCentavos) + '">' +
          textoDoSaldo(resumo.saldoCentavos) + "</span>" +
        '<div class="menu-tres-pontos"><button type="button" aria-label="Opções do cliente">⋮</button>' +
          '<div class="opcoes">' +
            '<button type="button" data-acao="editar">Editar nome e informações</button>' +
            '<button type="button" data-acao="compra">Registrar compra</button>' +
            '<button type="button" data-acao="pagamento">Registrar pagamento</button>' +
            '<button type="button" data-acao="ficha">Ver ficha</button>' +
            '<button type="button" data-acao="arquivar">' + (cliente.arquivado ? "Desarquivar" : "Arquivar") + "</button>" +
            '<button type="button" data-acao="excluir">Excluir cliente</button>' +
          "</div></div>";
      li.querySelector(".nome-cliente").addEventListener("click", function () {
        if (cliente.pendente) abrirEdicaoCliente(cliente.id);
        else abrirFicha(cliente.id);
      });
      var menu = li.querySelector(".menu-tres-pontos");
      menu.querySelector("button").addEventListener("click", function (e) {
        e.stopPropagation();
        document.querySelectorAll(".menu-tres-pontos.aberto").forEach(function (m) {
          if (m !== menu) m.classList.remove("aberto");
        });
        menu.classList.toggle("aberto");
      });
      menu.querySelectorAll("[data-acao]").forEach(function (botao) {
        botao.addEventListener("click", function () {
          menu.classList.remove("aberto");
          var acao = botao.getAttribute("data-acao");
          if (acao === "editar") abrirEdicaoCliente(cliente.id);
          if (acao === "compra") abrirCompra(cliente.id);
          if (acao === "pagamento") abrirPagamento(cliente.id);
          if (acao === "ficha") abrirFicha(cliente.id);
          if (acao === "arquivar") {
            cliente.arquivado = !cliente.arquivado;
            salvarDados();
            renderClientes();
          }
          if (acao === "excluir") excluirClienteConfirmacao(cliente);
        });
      });
      lista.appendChild(li);
    });
  }

  function escapeHtml(texto) {
    return String(texto).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // Excluir cliente: apaga o cliente E todo o histórico dele
  // (compras e pagamentos), mesmo com dívida. A dívida some do
  // Total na rua. Não dá para desfazer, por isso sempre confirma.
  function excluirClienteConfirmacao(cliente) {
    var resumo = L.resumoCliente(dados.lancamentos, cliente);
    var deve = resumo.deveCentavos;
    var texto = "<p>Você vai excluir <strong>" + escapeHtml(cliente.nome || "este cliente") +
      "</strong> para sempre.</p>" +
      "<p>Vai apagar também todas as compras e pagamentos dele no histórico." +
      (deve > 0 ? " Ele deve <strong>" + L.formatarReais(deve) +
        "</strong> e essa dívida vai sumir do Total na rua." : " Ele não deve nada.") +
      "</p><p><strong>Não dá para desfazer.</strong> Tem certeza?</p>";
    abrirModal("Excluir cliente?", texto, [
      { texto: "Cancelar", classe: "secundario", acao: fecharModal },
      { texto: "Excluir", classe: "perigo", acao: function () {
        var resultado = L.excluirCliente(dados.clientes, dados.lancamentos, cliente.id);
        dados.clientes = resultado.clientes;
        dados.lancamentos = resultado.lancamentos;
        salvarDados();
        fecharModal();
        renderClientes();
      } },
    ]);
  }

  // ---------- ficha do cliente ----------

  function abrirFicha(clienteId) {
    fichaClienteId = clienteId;
    mostrarTela("ficha");
  }

  function renderFicha() {
    var cliente = clientePorId(fichaClienteId);
    if (!cliente) { mostrarTela("clientes"); return; }
    var resumo = L.resumoCliente(dados.lancamentos, cliente);
    var aviso = L.avisoSaldoAlto(dados.lancamentos, cliente);
    var ultimo = L.ultimoPagamento(dados.lancamentos, cliente.id);

    $("ficha-nome").textContent = cliente.nome || "Sem nome (pendente)";
    var observacaoEl = $("ficha-observacao");
    observacaoEl.textContent = cliente.observacao || "";
    observacaoEl.hidden = !cliente.observacao;
    var avisos = [];
    if (cliente.pendente) avisos.push("Cadastro pendente: complete o nome.");
    if (cliente.arquivado) avisos.push("Cliente arquivado. Ele continua podendo comprar e pagar normalmente.");
    $("ficha-avisos").textContent = avisos.join(" ");
    $("ficha-deve").textContent = L.formatarReais(resumo.deveCentavos);
    $("ficha-pago").textContent = L.formatarReais(resumo.pagoCentavos);
    $("ficha-falta").textContent = L.formatarReais(resumo.deveCentavos);
    var saldoEl = $("ficha-saldo");
    saldoEl.textContent = textoDoSaldo(resumo.saldoCentavos);
    saldoEl.className = "valor " + classeDoSaldo(resumo.saldoCentavos);
    $("ficha-ultimo-pagamento").textContent = ultimo ? formatarDataBR(ultimo) : "Ainda não houve pagamento";

    // Aviso de saldo alto: só visual, na ficha. Não bloqueia nada.
    var caixa = $("ficha-saldo-alto");
    if (aviso.alto) {
      caixa.hidden = false;
      caixa.innerHTML = "<strong>Atenção: a dívida está muito alta:</strong> " +
        L.formatarReais(aviso.dividaCentavos) + ". É só um aviso, não impede novas vendas.";
    } else {
      caixa.hidden = true;
    }

    var historico = L.historicoComSaldo(dados.lancamentos, cliente.id);
    var ul = $("ficha-historico");
    ul.innerHTML = "";
    $("ficha-historico-vazio").hidden = historico.length > 0;
    historico.forEach(function (item) {
      var l = item.linha;
      var li = document.createElement("li");
      if (l.estornado) li.className = "estornado";
      var descricao = "";
      var valor = l.valorCentavos;
      var classeValor = "devendo";
      if (l.tipo === "compra") {
        descricao = escapeHtml(l.produto) + " — " + l.quantidade + " un. × " + L.formatarReais(l.precoUnitarioCentavos);
        if (l.forma === "mista") {
          descricao += "<small>" + nomeDaForma("mista") + ": " + L.formatarReais(l.valorAVistaCentavos) +
            " à vista + " + L.formatarReais(l.valorCrediarioCentavos) + " no crediário</small>";
        } else {
          descricao += "<small>" + nomeDaForma(l.forma) + "</small>";
        }
        if (L.parteCrediario(l) === 0) classeValor = "credito";
      } else {
        descricao = "Pagamento<small>" + nomeDaForma(l.forma) + "</small>";
        classeValor = "credito";
      }
      descricao += "<small>Registrado em " + formatarDataBR(l.data) +
        " • Saldo depois: " + textoDoSaldo(item.saldoDepoisCentavos) + "</small>";
      if (l.estornado) descricao += "<small>Desfeito — não entra no saldo</small>";
      li.innerHTML = '<div class="descricao">' + descricao + "</div>" +
        '<span class="valor-linha ' + classeValor + '">' + L.formatarReais(valor) + "</span>" +
        (l.estornado ? "" : '<button type="button" class="botao-desfazer">Desfazer</button>');
      var botaoDesfazer = li.querySelector(".botao-desfazer");
      if (botaoDesfazer) {
        botaoDesfazer.addEventListener("click", function () {
          abrirModal("Desfazer esta linha?", "<p>Ela vai ficar riscada no histórico e não vai mais entrar no saldo.</p>", [
            { texto: "Cancelar", classe: "secundario", acao: fecharModal },
            { texto: "Desfazer", classe: "", acao: function () {
              L.estornar(l);
              salvarDados();
              fecharModal();
              renderFicha();
            } },
          ]);
        });
      }
      ul.appendChild(li);
    });
  }

  // ---------- editar cliente (só nome e observação) ----------

  function abrirEdicaoCliente(clienteId, irParaCompra) {
    var cliente = clientePorId(clienteId);
    if (!cliente) return;
    abrirModal("Editar cliente", "", []);
    $("modal-titulo").textContent = cliente.pendente ? "Completar cadastro" : "Editar cliente";
    $("modal-conteudo").innerHTML =
      '<label for="editar-nome">Nome</label>' +
      '<input id="editar-nome" value="' + escapeHtml(cliente.nome) + '" placeholder="Nome do cliente">' +
      '<p id="editar-erro" class="erro" hidden></p>' +
      '<label for="editar-observacao">Observação (opcional)</label>' +
      '<textarea id="editar-observacao" placeholder="Ex.: o que deve, o que foi pago, o que falta, se quitou">' +
        escapeHtml(cliente.observacao || "") + "</textarea>" +
      (cliente.arquivado ? '<p class="aviso">Este cliente está arquivado.</p>' : "");
    var botoes = $("modal-botoes");
    botoes.innerHTML = "";
    var salvar = document.createElement("button");
    salvar.type = "button";
    salvar.className = "botao";
    salvar.textContent = "Salvar";
    salvar.addEventListener("click", function () {
      var nome = $("editar-nome").value.trim();
      var erro = $("editar-erro");
      if (!nome) { erro.textContent = "Escreva o nome do cliente."; erro.hidden = false; return; }
      if (L.nomeDuplicado(dados.clientes, nome, cliente.id)) {
        erro.textContent = "cliente duplicado";
        erro.hidden = false;
        return;
      }
      cliente.nome = nome;
      cliente.observacao = $("editar-observacao").value.trim();
      cliente.pendente = false;
      salvarDados();
      fecharModal();
      // Cliente novo: depois de salvar o nome, vai direto para a
      // compra, já no passo 2 (Produto). Dá para cancelar a compra
      // e voltar para a lista de clientes, sem salvar nada.
      if (irParaCompra) { abrirCompra(cliente.id, 2); return; }
      if (telaAtual === "clientes") renderClientes();
      if (telaAtual === "ficha") renderFicha();
    });
    var cancelar = document.createElement("button");
    cancelar.type = "button";
    cancelar.className = "botao secundario";
    cancelar.textContent = "Cancelar";
    cancelar.addEventListener("click", fecharModal);
    botoes.appendChild(cancelar);
    botoes.appendChild(salvar);
    setTimeout(function () { $("editar-nome").focus(); }, 50);
  }

  // ---------- modal genérico ----------

  function abrirModal(titulo, html, botoes) {
    $("modal-titulo").textContent = titulo;
    $("modal-conteudo").innerHTML = html;
    var caixa = $("modal-botoes");
    caixa.innerHTML = "";
    (botoes || []).forEach(function (b) {
      var botao = document.createElement("button");
      botao.type = "button";
      botao.className = "botao " + (b.classe || "");
      botao.textContent = b.texto;
      botao.addEventListener("click", b.acao);
      caixa.appendChild(botao);
    });
    $("modal-fundo").classList.add("visivel");
  }

  function fecharModal() { $("modal-fundo").classList.remove("visivel"); }

  // ---------- campo de dinheiro: só números, mostra formatado ----------

  function ligarCampoDinheiro(input, preview) {
    input.addEventListener("input", function () {
      var digitos = input.value.replace(/\D/g, "");
      input.value = digitos;
      input.dataset.digitos = digitos;
      if (preview) preview.textContent = digitos ? L.formatarReais(parseInt(digitos, 10)) : "";
    });
  }

  function opcoesCliente(selectEl, selecionadoId) {
    selectEl.innerHTML = '<option value="">Escolha o cliente</option>';
    ordenarClientes(dados.clientes).forEach(function (c) {
      var op = document.createElement("option");
      op.value = c.id;
      op.textContent = (c.nome || "Sem nome (pendente)") + (c.arquivado ? " (arquivado)" : "");
      if (c.id === selecionadoId) op.selected = true;
      selectEl.appendChild(op);
    });
  }

  // ---------- assistente de nova compra ----------

  function abrirCompra(clienteId, passoInicial) {
    origem = telaAtual === "ficha" ? "ficha" : "clientes";
    compra = {
      passo: passoInicial || 1, clienteId: clienteId || "", produto: "", quantidade: "1",
      precoDigitado: "", forma: "", valorAVistaDigitado: "", data: L.hojeTexto(),
    };
    mostrarTela("compra");
    renderCompra();
  }

  function marcarPassos(idBase, passoAtual) {
    document.querySelectorAll("#" + idBase + " .passo").forEach(function (el) {
      el.classList.toggle("atual", parseInt(el.getAttribute("data-passo"), 10) === passoAtual);
    });
  }

  function renderCompra() {
    marcarPassos("compra-passos", compra.passo);
    var caixa = $("compra-conteudo");
    $("compra-voltar").style.visibility = compra.passo === 1 ? "hidden" : "visible";
    $("compra-continuar").textContent = compra.passo === 4 ? "Salvar compra" : "Continuar";

    if (compra.passo === 1) {
      caixa.innerHTML = '<label for="compra-cliente">Para quem é a compra?</label><select id="compra-cliente"></select>' +
        '<p class="dica">Cliente arquivado também pode comprar.</p>';
      opcoesCliente($("compra-cliente"), compra.clienteId);
      $("compra-cliente").addEventListener("change", function (e) { compra.clienteId = e.target.value; });
    }

    if (compra.passo === 2) {
      caixa.innerHTML =
        '<label for="compra-produto">Nome do produto</label>' +
        '<input id="compra-produto" value="' + escapeHtml(compra.produto) + '" placeholder="Ex.: Perfume Exemplo">' +
        '<label for="compra-quantidade">Quantidade</label>' +
        '<input id="compra-quantidade" type="number" min="1" step="1" inputmode="numeric" value="' + escapeHtml(compra.quantidade) + '">' +
        '<label for="compra-preco">Preço de 1 unidade (só números)</label>' +
        '<input id="compra-preco" inputmode="numeric" autocomplete="off" value="' + escapeHtml(compra.precoDigitado) + '" placeholder="Ex.: 1990 vira R$ 19,90">' +
        '<div class="valor-formatado" id="compra-preco-formatado"></div>' +
        '<label for="compra-data">Data da venda</label>' +
        '<input id="compra-data" type="date" value="' + compra.data + '" max="' + L.hojeTexto() + '">' +
        '<p class="dica">A data padrão é hoje. Dá para lançar a venda de outro dia.</p>';
      ligarCampoDinheiro($("compra-preco"), $("compra-preco-formatado"));
      if (compra.precoDigitado) $("compra-preco-formatado").textContent = L.formatarReais(parseInt(compra.precoDigitado, 10));
      ["compra-produto", "compra-quantidade", "compra-preco", "compra-data"].forEach(function (id) {
        $(id).addEventListener("input", function (e) {
          if (id === "compra-produto") compra.produto = e.target.value;
          if (id === "compra-quantidade") compra.quantidade = e.target.value;
          if (id === "compra-preco") compra.precoDigitado = e.target.dataset.digitos || "";
          if (id === "compra-data") compra.data = e.target.value;
        });
      });
    }

    if (compra.passo === 3) {
      var total = L.digitosParaCentavos(compra.precoDigitado) * Math.floor(compra.quantidade || 0);
      var formas = ["dinheiro", "pix", "cartao_credito", "cartao_debito", "crediario", "mista"];
      caixa.innerHTML = "<p><strong>Total: " + L.formatarReais(total) + "</strong></p>" +
        "<p>Como vai ser pago?</p>" +
        '<div class="opcoes-forma">' +
        formas.map(function (f) {
          return '<button type="button" class="opcao-forma' + (compra.forma === f ? " selecionada" : "") +
            '" data-forma="' + f + '">' + nomeDaForma(f) + "</button>";
        }).join("") + "</div>" +
        '<div id="compra-mista" hidden>' +
        '<label for="compra-a-vista">Quanto é pago na hora?</label>' +
        '<input id="compra-a-vista" inputmode="numeric" autocomplete="off" value="' + escapeHtml(compra.valorAVistaDigitado) + '" placeholder="Ex.: 4000 vira R$ 40,00">' +
        '<div class="valor-formatado" id="compra-a-vista-formatado"></div>' +
        '<p class="dica">O resto vai para o crediário. Ex.: total R$ 100, R$ 40 na hora e R$ 60 no crediário.</p>' +
        "</div>";
      caixa.querySelectorAll(".opcao-forma").forEach(function (botao) {
        botao.addEventListener("click", function () {
          compra.forma = botao.getAttribute("data-forma");
          renderCompra();
        });
      });
      if (compra.forma === "mista") {
        $("compra-mista").hidden = false;
        ligarCampoDinheiro($("compra-a-vista"), $("compra-a-vista-formatado"));
        if (compra.valorAVistaDigitado) $("compra-a-vista-formatado").textContent = L.formatarReais(parseInt(compra.valorAVistaDigitado, 10));
        $("compra-a-vista").addEventListener("input", function (e) {
          compra.valorAVistaDigitado = e.target.dataset.digitos || "";
        });
      }
    }

    if (compra.passo === 4) {
      var cliente = clientePorId(compra.clienteId);
      var totalFinal = L.digitosParaCentavos(compra.precoDigitado) * Math.floor(compra.quantidade || 0);
      var formaTexto = nomeDaForma(compra.forma);
      if (compra.forma === "mista") {
        var aVista = L.digitosParaCentavos(compra.valorAVistaDigitado);
        formaTexto = "Mista: " + L.formatarReais(aVista) + " à vista + " +
          L.formatarReais(totalFinal - aVista) + " no crediário";
      }
      caixa.innerHTML = '<div class="resumo-confirmacao">' +
        "<p><strong>Cliente:</strong> " + escapeHtml(cliente ? cliente.nome : "") + "</p>" +
        "<p><strong>Produto:</strong> " + escapeHtml(compra.produto) + "</p>" +
        "<p><strong>Quantidade:</strong> " + escapeHtml(compra.quantidade) + "</p>" +
        "<p><strong>Preço de 1 unidade:</strong> " + L.formatarReais(L.digitosParaCentavos(compra.precoDigitado)) + "</p>" +
        '<p><strong>Forma:</strong> ' + formaTexto + "</p>" +
        "<p><strong>Data:</strong> " + formatarDataBR(compra.data) + "</p>" +
        '<p class="destaque">Total: ' + L.formatarReais(totalFinal) + "</p>" +
        "</div><p>Confira tudo. Dá para voltar e corrigir antes de salvar.</p>";
    }
  }

  function avancarCompra() {
    if (compra.passo === 1) {
      var cliente = clientePorId(compra.clienteId);
      if (!cliente) { alert("Escolha o cliente."); return; }
      if (cliente.pendente) { alert("Este cliente ainda não tem nome. Complete o cadastro dele primeiro."); return; }
      compra.passo = 2;
    } else if (compra.passo === 2) {
      if (!compra.produto.trim()) { alert("Escreva o nome do produto."); return; }
      if (Math.floor(compra.quantidade || 0) < 1) { alert("A quantidade precisa ser 1 ou mais."); return; }
      if (L.digitosParaCentavos(compra.precoDigitado) <= 0) { alert("Digite o preço de 1 unidade, só com números."); return; }
      if (!compra.data) compra.data = L.hojeTexto();
      compra.passo = 3;
    } else if (compra.passo === 3) {
      if (!compra.forma) { alert("Escolha a forma de pagamento."); return; }
      if (compra.forma === "mista") {
        var total = L.digitosParaCentavos(compra.precoDigitado) * Math.floor(compra.quantidade || 0);
        var aVista = L.digitosParaCentavos(compra.valorAVistaDigitado);
        if (aVista <= 0 || aVista >= total) { alert("Na compra mista, o valor pago na hora precisa ser maior que zero e menor que o total."); return; }
      }
      compra.passo = 4;
    } else {
      // Salvar: não há limite de crediário, então não há confirmação
      // extra nem bloqueio. A compra é salva direto.
      var resultado = L.registrarCompra({
        clienteId: compra.clienteId,
        produto: compra.produto,
        quantidade: Math.floor(compra.quantidade || 0),
        precoDigitado: compra.precoDigitado,
        forma: compra.forma,
        valorAVistaDigitado: compra.valorAVistaDigitado,
        data: compra.data,
      });
      if (!resultado.ok) { alert(resultado.erro); return; }
      dados.lancamentos.push(resultado.compra);
      salvarDados();
      setStatus("Compra salva!");
      fichaClienteId = compra.clienteId;
      compra = null;
      mostrarTela("ficha");
      return;
    }
    renderCompra();
  }

  // ---------- assistente de pagamento ----------

  function abrirPagamento(clienteId) {
    origem = telaAtual === "ficha" ? "ficha" : "clientes";
    pagamento = {
      passo: 1, clienteId: clienteId || "", valorDigitado: "",
      forma: "", data: L.hojeTexto(),
    };
    mostrarTela("pagamento");
    renderPagamento();
  }

  function renderPagamento() {
    marcarPassos("pagamento-passos", pagamento.passo);
    var caixa = $("pagamento-conteudo");
    $("pagamento-voltar").style.visibility = pagamento.passo === 1 ? "hidden" : "visible";
    $("pagamento-continuar").textContent = pagamento.passo === 3 ? "Salvar pagamento" : "Continuar";

    if (pagamento.passo === 1) {
      caixa.innerHTML = '<label for="pagamento-cliente">Quem está pagando?</label><select id="pagamento-cliente"></select>';
      opcoesCliente($("pagamento-cliente"), pagamento.clienteId);
      $("pagamento-cliente").addEventListener("change", function (e) { pagamento.clienteId = e.target.value; });
    }

    if (pagamento.passo === 2) {
      var cliente = clientePorId(pagamento.clienteId);
      var deve = cliente ? L.quantoDeve(dados.lancamentos, cliente.id) : 0;
      caixa.innerHTML =
        "<p>Quem deve: <strong>" + L.formatarReais(deve) + "</strong></p>" +
        '<label for="pagamento-valor">Valor do pagamento (só números)</label>' +
        '<input id="pagamento-valor" inputmode="numeric" autocomplete="off" value="' + escapeHtml(pagamento.valorDigitado) + '" placeholder="Ex.: 1000 vira R$ 10,00">' +
        '<div class="valor-formatado" id="pagamento-valor-formatado"></div>' +
        '<p class="dica">Dá para pagar só uma parte. Qualquer valor maior que zero.</p>' +
        '<label>Forma de pagamento</label><div class="opcoes-forma">' +
        ["dinheiro", "pix", "cartao_credito", "cartao_debito"].map(function (f) {
          return '<button type="button" class="opcao-forma' + (pagamento.forma === f ? " selecionada" : "") +
            '" data-forma="' + f + '">' + nomeDaForma(f) + "</button>";
        }).join("") + "</div>" +
        '<label for="pagamento-data">Data do pagamento</label>' +
        '<input id="pagamento-data" type="date" value="' + pagamento.data + '" max="' + L.hojeTexto() + '">' +
        '<p class="dica">A data padrão é hoje. Dá para registrar pagamento de dias anteriores.</p>';
      ligarCampoDinheiro($("pagamento-valor"), $("pagamento-valor-formatado"));
      if (pagamento.valorDigitado) $("pagamento-valor-formatado").textContent = L.formatarReais(parseInt(pagamento.valorDigitado, 10));
      $("pagamento-valor").addEventListener("input", function (e) { pagamento.valorDigitado = e.target.dataset.digitos || ""; });
      caixa.querySelectorAll(".opcao-forma").forEach(function (botao) {
        botao.addEventListener("click", function () {
          pagamento.forma = botao.getAttribute("data-forma");
          renderPagamento();
        });
      });
      $("pagamento-data").addEventListener("input", function (e) { pagamento.data = e.target.value; });
    }

    if (pagamento.passo === 3) {
      var cliente2 = clientePorId(pagamento.clienteId);
      var deveAntes = cliente2 ? L.quantoDeve(dados.lancamentos, cliente2.id) : 0;
      var valor = L.digitosParaCentavos(pagamento.valorDigitado);
      var saldoDepois = (cliente2 ? L.saldoCliente(dados.lancamentos, cliente2.id) : 0) + valor;
      var credito = Math.max(0, saldoDepois);
      caixa.innerHTML = '<div class="resumo-confirmacao">' +
        "<p><strong>Cliente:</strong> " + escapeHtml(cliente2 ? cliente2.nome : "") + "</p>" +
        "<p><strong>Valor:</strong> " + L.formatarReais(valor) + "</p>" +
        "<p><strong>Forma:</strong> " + nomeDaForma(pagamento.forma) + "</p>" +
        "<p><strong>Data:</strong> " + formatarDataBR(pagamento.data) + "</p>" +
        "<p><strong>O que devia antes:</strong> " + L.formatarReais(deveAntes) + "</p>" +
        '<p><strong>Saldo depois:</strong> <span class="' + classeDoSaldo(saldoDepois) + '">' + textoDoSaldo(saldoDepois) + "</span></p>" +
        (credito > 0 ? '<p class="destaque">Vai sobrar crédito de ' + L.formatarReais(credito) +
          ", que abate a próxima compra no crediário.</p>" : "") +
        "</div><p>Confira tudo. Dá para voltar e corrigir antes de salvar.</p>";
    }
  }

  function avancarPagamento() {
    if (pagamento.passo === 1) {
      var cliente = clientePorId(pagamento.clienteId);
      if (!cliente) { alert("Escolha o cliente."); return; }
      if (cliente.pendente) { alert("Este cliente ainda não tem nome. Complete o cadastro dele primeiro."); return; }
      pagamento.passo = 2;
    } else if (pagamento.passo === 2) {
      if (L.digitosParaCentavos(pagamento.valorDigitado) <= 0) { alert("Digite o valor, só com números."); return; }
      if (!pagamento.forma) { alert("Escolha a forma de pagamento."); return; }
      if (!pagamento.data) pagamento.data = L.hojeTexto();
      pagamento.passo = 3;
    } else {
      var salvar = function () {
        var resultado = L.registrarPagamento({
          clienteId: pagamento.clienteId,
          valorDigitado: pagamento.valorDigitado,
          forma: pagamento.forma,
          data: pagamento.data,
        });
        if (!resultado.ok) { alert(resultado.erro); return; }
        dados.lancamentos.push(resultado.pagamento);
        salvarDados();
        setStatus("Pagamento salvo!");
        fichaClienteId = pagamento.clienteId;
        pagamento = null;
        mostrarTela("ficha");
      };
      // Pagou mais do que devia? Avisa e pede confirmação.
      var cliente2 = clientePorId(pagamento.clienteId);
      var deve = cliente2 ? L.quantoDeve(dados.lancamentos, cliente2.id) : 0;
      var valor = L.digitosParaCentavos(pagamento.valorDigitado);
      if (valor > deve) {
        var credito = valor - deve;
        abrirModal("Pagou mais do que devia?", "<p>O cliente devia <strong>" + L.formatarReais(deve) +
          "</strong> e vai pagar <strong>" + L.formatarReais(valor) +
          "</strong>. Vai sobrar um crédito de <strong>" + L.formatarReais(credito) +
          "</strong>, que abate a próxima compra no crediário. Confirmar?</p>", [
          { texto: "Voltar", classe: "secundario", acao: fecharModal },
          { texto: "Confirmar", classe: "", acao: function () { fecharModal(); salvar(); } },
        ]);
        return;
      }
      salvar();
    }
    renderPagamento();
  }

  // ---------- decoração que muda com a rolagem ----------

  function atualizarRolagem() {
    var max = document.documentElement.scrollHeight - window.innerHeight;
    var fracao = max > 0 ? window.scrollY / max : 0;
    var nivel = fracao < 0.33 ? "0" : fracao < 0.66 ? "1" : "2";
    document.body.setAttribute("data-rolagem", nivel);
  }

  // ---------- início ----------

  function iniciar() {
    carregarLocal();
    try {
      var textoSessao = localStorage.getItem(CHAVE_SESSAO);
      if (textoSessao) sessao = JSON.parse(textoSessao);
    } catch (e) { sessao = null; }

    if (!supabaseConfigurado()) {
      $("aviso-supabase").hidden = false;
      $("botao-modo-local").hidden = false;
      setStatus("Configure o Supabase no config.js");
    }

    $("aba-entrar").addEventListener("click", function () { mostrarAbaLogin("entrar"); });
    $("aba-criar").addEventListener("click", function () { mostrarAbaLogin("criar"); });
    $("botao-voltar-entrar").addEventListener("click", function () { mostrarAbaLogin("entrar"); });
    $("botao-entrar").addEventListener("click", fazerLogin);
    $("botao-criar-conta").addEventListener("click", criarConta);
    $("botao-esqueci").addEventListener("click", esqueciSenha);
    $("login-mostrar-senha").addEventListener("change", function (e) {
      $("login-senha").type = e.target.checked ? "text" : "password";
    });
    $("criar-mostrar-senha").addEventListener("change", function (e) {
      var tipo = e.target.checked ? "text" : "password";
      $("criar-senha").type = tipo;
      $("criar-senha2").type = tipo;
    });
    $("login-senha").addEventListener("keydown", function (e) {
      if (e.key === "Enter") fazerLogin();
    });
    $("criar-senha2").addEventListener("keydown", function (e) {
      if (e.key === "Enter") criarConta();
    });
    $("botao-modo-local").addEventListener("click", function () {
      var email = $("login-email").value.trim() || "conta-local@adna-vendas";
      guardarSessao({ local: true, email: email });
      entrarNoApp();
    });

    $("menu-inicio").addEventListener("click", function () { mostrarTela("inicio"); });
    $("menu-clientes").addEventListener("click", function () { mostrarTela("clientes"); });
    $("menu-sair").addEventListener("click", function () {
      document.querySelectorAll(".menu-tres-pontos.aberto").forEach(function (m) { m.classList.remove("aberto"); });
      sairDaConta();
    });
    // Menu da conta (3 pontinhos) no cabeçalho: abre e fecha.
    $("botao-menu-conta").addEventListener("click", function (e) {
      e.stopPropagation();
      var menu = document.querySelector(".menu-conta");
      document.querySelectorAll(".menu-tres-pontos.aberto").forEach(function (m) {
        if (m !== menu) m.classList.remove("aberto");
      });
      menu.classList.toggle("aberto");
    });
    $("botao-ver-clientes").addEventListener("click", function () { mostrarTela("clientes"); });
    $("botao-adicionar-cliente").addEventListener("click", function () {
      var cliente = L.criarClienteVazio();
      dados.clientes.push(cliente);
      salvarDados();
      renderClientes();
      abrirEdicaoCliente(cliente.id, true);
    });
    $("busca-cliente").addEventListener("input", renderClientes);
    $("mostrar-arquivados").addEventListener("change", renderClientes);

    $("ficha-voltar").addEventListener("click", function () { mostrarTela("clientes"); });
    $("ficha-adicionar-compra").addEventListener("click", function () { abrirCompra(fichaClienteId); });
    $("ficha-registrar-pagamento").addEventListener("click", function () { abrirPagamento(fichaClienteId); });

    $("compra-voltar").addEventListener("click", function () {
      if (compra.passo > 1) { compra.passo--; renderCompra(); }
    });
    $("compra-continuar").addEventListener("click", avancarCompra);
    $("compra-cancelar").addEventListener("click", function () { compra = null; mostrarTela(origem); });
    $("pagamento-voltar").addEventListener("click", function () {
      if (pagamento.passo > 1) { pagamento.passo--; renderPagamento(); }
    });
    $("pagamento-continuar").addEventListener("click", avancarPagamento);
    $("pagamento-cancelar").addEventListener("click", function () { pagamento = null; mostrarTela(origem); });

    $("modal-fundo").addEventListener("click", function (e) {
      if (e.target === $("modal-fundo")) fecharModal();
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".menu-tres-pontos")) {
        document.querySelectorAll(".menu-tres-pontos.aberto").forEach(function (m) { m.classList.remove("aberto"); });
      }
    });

    window.addEventListener("scroll", atualizarRolagem, { passive: true });
    atualizarRolagem();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(function () { /* sem HTTPS, o PWA não instala */ });
    }

    // Se já tinha sessão, entra direto e baixa os dados da nuvem.
    if (sessao) {
      carregarDaNuvem().then(function () {
        renderInicio();
        entrarNoApp();
      });
    } else {
      mostrarTela("login");
    }
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
