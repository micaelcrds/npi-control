// js/auth.js
let usuarioAtual = null;
let perfilAtual = null;

async function iniciarAutenticacao() {
  const { data: { session } } = await supabaseClient.auth.getSession();

  if (session) {
    await carregarPerfilECarregamento(session.user);
  } else {
    mostrarTelaLogin();
  }

  supabaseClient.auth.onAuthStateChange(async (_event, novaSessao) => {
    if (novaSessao) {
      await carregarPerfilECarregamento(novaSessao.user);
    } else {
      usuarioAtual = null;
      perfilAtual = null;
      mostrarTelaLogin();
    }
  });
}

async function carregarPerfilECarregamento(user) {
  usuarioAtual = user;
  const { data } = await supabaseClient
    .from('perfis_usuarios')
    .select('nome, perfil')
    .eq('id', user.id)
    .single();

  perfilAtual = data?.perfil || 'TECNICO';

  const modal = document.getElementById('modal-login');
  if (modal) modal.classList.add('hidden');

  const btnSair = document.getElementById('btn-sair');
  if (btnSair) btnSair.classList.remove('hidden');

  const badgeUser = document.getElementById('info-usuario');
  if (badgeUser) {
    badgeUser.textContent = `${data?.nome || user.email} (${perfilAtual})`;
  }

  await carregarTudo();
}

function mostrarTelaLogin() {
  const modal = document.getElementById('modal-login');
  if (modal) modal.classList.remove('hidden');

  const btnSair = document.getElementById('btn-sair');
  if (btnSair) btnSair.classList.add('hidden');
}

async function fazerLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-senha').value;
  const feedback = document.getElementById('login-feedback');

  feedback.textContent = 'Autenticando...';
  feedback.className = 'text-xs text-slate-500';

  const { error } = await supabaseClient.auth.signInWithPassword({ email, password });

  if (error) {
    feedback.textContent = 'E-mail ou senha inválidos.';
    feedback.className = 'text-xs text-red-600';
  } else {
    feedback.textContent = '';
  }
}

async function fazerLogout() {
  await supabaseClient.auth.signOut();
}
