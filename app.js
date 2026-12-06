// Fominhass Admin — painel do dono
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, updateDoc, collection, query, onSnapshot,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAXREwDwR2iaU_XJpwSnwvFPQKT-6UGIg4",
  authDomain: "pede-ja-91137.firebaseapp.com",
  projectId: "pede-ja-91137",
  storageBucket: "pede-ja-91137.firebasestorage.app",
  messagingSenderId: "928887468524",
  appId: "1:928887468524:web:de48c7983c93a27d78d0c9",
};

const fb = initializeApp(firebaseConfig);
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
};
const STATUS = {
  novo: ["Novo", "coral"], preparo: ["Em preparo", "warn"], pronto: ["Pronto", "ok"],
  saiu: ["Saiu para entrega", "navy"], entregue: ["Entregue", "ok"], recusado: ["Recusado", ""],
};

// ---------- estado ----------
const S = {
  loading: true, user: null, admin: false, erro: "",
  tab: "lojas", fLoja: "pendente", periodo: "7", lojaSel: "",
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
const pctDe = (o) => o.comissaoPct ?? ((restPor(o.restaurantId) || {}).exclusivo ? 8 : 9);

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
      <div class="row" style="margin-top:10px"><div class="col"><b style="font-size:13px">Exclusividade</b><span>${r.exclusivo ? "Comissão de 8%" : "Comissão de 9%"}</span></div>
        <button class="toggle ${r.exclusivo ? "on" : ""}" data-act="excl" data-id="${r.id}" aria-label="Exclusividade"></button></div>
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
      <div class="row" style="margin-top:6px"><span class="sub" style="margin:0">${o.cupom ? "🎟 cupom de boas-vindas" : ""}</span><b>${money(o.total)}</b></div></div>`;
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

function viewPainel() {
  const pend = S.rests.filter((r) => (r.status || "pendente") === "pendente").length;
  const abas = [["lojas", "Lojas"], ["pedidos", "Pedidos"], ["ganhos", "Ganhos"], ["clientes", "Clientes"]];
  const corpo = { lojas: tabLojas, pedidos: tabPedidos, ganhos: tabGanhos, clientes: tabClientes }[S.tab]();
  const y = window.scrollY;
  app.innerHTML = `<div class="hdr">${LOGO}<div class="grow"><small>Painel do dono</small><b>Fominhass Admin</b></div><button class="pill" data-act="sair">Sair</button></div>
  <div class="page">${S.erro ? `<div class="err">${esc(S.erro)}</div>` : ""}${corpo}</div>
  <div class="nav">${abas.map(([k, t]) => `<button class="${S.tab === k ? "on" : ""}" data-act="tab" data-v="${k}">${ICON[k]}${t}${k === "lojas" && pend ? `<span class="badge">${pend}</span>` : ""}</button>`).join("")}</div>`;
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
  } else if (a === "status") {
    const r = restPor(id); if (!r) return;
    const msg = v === "ativo" ? `Aprovar a loja ${r.nome}?` : `${r.status === "pendente" ? "Recusar" : "Suspender"} a loja ${r.nome}? Ela some do app dos clientes.`;
    if (!confirm(msg)) return;
    try { await updateDoc(doc(db, "restaurants", id), { status: v }); toast(v === "ativo" ? "Loja ativa." : "Loja suspensa."); }
    catch (er) { console.error(er); toast("Não consegui salvar. Confira as regras."); }
  } else if (a === "excl") {
    const r = restPor(id); if (!r) return;
    try { await updateDoc(doc(db, "restaurants", id), { exclusivo: !r.exclusivo }); }
    catch (er) { console.error(er); toast("Não consegui salvar. Confira as regras."); }
  }
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
