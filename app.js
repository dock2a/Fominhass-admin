// Fominhass Admin — painel do dono
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, writeBatch, serverTimestamp, collection, query, onSnapshot,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAXREwDwR2iaU_XJpwSnwvFPQKT-6UGIg4",
  authDomain: "pede-ja-91137.firebaseapp.com",
  projectId: "pede-ja-91137",
  storageBucket: "pede-ja-91137.firebasestorage.app",
  messagingSenderId: "928887468524",
  appId: "1:928887468524:web:de48c7983c93a27d78d0c9",
};

const fb = initializeApp(firebaseConfig, "fominhass-admin"); // nome próprio = sessão de login separada dos outros apps
const auth = getAuth(fb);
const db = getFirestore(fb);

// ---------- utilidades ----------
const app = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (n) => BRL.format(Number(n) || 0);
const millis = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : 0);
const dataHora = (ms) => (ms ? new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
const LOGO = `<img src="mascote.png" alt="" height="38" style="width:auto;display:block">`;
const ICON = {
  lojas: `<svg viewBox="0 0 24 24"><path d="M4 9l1-5h14l1 5M4 9v11h16V9M4 9a3 3 0 0 0 5.3 1.9A3 3 0 0 0 12 12a3 3 0 0 0 2.7-1.1A3 3 0 0 0 20 9"/></svg>`,
  pedidos: `<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>`,
  ganhos: `<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`,
  clientes: `<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>`,
  pix: `<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v.01M18 15v.01"/></svg>`,
};
const STATUS = {
  novo: ["Novo", "coral"], preparo: ["Em preparo", "warn"], pronto: ["Pronto", "ok"],
  saiu: ["Saiu para entrega", "navy"], entregue: ["Entregue", "ok"], recusado: ["Recusado", ""],
  "aguardando-pix": ["Aguardando Pix", "warn"],
};

// ---------- estado ----------
const S = {
  loading: true, user: null, admin: false, erro: "",
  tab: "lojas", pix: null, fLoja: "pendente", periodo: "7", lojaSel: "",
  rests: [], orders: [], users: [], unsubs: [], busy: false,
};

function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

// ---------- dados ----------
function escuta() {
  limpa();
  const um = (nome, chave) => onSnapshot(query(collection(db, nome)), (s) => {
    S[chave] = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    render();
  }, (e) => { console.error(nome, e); S.erro = "Sem permissão para ler os dados. Confira se as regras novas foram publicadas."; render(); });
  S.unsubs = [um("restaurants", "rests"), um("orders", "orders"), um("users", "users")];
  getDoc(doc(db, "config", "pix")).then((g) => { S.pix = g.exists() ? g.data() : {}; render(); }).catch(() => { S.pix = {}; });
}
function limpa() { S.unsubs.forEach((u) => u()); S.unsubs = []; }

onAuthStateChanged(auth, async (u) => {
  S.user = u; S.admin = false; S.erro = "";
  if (u) {
    try { S.admin = (await getDoc(doc(db, "admins", u.uid))).exists(); } catch (e) { S.admin = false; }
    if (S.admin) escuta(); else limpa();
  } else limpa();
  S.loading = false; render();
});

// ---------- cálculos ----------
const inicioPeriodo = () => {
  if (S.periodo === "tudo") return 0;
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (S.periodo === "hoje") return d.getTime();
  return d.getTime() - (Number(S.periodo) - 1) * 86400000;
};
const restPor = (id) => S.rests.find((r) => r.id === id);
const nomeLoja = (id) => (restPor(id) || {}).nome || "Loja removida";
const pedidosPeriodo = () => {
  const ini = inicioPeriodo();
  return S.orders
    .filter((o) => millis(o.createdAt) >= ini && (!S.lojaSel || o.restaurantId === S.lojaSel))
    .sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
};
const pctDe = (o) => o.comissaoPct ?? 12;
// quanto o Fominhass repassa à loja num pedido pago por Pix
const repasseDe = (o) => {
  const itens = Number(o.subtotal) || 0;
  return Math.round((itens - Math.round(itens * pctDe(o)) / 100 + (Number(o.taxaEntrega) || 0) - (o.cupom ? Number(o.cupom.loja) || 0 : 0) - (o.retorno ? Number(o.retorno.loja) || 0 : 0)) * 100) / 100;
};
const ehPix = (o) => o.pagamento === "Pix Fominhass";

function ganhos(lista) {
  const por = {};
  let vendas = 0, comissao = 0, cupomFm = 0, cupons = 0, n = 0;
  lista.filter((o) => o.status === "entregue").forEach((o) => {
    const itens = Number(o.subtotal) || 0;
    const com = Math.round(itens * pctDe(o)) / 100;
    const cp = o.cupom ? Number(o.cupom.plataforma) || 0 : 0;
    const p = (por[o.restaurantId] ||= { vendas: 0, comissao: 0, cupomFm: 0, n: 0 });
    p.vendas += itens; p.comissao += com; p.cupomFm += cp; p.n++;
    vendas += itens; comissao += com; cupomFm += cp; n++;
    if (o.cupom) cupons++;
  });
  return { por, vendas, comissao, cupomFm, cupons, n, liquido: comissao - cupomFm };
}

// ---------- telas ----------
function viewLogin() {
  app.innerHTML = `<div class="center">
    <div class="logo-big">${LOGO}<span class="brand" style="font-size:22px">Fominhass</span></div>
    <p class="sub">Painel do dono</p>
    <form id="f-login">
      <label>E-mail</label><input class="inp" name="email" type="email" required autocomplete="username">
      <label>Senha</label><input class="inp" name="senha" type="password" required autocomplete="current-password">
      ${S.erro ? `<div class="err">${esc(S.erro)}</div>` : ""}
      <button class="btn coral block" style="margin-top:18px" type="submit" ${S.busy ? "disabled" : ""}>Entrar</button>
    </form>
    <p style="text-align:center;margin-top:16px"><button class="link" data-act="reset">Esqueci a senha</button></p>
  </div>`;
}

function viewSemAcesso() {
  app.innerHTML = `<div class="center"><h2 class="brand" style="font-size:20px">Sem acesso</h2>
    <p class="sub" style="margin-top:8px">Esta conta (${esc(S.user.email)}) não é de administrador.</p>
    <button class="btn block" data-act="sair">Sair</button></div>`;
}

const filtros = (comLoja = true) => `
  <div class="tabs2" style="flex-wrap:wrap">
    ${[["hoje", "Hoje"], ["7", "7 dias"], ["30", "30 dias"], ["tudo", "Tudo"]].map(([v, t]) => `<button class="chip ${S.periodo === v ? "on" : ""}" data-act="periodo" data-v="${v}">${t}</button>`).join("")}
  </div>
  ${comLoja ? `<select class="inp" style="margin-top:10px" data-sel="loja"><option value="">Todas as lojas</option>${S.rests.map((r) => `<option value="${r.id}" ${S.lojaSel === r.id ? "selected" : ""}>${esc(r.nome)}</option>`).join("")}</select>` : ""}`;

function tabLojas() {
  const cont = (s) => S.rests.filter((r) => (r.status || "pendente") === s).length;
  const lista = S.rests.filter((r) => (r.status || "pendente") === S.fLoja)
    .sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
  return `<div class="title">Lojas</div>
  <div class="tabs2" style="flex-wrap:wrap">
    ${[["pendente", "Pendentes"], ["ativo", "Ativas"], ["suspenso", "Suspensas"]].map(([v, t]) => `<button class="chip ${S.fLoja === v ? "on" : ""}" data-act="floja" data-v="${v}">${t} (${cont(v)})</button>`).join("")}
  </div>
  ${lista.length ? lista.map((r) => {
    const st = r.status || "pendente";
    const pedidos = S.orders.filter((o) => o.restaurantId === r.id).length;
    return `<div class="card ${st === "pendente" ? "new" : ""}">
      <div class="row"><div class="col"><b>${esc(r.nome || "Sem nome")}</b><span>${esc(r.telefone || "sem telefone")} · ${pedidos} pedido(s)</span><span>Cadastro: ${dataHora(millis(r.createdAt))}</span></div>
      <span class="pill ${st === "ativo" ? "ok" : st === "pendente" ? "warn" : ""}">${st === "ativo" ? "Ativa" : st === "pendente" ? "Pendente" : "Suspensa"}</span></div>
      <div class="acts">
        ${st !== "ativo" ? `<button class="btn coral sm" data-act="status" data-id="${r.id}" data-v="ativo">${st === "suspenso" ? "Reativar" : "Aprovar"}</button>` : ""}
        ${st !== "suspenso" ? `<button class="btn line sm" data-act="status" data-id="${r.id}" data-v="suspenso">${st === "pendente" ? "Recusar" : "Suspender"}</button>` : ""}
      </div></div>`;
  }).join("") : `<div class="empty">Nenhuma loja nesta lista.</div>`}`;
}

function tabPedidos() {
  const l = pedidosPeriodo();
  return `<div class="title">Pedidos</div>${filtros()}
  <p class="sub" style="margin-top:10px">${l.length} pedido(s) no período</p>
  ${l.length ? l.slice(0, 100).map((o) => {
    const [t, cor] = STATUS[o.status] || [o.status, ""];
    return `<div class="card"><div class="row"><div class="col"><b>${esc(nomeLoja(o.restaurantId))}</b><span>${esc(o.clienteNome || "Cliente")} · ${dataHora(millis(o.createdAt))}</span></div><span class="pill ${cor}">${t}</span></div>
      <div class="itens">${(o.itens || []).map((i) => `${i.qtd}× ${esc(i.nome)}`).join(", ")}</div>
      <div class="row" style="margin-top:6px"><span class="sub" style="margin:0">${o.cupom ? "🎟 cupom de boas-vindas" : o.retorno ? "🎁 cupom da loja" : ""}</span><b>${money(o.total)}</b></div></div>`;
  }).join("") : `<div class="empty">Nenhum pedido neste período.</div>`}`;
}

function tabGanhos() {
  const g = ganhos(pedidosPeriodo());
  const linhas = Object.entries(g.por).sort((a, b) => b[1].vendas - a[1].vendas);
  return `<div class="title">Ganhos</div>${filtros()}
  <p class="sub" style="margin-top:10px">Conta só pedidos entregues. Comissão sobre o valor dos itens.</p>
  <div class="grid2">
    <div class="stat"><b>${g.n}</b><span>pedidos entregues</span></div>
    <div class="stat"><b>${money(g.vendas)}</b><span>vendas em itens</span></div>
    <div class="stat"><b>${money(g.comissao)}</b><span>comissão</span></div>
    <div class="stat"><b>− ${money(g.cupomFm)}</b><span>cupons pagos (${g.cupons})</span></div>
  </div>
  <div class="card sand"><div class="row"><div class="col"><b>Líquido do Fominhass</b><span>comissão menos cupons</span></div><b style="font-size:20px">${money(g.liquido)}</b></div></div>
  <div class="cat">Por loja</div>
  ${linhas.length ? linhas.map(([id, p]) => `<div class="card"><div class="row"><div class="col"><b>${esc(nomeLoja(id))}</b><span>${p.n} pedido(s) · vendas ${money(p.vendas)}</span></div>
    <div class="col" style="text-align:right"><b>${money(p.comissao - p.cupomFm)}</b><span>comissão ${money(p.comissao)}${p.cupomFm ? ` − cupom ${money(p.cupomFm)}` : ""}</span></div></div></div>`).join("") : `<div class="empty">Sem pedidos entregues neste período.</div>`}`;
}

function tabClientes() {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const novosHoje = S.users.filter((u) => millis(u.createdAt) >= hoje.getTime()).length;
  const comCupom = S.orders.filter((o) => o.cupom && o.status !== "recusado");
  const custo = comCupom.reduce((s, o) => s + (Number(o.cupom.plataforma) || 0), 0);
  const cont = {};
  S.orders.forEach((o) => { if (o.status !== "recusado") cont[o.clienteId] = (cont[o.clienteId] || 0) + 1; });
  const lista = [...S.users].sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
  return `<div class="title">Clientes e cupons</div>
  <div class="grid2">
    <div class="stat"><b>${S.users.length}</b><span>clientes</span></div>
    <div class="stat"><b>${novosHoje}</b><span>novos hoje</span></div>
    <div class="stat"><b>${comCupom.length}</b><span>cupons usados</span></div>
    <div class="stat"><b>${money(custo)}</b><span>custo do Fominhass</span></div>
  </div>
  <div class="cat">Cadastros</div>
  ${lista.length ? lista.slice(0, 150).map((u) => `<div class="card"><div class="row"><div class="col"><b>${esc(u.usuario || "Sem nome")}</b><span>${esc(u.telefone || "sem telefone")} · ${esc(u.endereco || "sem endereço")}</span><span>${esc(u.email || "")}</span></div>
    <div class="col" style="text-align:right"><b>${cont[u.id] || 0}</b><span>pedido(s)</span><span>${u.cpfHash ? "CPF ✓" : "sem CPF"}</span></div></div></div>`).join("") : `<div class="empty">Nenhum cliente ainda.</div>`}`;
}

function tabPix() {
  const c = S.pix || {};
  const aguard = S.orders.filter((o) => o.status === "aguardando-pix").sort((a, b) => millis(a.createdAt) - millis(b.createdAt));
  const devolver = S.orders.filter((o) => ehPix(o) && o.pixConfirmadoEm && o.status === "recusado" && !o.pixDevolvidoEm);
  const pend = S.orders.filter((o) => ehPix(o) && o.pixConfirmadoEm && o.status === "entregue" && !o.repasseEm);
  const por = {};
  pend.forEach((o) => { (por[o.restaurantId] ||= []).push(o); });
  const total = pend.reduce((t, o) => t + repasseDe(o), 0);
  return `<div class="title">Pix</div>
  <p class="sub" style="margin-top:6px;line-height:1.45">O cliente paga o Pix na sua conta. Você confere no extrato do banco, confirma aqui, e a loja recebe o pedido. Depois da entrega, você repassa para a loja.</p>
  <div class="card"><b>Chave Pix do Fominhass</b>
    <form id="f-pix">
      <label>Chave Pix (CPF, e-mail, telefone ou aleatória)</label><input class="inp" name="chave" maxlength="80" value="${esc(c.chave)}">
      <label>Nome que aparece no Pix (até 25 letras)</label><input class="inp" name="nome" maxlength="25" value="${esc(c.nome)}" placeholder="Ex.: Osiel C de Araujo">
      <label>Cidade (até 15 letras)</label><input class="inp" name="cidade" maxlength="15" value="${esc(c.cidade)}" placeholder="Ex.: Canoinhas">
      <label>WhatsApp para o cliente avisar o pagamento (opcional)</label><input class="inp" name="whatsapp" maxlength="20" inputmode="tel" value="${esc(c.whatsapp)}" placeholder="DDD + número">
      <label style="display:flex;align-items:center;gap:10px;margin-top:16px"><input type="checkbox" name="ativo" value="1" ${c.ativo ? "checked" : ""} style="width:20px;height:20px"> Pix pelo app ligado (clientes veem a opção)</label>
      <button class="btn coral block" style="margin-top:14px" type="submit">Salvar</button>
    </form></div>
  <div class="cat">Pagamentos para conferir (${aguard.length})</div>
  ${aguard.length ? aguard.map((o) => `<div class="card new"><div class="row"><div class="col"><b>${money(o.total)}</b><span>${esc(o.clienteNome || "Cliente")} · ${esc(o.clienteTelefone || "")}</span><span>${esc(nomeLoja(o.restaurantId))} · #${esc(o.id.slice(-5).toUpperCase())} · ${dataHora(millis(o.createdAt))}</span></div></div>
    <div class="acts"><button class="btn line sm" data-act="pix-cancel" data-id="${o.id}">Não recebi / cancelar</button><button class="btn coral sm" data-act="pix-ok" data-id="${o.id}">Recebi o Pix</button></div></div>`).join("") : `<div class="empty">Nenhum pagamento esperando.</div>`}
  ${devolver.length ? `<div class="cat">Devolver Pix ao cliente (${devolver.length})</div>${devolver.map((o) => `<div class="card sand"><div class="row"><div class="col"><b>${money(o.total)}</b><span>${esc(o.clienteNome || "Cliente")} · ${esc(o.clienteTelefone || "")}</span><span>A loja ${esc(nomeLoja(o.restaurantId))} recusou o pedido #${esc(o.id.slice(-5).toUpperCase())}</span></div></div>
    <div class="acts"><button class="btn coral sm" data-act="pix-devolvido" data-id="${o.id}">Já devolvi</button></div></div>`).join("")}` : ""}
  <div class="cat">Repasses às lojas · ${money(total)}</div>
  ${Object.keys(por).length ? Object.entries(por).map(([rid, l]) => {
    const r = restPor(rid) || {};
    return `<div class="card"><div class="row"><div class="col"><b>${esc(nomeLoja(rid))}</b><span>${l.length} pedido(s) entregue(s)</span><span>Chave Pix da loja: <b>${esc(r.chavePix || "não cadastrada")}</b></span></div><b style="font-size:18px">${money(l.reduce((t, o) => t + repasseDe(o), 0))}</b></div>
      <div class="acts"><button class="btn coral sm" data-act="repasse-ok" data-id="${rid}">Já fiz o repasse</button></div></div>`;
  }).join("") : `<div class="empty">Nenhum repasse pendente.</div>`}`;
}

function viewPainel() {
  const pend = S.rests.filter((r) => (r.status || "pendente") === "pendente").length;
  const nAg = S.orders.filter((o) => o.status === "aguardando-pix").length;
  const abas = [["lojas", "Lojas"], ["pedidos", "Pedidos"], ["pix", "Pix"], ["ganhos", "Ganhos"], ["clientes", "Clientes"]];
  if (S.tab === "pix" && document.activeElement && document.activeElement.closest && document.activeElement.closest("#f-pix")) return;
  let corpo;
  try { corpo = { lojas: tabLojas, pedidos: tabPedidos, pix: tabPix, ganhos: tabGanhos, clientes: tabClientes }[S.tab](); }
  catch (er) { console.error(er); corpo = `<div class="err" style="margin-top:14px">Erro nesta aba: ${esc(er && er.message ? er.message : er)}</div>`; }
  const y = window.scrollY;
  app.innerHTML = `<div class="hdr">${LOGO}<div class="grow"><small>Painel do dono</small><b>Fominhass Admin</b></div><button class="pill" data-act="sair">Sair</button></div>
  <div class="page">${S.erro ? `<div class="err">${esc(S.erro)}</div>` : ""}${corpo}</div>
  <div class="nav">${abas.map(([k, t]) => `<button class="${S.tab === k ? "on" : ""}" data-act="tab" data-v="${k}">${ICON[k]}${t}${k === "lojas" && pend ? `<span class="badge">${pend}</span>` : ""}${k === "pix" && nAg ? `<span class="badge">${nAg}</span>` : ""}</button>`).join("")}</div>`;
  window.scrollTo(0, y);
}

function render() {
  if (S.loading) return;
  if (!S.user) return viewLogin();
  if (!S.admin) return viewSemAcesso();
  viewPainel();
}

// ---------- ações ----------
app.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (e.target.id === "f-pix") {
    const d = Object.fromEntries(new FormData(e.target));
    const novo = { chave: (d.chave || "").trim(), nome: (d.nome || "").trim(), cidade: (d.cidade || "").trim(), whatsapp: (d.whatsapp || "").trim(), ativo: d.ativo === "1" };
    if (novo.ativo && !novo.chave) return toast("Digite a chave Pix antes de ligar.");
    try { await setDoc(doc(db, "config", "pix"), novo, { merge: true }); S.pix = { ...(S.pix || {}), ...novo }; toast("Pix salvo."); document.activeElement && document.activeElement.blur(); render(); }
    catch (er) { console.error(er); toast("Não consegui salvar. Confira as regras."); }
    return;
  }
  if (e.target.id !== "f-login") return;
  const d = Object.fromEntries(new FormData(e.target));
  S.busy = true; S.erro = ""; render();
  try { await signInWithEmailAndPassword(auth, d.email.trim(), d.senha); }
  catch (er) { S.erro = "E-mail ou senha incorretos."; }
  S.busy = false; render();
});

app.addEventListener("change", (e) => {
  if (e.target.dataset.sel === "loja") { S.lojaSel = e.target.value; render(); }
});

app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act, v = b.dataset.v, id = b.dataset.id;
  if (a === "tab") { S.tab = v; window.scrollTo(0, 0); render(); }
  else if (a === "floja") { S.fLoja = v; render(); }
  else if (a === "periodo") { S.periodo = v; render(); }
  else if (a === "sair") { await signOut(auth); }
  else if (a === "reset") {
    const em = document.querySelector("[name=email]");
    if (!em || !em.value.trim()) { S.erro = "Digite seu e-mail acima e toque em Esqueci a senha."; return render(); }
    try { await sendPasswordResetEmail(auth, em.value.trim()); toast("Enviamos um e-mail para trocar a senha."); } catch (er) { toast("Não consegui enviar. Confira o e-mail."); }
  } else if (a === "pix-ok") {
    const o = S.orders.find((x) => x.id === id); if (!o) return;
    if (!confirm(`Você viu ${money(o.total)} de ${o.clienteNome || "cliente"} no extrato? A loja vai receber o pedido agora.`)) return;
    try { await updateDoc(doc(db, "orders", id), { status: "novo", pixConfirmadoEm: serverTimestamp(), updatedAt: serverTimestamp() }); toast("Pagamento confirmado. A loja já recebeu."); }
    catch (er) { console.error(er); toast("Não consegui salvar. Confira as regras."); }
  } else if (a === "pix-cancel") {
    if (!confirm("Cancelar este pedido? Use só se o Pix não chegou.")) return;
    try { await updateDoc(doc(db, "orders", id), { status: "recusado", pixNaoRecebido: true, updatedAt: serverTimestamp() }); toast("Pedido cancelado."); }
    catch (er) { console.error(er); toast("Não consegui salvar. Confira as regras."); }
  } else if (a === "pix-devolvido") {
    try { await updateDoc(doc(db, "orders", id), { pixDevolvidoEm: serverTimestamp() }); toast("Devolução registrada."); }
    catch (er) { console.error(er); toast("Não consegui salvar. Confira as regras."); }
  } else if (a === "repasse-ok") {
    const l = S.orders.filter((o) => o.restaurantId === id && ehPix(o) && o.pixConfirmadoEm && o.status === "entregue" && !o.repasseEm);
    if (!l.length) return;
    if (!confirm(`Confirma que você já enviou ${money(l.reduce((t, o) => t + repasseDe(o), 0))} para ${nomeLoja(id)}?`)) return;
    try { const lote = writeBatch(db); l.slice(0, 400).forEach((o) => lote.update(doc(db, "orders", o.id), { repasseEm: serverTimestamp() })); await lote.commit(); toast("Repasse registrado."); }
    catch (er) { console.error(er); toast("Não consegui salvar. Confira as regras."); }
  } else if (a === "status") {
    const r = restPor(id); if (!r) return;
    const msg = v === "ativo" ? `Aprovar a loja ${r.nome}?` : `${r.status === "pendente" ? "Recusar" : "Suspender"} a loja ${r.nome}? Ela some do app dos clientes.`;
    if (!confirm(msg)) return;
    try { await updateDoc(doc(db, "restaurants", id), { status: v }); toast(v === "ativo" ? "Loja ativa." : "Loja suspensa."); }
    catch (er) { console.error(er); toast("Não consegui salvar. Confira as regras."); }
  }
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
