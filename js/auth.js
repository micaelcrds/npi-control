// js/auth.js
// Sessão, perfil e permissões de interface.
//
// IMPORTANTE: as permissões abaixo apenas organizam a interface. Qualquer pessoa pode
// chamar a API do Supabase pelo console do navegador, portanto a barreira real é o RLS.
// Ao alterar esta matriz, altere também as políticas no banco.

const PERMISSOES = Object.freeze({
  ADMIN:   Object.freeze({ criar: true, editar: true, excluir: true }),
  GESTOR:  Object.freeze({ criar: true, editar: true, excluir: true }),
  TECNICO: Object.freeze({ criar: true, editar: true, excluir: false })
});

let usuarioAtual = null;
let perfilAtual = null;
let logoutSolicitado = false;

function pode(acao) {
  return Boolean(usuarioAtual && PERMISSOES[perfilAtual]?.[acao]);
}

function iniciarAutenticacao() {
  document.getElementById('form-login').addEventListener('submit', fazerLogin);
  document.getElementById('btn-sair').addEventListener('click', fazerLogout);

  if (typeof supabaseClient === 'undefined') {
    mostrarTelaLogin();
    definirFeedbackLogin('Não foi possível carregar o serviço de autenticação. Verifique a conexão e recarregue a página.', 'erro');
    return;
  }

  // O evento INITIAL_SESSION já cobre a sessão salva, sem precisar de getSession().
  // O setTimeout é necessário: chamar o Supabase (com await) dentro deste callback
  // pode travar o cliente (deadlock conhecido no supabase-js v2).
  supabaseClient.auth.onAuthStateChange((_evento, sessao) => {
    setTimeout(() => tratarSessao(sessao), 0);
  });
}

async function tratarSessao(sessao) {
  if (!sessao) {
    const sessaoPerdida = usuarioAtual && !logoutSolicitado;
    logoutSolicitado = false;
    usuarioAtual = null;
    perfilAtual = null;
    limparDados();
    mostrarTelaLogin();
    if (sessaoPerdida) mostrarToast('Sua sessão expirou. Entre novamente.', 'aviso');
    return;
  }

  // Renovação de token ou retorno à aba: não recarrega tudo de novo.
  if (usuarioAtual?.id === sessao.user.id) {
    usuarioAtual = sessao.user;
    return;
  }

  if (usuarioAtual) limparDados(); // troca de conta
  await carregarPerfilECarregamento(sessao.user);
}

async function carregarPerfilECarregamento(user) {
  usuarioAtual = user;
  perfilAtual = null;

  let data = null;
  let falha = null;
  try {
    const resposta = await supabaseClient
      .from('perfis_usuarios')
      .select('nome, perfil')
      .eq('id', user.id)
      .maybeSingle();
    data = resposta.data;
    falha = resposta.error;
  } catch (err) {
    falha = err;
  }

  if (usuarioAtual?.id !== user.id) return; // saiu ou trocou de conta durante a espera

  // Menor privilégio: perfil ausente, desconhecido ou com erro vira TECNICO.
  const perfil = normalizarTexto(data?.perfil);
  perfilAtual = Object.hasOwn(PERMISSOES, perfil) ? perfil : 'TECNICO';

  if (falha) {
    console.error(falha);
    mostrarToast('Não foi possível ler seu perfil. Acesso limitado ao nível TECNICO; recarregue para tentar de novo.', 'aviso');
  }

  document.getElementById('modal-login').classList.add('hidden');
  document.getElementById('btn-sair').classList.remove('hidden');
  document.getElementById('form-login').reset();
  definirFeedbackLogin('');

  document.getElementById('info-usuario').textContent = data?.nome || user.email;
  const badgePerfil = document.getElementById('badge-perfil');
  badgePerfil.textContent = perfilAtual;
  badgePerfil.classList.remove('hidden');

  aplicarPermissoes();
  await carregarTudo();
}

function aplicarPermissoes() {
  document.querySelector('.tab-btn[data-tab="cadastro"]').classList.toggle('hidden', !pode('criar'));
}

function mostrarTelaLogin() {
  document.getElementById('modal-login').classList.remove('hidden');
  document.getElementById('btn-sair').classList.add('hidden');
  document.getElementById('badge-perfil').classList.add('hidden');
  document.getElementById('info-usuario').textContent = '';
}

function definirFeedbackLogin(texto, tipo = 'info') {
  const feedback = document.getElementById('login-feedback');
  feedback.textContent = texto;
  feedback.className = `text-xs ${tipo === 'erro' ? 'text-red-600' : 'text-slate-500'}`;
}

function mensagemErroLogin(error) {
  const msg = String(error?.message || '');
  if (!navigator.onLine || /fetch|network/i.test(msg)) return 'Sem conexão com o servidor. Verifique sua internet e tente novamente.';
  if (error?.status === 429) return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
  if (/email not confirmed/i.test(msg)) return 'E-mail ainda não confirmado. Procure o administrador.';
  if (/invalid login credentials/i.test(msg)) return 'E-mail ou senha inválidos.';
  return 'Não foi possível entrar agora. Tente novamente em instantes.';
}

async function fazerLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-senha').value;
  const botao = document.getElementById('btn-entrar');

  botao.disabled = true;
  definirFeedbackLogin('Autenticando...');

  try {
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) definirFeedbackLogin(mensagemErroLogin(error), 'erro');
  } catch (err) {
    console.error(err);
    definirFeedbackLogin(mensagemErroLogin(err), 'erro');
  } finally {
    botao.disabled = false;
  }
}

async function fazerLogout() {
  logoutSolicitado = true;
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
  } catch (err) {
    console.error(err);
    // Sem rede: encerra ao menos a sessão deste navegador.
    await supabaseClient.auth.signOut({ scope: 'local' });
    mostrarToast('Sessão encerrada apenas neste dispositivo (falha ao contatar o servidor).', 'aviso');
  }
}
