const SUPABASE_URL = 'https://nzzzisrimvqdudjafmqm.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_yP2WrBzlG6OzndoVm1WZ9w_0a4xB4mk';

if (!window.supabase || typeof window.supabase.createClient !== 'function') {
  throw new Error('SDK do Supabase não carregou. Verifique a conexão com a internet.');
}

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const BUCKET_COLETAS = 'coletas-admissao';

const DOCS_PRINCIPAIS = [
  {
    id: 'ctps',
    titulo: 'Carteira de Trabalho',
    descricao: 'Foto da página da Foto, Verso e Últimos Registros (ou PDF da CTPS Digital).',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'aso',
    titulo: 'Atestado Médico Admissional (ASO)',
    descricao: 'Com Médico do Trabalho credenciado pelo MTE.',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'foto_3x4',
    titulo: '1 Foto 3x4',
    descricao: 'Tire uma foto nítida de rosto com fundo claro ou anexe sua foto 3x4.',
    obrigatorio: true,
    capture: 'user'
  },
  {
    id: 'cpf_doc',
    titulo: 'CPF',
    descricao: 'Foto ou arquivo do CPF (ou verso do documento onde conste o CPF).',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'rg_doc',
    titulo: 'Identidade (RG ou CNH)',
    descricao: 'Tire foto ou anexe frente e verso (1ª e 2ª página).',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'titulo_eleitor',
    titulo: 'Título de Eleitor',
    descricao: 'Foto ou PDF do Título de Eleitor (e-Título).',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'cartao_cidadao',
    titulo: 'Cartão do Cidadão / PIS',
    descricao: 'Opcional — anexar caso já possua.',
    obrigatorio: false,
    capture: 'environment'
  }
];

const DOCS_FILHOS = [
  {
    id: 'filhos_cpf_certidao',
    titulo: 'CPF e Certidão de Nascimento dos Filhos',
    descricao: 'Xérox/foto do CPF e da Certidão de Nascimento de cada filho menor de 14 anos.',
    obrigatorio: false,
    capture: 'environment'
  },
  {
    id: 'filhos_vacina',
    titulo: 'Cartão de Vacina (até 06 anos)',
    descricao: 'Para filho ou dependente com idade até 06 anos.',
    obrigatorio: false,
    capture: 'environment'
  },
  {
    id: 'filhos_escolar',
    titulo: 'Atestado de Frequência Escolar (a partir de 7 anos)',
    descricao: 'Para filhos em idade escolar a partir de 7 anos.',
    obrigatorio: false,
    capture: 'environment'
  }
];

const TODAS_CATEGORIAS = [...DOCS_PRINCIPAIS, ...DOCS_FILHOS];

// Estado dos arquivos selecionados pelo candidato: { [categoriaId]: Array<{ id, file, name, size, mimeType, previewUrl }> }
const arquivosSelecionados = {};
TODAS_CATEGORIAS.forEach((c) => { arquivosSelecionados[c.id] = []; });

let toastTimer = null;
let currentUser = null;
let currentProfile = null;
let fichasCache = [];
let filtroStatusAtual = 'todos';
let fichaAtual = null;
let signedUrlsAtuais = { anexos: [], assCandidato: '', assResponsavel: '' };

// ============================================================================
// UTILITÁRIOS
// ============================================================================
function showToast(msg) {
  const el = document.getElementById('cd-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('cd-hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('cd-hidden'), 3600);
}

function escapeHTML(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateBR(isoStr) {
  if (!isoStr) return '';
  const str = String(isoStr).slice(0, 10);
  const parts = str.split('-');
  if (parts.length !== 3) return isoStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatDateTimeBR(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function gerarProtocolo() {
  const now = new Date();
  const y = String(now.getFullYear()).slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `DV-${y}${m}${d}-${rand}`;
}

function gerarUUID() {
  if (crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function sanitizarNomeArquivo(nome) {
  return String(nome || 'arquivo')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_');
}

// Máscaras
function aplicarMascaraCPF(valor) {
  const d = String(valor || '').replace(/\D/g, '').slice(0, 11);
  return d
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

function aplicarMascaraTelefone(valor) {
  const d = String(valor || '').replace(/\D/g, '').slice(0, 11);
  if (d.length <= 10) {
    return d
      .replace(/(\d{2})(\d)/, '($1) $2')
      .replace(/(\d{4})(\d)/, '$1-$2');
  }
  return d
    .replace(/(\d{2})(\d)/, '($1) $2')
    .replace(/(\d{5})(\d)/, '$1-$2');
}

// Compressão de imagens no navegador (economiza dados no celular e melhora velocidade)
async function comprimirImagemSeNecessario(file) {
  if (!file || !file.type || !file.type.startsWith('image/')) {
    return file;
  }
  // SVG ou GIF não comprime
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);
      const MAX_SIDE = 1600;
      let { width, height } = img;

      if (width <= MAX_SIDE && height <= MAX_SIDE && file.size < 650 * 1024) {
        resolve(file);
        return;
      }

      if (width > height && width > MAX_SIDE) {
        height = Math.round((height * MAX_SIDE) / width);
        width = MAX_SIDE;
      } else if (height >= width && height > MAX_SIDE) {
        width = Math.round((width * MAX_SIDE) / height);
        height = MAX_SIDE;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, '') || 'foto';
          const compressed = new File([blob], `${baseName}.jpg`, {
            type: 'image/jpeg',
            lastModified: Date.now()
          });
          resolve(compressed);
        },
        'image/jpeg',
        0.82
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };

    img.src = url;
  });
}

// ============================================================================
// CANVAS DE ASSINATURA REUTILIZÁVEL (CANDIDATO E RESPONSÁVEL)
// ============================================================================
function criarControladorAssinatura(canvasId) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;

  let desenhando = false;
  let temTraco = false;
  let ultimo = null;

  const getCtx = () => {
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    return ctx;
  };

  const getCoords = (e) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width ? canvas.width / rect.width : 1;
    const scaleY = rect.height ? canvas.height / rect.height : 1;
    const pt = e.touches?.[0] || e.changedTouches?.[0] || e;
    return {
      x: (pt.clientX - rect.left) * scaleX,
      y: (pt.clientY - rect.top) * scaleY
    };
  };

  const iniciar = (e) => {
    e.preventDefault();
    const ctx = getCtx();
    desenhando = true;
    ultimo = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(ultimo.x, ultimo.y);
  };

  const mover = (e) => {
    if (!desenhando) return;
    e.preventDefault();
    const ctx = getCtx();
    const atual = getCoords(e);
    ctx.lineTo(atual.x, atual.y);
    ctx.stroke();
    ultimo = atual;
    temTraco = true;
  };

  const parar = () => {
    desenhando = false;
    ultimo = null;
  };

  canvas.addEventListener('mousedown', iniciar);
  canvas.addEventListener('mousemove', mover);
  window.addEventListener('mouseup', parar);

  canvas.addEventListener('touchstart', iniciar, { passive: false });
  canvas.addEventListener('touchmove', mover, { passive: false });
  window.addEventListener('touchend', parar);

  return {
    limpar() {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      temTraco = false;
      ultimo = null;
    },
    temAssinatura() {
      return temTraco;
    },
    toBlob() {
      return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    },
    toDataURL() {
      return canvas.toDataURL('image/png');
    }
  };
}

let sigCandidatoCtrl = null;
let sigResponsavelCtrl = null;

// ============================================================================
// RENDERIZAÇÃO DOS CARDS DE DOCUMENTOS (TIRAR FOTO OU ANEXAR)
// ============================================================================
function renderBlocoDocumentos(containerId, listaDocs) {
  const container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = listaDocs
    .map((doc) => {
      const files = arquivosSelecionados[doc.id] || [];
      const hasFiles = files.length > 0;
      const badgeClass = hasFiles ? 'ok' : doc.obrigatorio ? 'req' : 'opt';
      const badgeText = hasFiles
        ? `${files.length} anexado${files.length > 1 ? 's' : ''}`
        : doc.obrigatorio
        ? 'Obrigatório'
        : 'Opcional';

      const previewsHtml = files
        .map((item) => {
          const isImg = item.mimeType.startsWith('image/');
          const thumbHtml = isImg
            ? `<img src="${item.previewUrl}" alt="${escapeHTML(item.name)}" class="cd-preview-thumb" data-lightbox-src="${item.previewUrl}" data-lightbox-cap="${escapeHTML(doc.titulo)}" />`
            : `<div class="cd-preview-pdf">PDF</div>`;

          return `
            <div class="cd-preview-chip">
              ${thumbHtml}
              <div class="cd-preview-info">
                <span class="cd-preview-name">${escapeHTML(item.name)}</span>
                <span class="cd-preview-size">${formatBytes(item.size)}</span>
              </div>
              <button type="button" class="cd-preview-remove" data-remove-cat="${doc.id}" data-remove-id="${item.id}" aria-label="Remover arquivo">&times;</button>
            </div>
          `;
        })
        .join('');

      return `
        <div class="cd-doc-item ${hasFiles ? 'has-files' : ''}" data-doc-cat="${doc.id}">
          <div class="cd-doc-top">
            <span class="cd-doc-title">${escapeHTML(doc.titulo)}</span>
            <span class="cd-doc-badge ${badgeClass}">${badgeText}</span>
          </div>
          <p class="cd-doc-desc">${escapeHTML(doc.descricao)}</p>
          <div class="cd-doc-actions">
            <label class="cd-file-btn cd-file-btn-camera">
              <i data-lucide="camera"></i>
              <span>${hasFiles ? '+ Nova Foto (2ª pág./verso)' : 'Tirar Foto'}</span>
              <input type="file" accept="image/*" capture="${doc.capture}" data-upload-cat="${doc.id}" />
            </label>
            <label class="cd-file-btn cd-file-btn-upload">
              <i data-lucide="paperclip"></i>
              <span>${hasFiles ? '+ Anexar Outro' : 'Anexar'}</span>
              <input type="file" accept="image/*,.pdf" multiple data-upload-cat="${doc.id}" />
            </label>
          </div>
          ${files.length ? `<div class="cd-previews-list">${previewsHtml}</div>` : ''}
        </div>
      `;
    })
    .join('');

  if (window.lucide) window.lucide.createIcons();
}

function renderTodosBlocosDocumentos() {
  renderBlocoDocumentos('docs-obrigatorios-list', DOCS_PRINCIPAIS);
  renderBlocoDocumentos('docs-filhos-list', DOCS_FILHOS);
}

async function handleSelecaoArquivos(catId, fileList) {
  if (!fileList || !fileList.length) return;
  const arr = Array.from(fileList);

  for (const rawFile of arr) {
    if (rawFile.size > 15 * 1024 * 1024) {
      showToast(`Arquivo "${rawFile.name}" excede 15 MB.`);
      continue;
    }

    const processedFile = await comprimirImagemSeNecessario(rawFile);
    const previewUrl = processedFile.type.startsWith('image/')
      ? URL.createObjectURL(processedFile)
      : '';

    arquivosSelecionados[catId].push({
      id: gerarUUID(),
      file: processedFile,
      name: processedFile.name,
      size: processedFile.size,
      mimeType: processedFile.type || 'application/octet-stream',
      previewUrl
    });
  }

  renderTodosBlocosDocumentos();
}

function removerArquivoSelecionado(catId, itemId) {
  const lista = arquivosSelecionados[catId] || [];
  const alvo = lista.find((x) => x.id === itemId);
  if (alvo && alvo.previewUrl) URL.revokeObjectURL(alvo.previewUrl);
  arquivosSelecionados[catId] = lista.filter((x) => x.id !== itemId);
  renderTodosBlocosDocumentos();
}

// ============================================================================
// ENVIO DO FORMULÁRIO PELO CANDIDATO
// ============================================================================
async function enviarFormularioCandidato(e) {
  e.preventDefault();

  const nome = document.getElementById('f-nome').value.trim();
  const cpf = document.getElementById('f-cpf').value.trim();
  const fone = document.getElementById('f-fone').value.trim();
  const endereco = document.getElementById('f-endereco').value.trim();
  const bairro = document.getElementById('f-bairro').value.trim();
  const cidade = document.getElementById('f-cidade').value.trim();
  const uf = document.getElementById('f-uf').value.trim();
  const escolaridade = document.getElementById('f-escolaridade').value.trim();
  const estadoCivil = document.querySelector('input[name="estado_civil"]:checked')?.value || 'solteiro';
  const nomeConjuge = document.getElementById('f-conjuge').value.trim();

  const contribSindical = document.querySelector('input[name="contribuicao_sindical"]:checked')?.value === 'sim';
  const recebendoSeguro = document.querySelector('input[name="recebendo_seguro"]:checked')?.value === 'sim';
  const deuEntradaSeguro = document.querySelector('input[name="deu_entrada_seguro"]:checked')?.value === 'sim';
  const vezesSeguro = document.querySelector('input[name="vezes_seguro"]:checked')?.value || '0';
  const outrosVinculos = document.querySelector('input[name="outros_vinculos"]:checked')?.value === 'sim';

  const temFilhos14 = document.querySelector('input[name="tem_filhos_14"]:checked')?.value === 'sim';
  const qtdFilhos14 = temFilhos14 ? Number(document.getElementById('f-qtd-filhos-14').value || 1) : 0;
  const filhosEscolar = temFilhos14 && document.querySelector('input[name="filhos_escolar"]:checked')?.value === 'sim';
  const qtdEscolar = filhosEscolar ? Number(document.getElementById('f-qtd-escolar').value || 1) : 0;
  const declaracaoAceita = document.getElementById('f-declaracao').checked;

  // Validações
  if (!nome || !cpf || !fone || !endereco || !bairro || !cidade || !uf || !escolaridade) {
    showToast('Preencha todos os campos obrigatórios de Dados Pessoais.');
    return;
  }

  for (const doc of DOCS_PRINCIPAIS) {
    if (doc.obrigatorio && (!arquivosSelecionados[doc.id] || arquivosSelecionados[doc.id].length === 0)) {
      showToast(`Anexe ou tire foto do documento: ${doc.titulo}`);
      document.querySelector(`[data-doc-cat="${doc.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
  }

  if (!declaracaoAceita) {
    showToast('Marque a caixa de confirmação da Declaração.');
    document.getElementById('f-declaracao').focus();
    return;
  }

  if (!sigCandidatoCtrl || !sigCandidatoCtrl.temAssinatura()) {
    showToast('Por favor, assine no campo "Assinatura do Candidato".');
    document.getElementById('canvas-ass-candidato')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const btnEnviar = document.getElementById('btn-enviar-coleta');
  const progressWrap = document.getElementById('upload-progress-wrap');
  const progressFill = document.getElementById('upload-progress-fill');
  const progressText = document.getElementById('upload-progress-text');

  btnEnviar.disabled = true;
  progressWrap.classList.remove('cd-hidden');
  progressFill.style.width = '5%';

  try {
    const pastaId = gerarUUID();
    const protocolo = gerarProtocolo();

    // Contabiliza uploads
    const filaUploads = [];
    for (const cat of TODAS_CATEGORIAS) {
      for (const item of arquivosSelecionados[cat.id] || []) {
        filaUploads.push({ cat, item });
      }
    }

    const totalSteps = filaUploads.length + 2;
    let doneSteps = 0;

    const atualizarProgresso = (texto) => {
      doneSteps++;
      const pct = Math.min(98, Math.round((doneSteps / totalSteps) * 100));
      progressFill.style.width = `${pct}%`;
      progressText.textContent = texto;
    };

    const anexosMeta = [];
    for (const { cat, item } of filaUploads) {
      atualizarProgresso(`Enviando: ${cat.titulo}...`);
      const filePath = `${pastaId}/${cat.id}_${Date.now()}_${sanitizarNomeArquivo(item.name)}`;
      const { error: upErr } = await sb.storage
        .from(BUCKET_COLETAS)
        .upload(filePath, item.file, {
          contentType: item.mimeType,
          upsert: false
        });
      if (upErr) throw upErr;

      anexosMeta.push({
        categoria: cat.id,
        categoriaLabel: cat.titulo,
        nomeArquivo: item.name,
        path: filePath,
        mimeType: item.mimeType,
        tamanho: item.size,
        enviadoEm: new Date().toISOString()
      });
    }

    // Upload assinatura do candidato
    atualizarProgresso('Salvando assinatura...');
    const assBlob = await sigCandidatoCtrl.toBlob();
    const assPath = `${pastaId}/assinatura_candidato.png`;
    const { error: assErr } = await sb.storage
      .from(BUCKET_COLETAS)
      .upload(assPath, assBlob, {
        contentType: 'image/png',
        upsert: false
      });
    if (assErr) throw assErr;

    // Insert na tabela
    atualizarProgresso('Finalizando envio...');
    const payload = {
      protocolo,
      status: 'aguardando_empresa',
      nome,
      cpf,
      endereco,
      bairro,
      fone,
      cidade,
      uf,
      escolaridade,
      estado_civil: estadoCivil,
      nome_conjuge: nomeConjuge,
      contribuicao_sindical: contribSindical,
      recebendo_seguro_desemprego: recebendoSeguro,
      deu_entrada_seguro_desemprego: deuEntradaSeguro,
      vezes_seguro_desemprego: vezesSeguro,
      tem_filhos_menores_14: temFilhos14,
      qtd_filhos_menores_14: qtdFilhos14,
      filhos_idade_escolar: filhosEscolar,
      qtd_filhos_idade_escolar: qtdEscolar,
      outros_vinculos_empregaticios: outrosVinculos,
      declaracao_aceita: declaracaoAceita,
      anexos: anexosMeta,
      assinatura_candidato_path: assPath,
      assinado_candidato_em: new Date().toISOString()
    };

    const { error: insErr } = await sb
      .from('coletas_admissao')
      .insert([payload]);

    if (insErr) throw insErr;

    progressFill.style.width = '100%';
    document.getElementById('success-protocolo').textContent = protocolo;
    document.getElementById('candidate-view').classList.add('cd-hidden');
    document.getElementById('candidate-success').classList.remove('cd-hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    console.error('Erro ao enviar ficha:', err);
    showToast('Erro ao enviar ficha: ' + (err.message || 'tente novamente.'));
  } finally {
    btnEnviar.disabled = false;
    progressWrap.classList.add('cd-hidden');
  }
}

function resetarFormularioCandidato() {
  document.getElementById('coleta-form').reset();
  TODAS_CATEGORIAS.forEach((c) => {
    (arquivosSelecionados[c.id] || []).forEach((item) => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    });
    arquivosSelecionados[c.id] = [];
  });
  sigCandidatoCtrl?.limpar();
  document.getElementById('filhos-detalhes-box').classList.add('cd-hidden');
  document.getElementById('wrap-qtd-escolar').classList.add('cd-hidden');
  renderTodosBlocosDocumentos();
  document.getElementById('candidate-success').classList.add('cd-hidden');
  document.getElementById('candidate-view').classList.remove('cd-hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ============================================================================
// ÁREA RH / ADMIN
// ============================================================================
function usuarioTemPermissaoAdmin(profile) {
  if (!profile) return false;
  if (profile.role === 'admin') return true;
  const p = profile.permissoes || {};
  return Boolean(
    p.admin_total ||
    p.editar_funcionarios ||
    p.ver_todos_documentos ||
    p.editar_excluir_documentos
  );
}

async function verificarSessaoAdmin() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session?.user) {
    currentUser = null;
    currentProfile = null;
    return false;
  }

  const { data: profile, error } = await sb
    .from('profiles')
    .select('id, nome, email, role, permissoes')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error || !usuarioTemPermissaoAdmin(profile)) {
    currentUser = session.user;
    currentProfile = profile || null;
    return false;
  }

  currentUser = session.user;
  currentProfile = profile;
  return true;
}

async function abrirModoAdmin() {
  document.getElementById('candidate-view').classList.add('cd-hidden');
  document.getElementById('candidate-success').classList.add('cd-hidden');
  document.getElementById('admin-view').classList.remove('cd-hidden');

  const autorizado = await verificarSessaoAdmin();
  if (autorizado) {
    document.getElementById('admin-login-box').classList.add('cd-hidden');
    document.getElementById('admin-panel-box').classList.remove('cd-hidden');
    document.getElementById('adm-user-info').textContent =
      `Conectado como ${currentProfile?.nome || currentUser?.email}`;
    await carregarFichasAdmin();
  } else {
    document.getElementById('admin-panel-box').classList.add('cd-hidden');
    document.getElementById('admin-login-box').classList.remove('cd-hidden');
  }
  if (window.lucide) window.lucide.createIcons();
}

function abrirModoCandidato() {
  document.getElementById('admin-view').classList.add('cd-hidden');
  document.getElementById('candidate-success').classList.add('cd-hidden');
  document.getElementById('candidate-view').classList.remove('cd-hidden');
}

async function loginAdmin(e) {
  e.preventDefault();
  const email = document.getElementById('adm-email').value.trim();
  const password = document.getElementById('adm-password').value;

  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    showToast('Falha no login: ' + error.message);
    return;
  }

  const autorizado = await verificarSessaoAdmin();
  if (!autorizado) {
    showToast('Sua conta não possui permissão de RH/Admin para acessar as fichas.');
    return;
  }

  document.getElementById('admin-login-box').classList.add('cd-hidden');
  document.getElementById('admin-panel-box').classList.remove('cd-hidden');
  document.getElementById('adm-user-info').textContent =
    `Conectado como ${currentProfile?.nome || currentUser?.email}`;
  await carregarFichasAdmin();
}

async function carregarFichasAdmin() {
  const listaEl = document.getElementById('adm-fichas-list');
  listaEl.innerHTML = '<div class="cd-card cd-muted">Carregando fichas...</div>';

  const { data, error } = await sb
    .from('coletas_admissao')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    listaEl.innerHTML = `<div class="cd-card cd-muted">Erro ao carregar: ${escapeHTML(error.message)}</div>`;
    return;
  }

  fichasCache = data || [];
  renderListaFichasAdmin();
}

function getLabelStatus(status) {
  if (status === 'concluido') return 'Concluída (Pronta p/ Contabilidade)';
  if (status === 'aguardando_assinatura') return 'Aguardando Assinatura';
  return 'Aguardando Empresa';
}

function renderListaFichasAdmin() {
  const listaEl = document.getElementById('adm-fichas-list');
  const termo = (document.getElementById('adm-search').value || '').trim().toLowerCase();

  const filtradas = fichasCache.filter((f) => {
    if (filtroStatusAtual !== 'todos' && f.status !== filtroStatusAtual) return false;
    if (!termo) return true;
    return (
      String(f.nome || '').toLowerCase().includes(termo) ||
      String(f.cpf || '').toLowerCase().includes(termo) ||
      String(f.protocolo || '').toLowerCase().includes(termo)
    );
  });

  if (!filtradas.length) {
    listaEl.innerHTML = '<div class="cd-card cd-muted">Nenhuma ficha encontrada para este filtro.</div>';
    return;
  }

  listaEl.innerHTML = filtradas
    .map((f) => {
      const qtdAnexos = Array.isArray(f.anexos) ? f.anexos.length : 0;
      return `
        <div class="cd-ficha-row" data-open-ficha="${f.id}">
          <div>
            <h4>${escapeHTML(f.nome)}</h4>
            <p class="cd-muted">
              Protocolo <strong>${escapeHTML(f.protocolo)}</strong> •
              CPF: ${escapeHTML(f.cpf || '—')} •
              ${qtdAnexos} anexo(s) •
              Enviada em ${formatDateTimeBR(f.created_at)}
            </p>
          </div>
          <span class="cd-status-badge cd-status-${escapeHTML(f.status)}">
            ${getLabelStatus(f.status)}
          </span>
        </div>
      `;
    })
    .join('');
}

async function getSignedUrl(path) {
  if (!path) return '';
  const { data, error } = await sb.storage
    .from(BUCKET_COLETAS)
    .createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return '';
  return data.signedUrl;
}

async function abrirDetalheFicha(id) {
  const ficha = fichasCache.find((x) => x.id === id);
  if (!ficha) return;
  fichaAtual = ficha;

  document.getElementById('adm-fichas-list').classList.add('cd-hidden');
  document.getElementById('adm-ficha-detail').classList.remove('cd-hidden');

  document.getElementById('det-protocolo').textContent = ficha.protocolo;
  document.getElementById('det-nome-titulo').textContent = ficha.nome;
  document.getElementById('det-subtitulo').textContent =
    `Enviada em ${formatDateTimeBR(ficha.created_at)} • Fone: ${f.fone || '—'}`;

  const badge = document.getElementById('det-status-badge');
  badge.className = `cd-status-badge cd-status-${ficha.status}`;
  badge.textContent = getLabelStatus(ficha.status);

  // Campos Admin
  document.getElementById('adm-empresa').value = ficha.empresa || '';
  document.getElementById('adm-data-admissao').value = ficha.data_admissao || '';
  document.getElementById('adm-funcao').value = ficha.funcao || '';
  document.getElementById('adm-sindicato').value = ficha.sindicato || '';
  document.getElementById('adm-experiencia-dias').value = ficha.contrato_experiencia_dias || '';
  document.getElementById('adm-salario').value = ficha.salario || '';
  document.getElementById('adm-hor-ini').value = ficha.horario_trabalho_inicio || '';
  document.getElementById('adm-hor-fim').value = ficha.horario_trabalho_fim || '';
  document.getElementById('adm-int-ini').value = ficha.horario_intervalo_inicio || '';
  document.getElementById('adm-int-fim').value = ficha.horario_intervalo_fim || '';
  document.getElementById('adm-sab-ini').value = ficha.horario_sabado_inicio || '';
  document.getElementById('adm-sab-fim').value = ficha.horario_sabado_fim || '';
  document.getElementById('adm-obs').value = ficha.observacoes_admin || '';
  document.getElementById('adm-responsavel-nome').value =
    ficha.responsavel_nome || currentProfile?.nome || '';

  // Resumo candidato
  const resumoItens = [
    ['Nome', ficha.nome],
    ['CPF', ficha.cpf || '—'],
    ['Telefone', ficha.fone],
    ['Endereço', `${ficha.endereco}, ${ficha.bairro}`],
    ['Cidade / UF', `${ficha.cidade} / ${ficha.uf}`],
    ['Escolaridade', ficha.escolaridade || '—'],
    ['Estado Civil', `${ficha.estado_civil}${ficha.nome_conjuge ? ` (${ficha.nome_conjuge})` : ''}`],
    ['Contribuição Sindical', ficha.contribuicao_sindical ? 'SIM' : 'NÃO'],
    ['Recebendo Seg. Desemprego', ficha.recebendo_seguro_desemprego ? 'Sim' : 'Não'],
    ['Deu entrada e não recebeu', ficha.deu_entrada_seguro_desemprego ? 'Sim' : 'Não'],
    ['Vezes Seg. Desemprego', ficha.vezes_seguro_desemprego || '0'],
    ['Filhos < 14 anos', ficha.tem_filhos_menores_14 ? `Sim (${ficha.qtd_filhos_menores_14})` : 'Não'],
    ['Filhos idade escolar', ficha.filhos_idade_escolar ? `Sim (${ficha.qtd_filhos_idade_escolar})` : 'Não'],
    ['Outros vínculos', ficha.outros_vinculos_empregaticios ? 'Sim' : 'Não']
  ];

  document.getElementById('det-resumo-candidato').innerHTML = resumoItens
    .map(
      ([lbl, val]) => `
        <div class="cd-resumo-item">
          <span>${escapeHTML(lbl)}</span>
          <strong>${escapeHTML(val)}</strong>
        </div>
      `
    )
    .join('');

  // Carrega Signed URLs dos anexos e assinaturas
  const gallery = document.getElementById('det-anexos-gallery');
  gallery.innerHTML = '<p class="cd-muted">Carregando documentos...</p>';

  const anexos = Array.isArray(ficha.anexos) ? ficha.anexos : [];
  const anexosComUrl = await Promise.all(
    anexos.map(async (ax) => ({
      ...ax,
      signedUrl: await getSignedUrl(ax.path)
    }))
  );

  const assCandUrl = await getSignedUrl(ficha.assinatura_candidato_path);
  const assRespUrl = await getSignedUrl(ficha.assinatura_responsavel_path);
  signedUrlsAtuais = {
    anexos: anexosComUrl,
    assCandidato: assCandUrl,
    assResponsavel: assRespUrl
  };

  if (!anexosComUrl.length) {
    gallery.innerHTML = '<p class="cd-muted">Nenhum documento anexado.</p>';
  } else {
    gallery.innerHTML = anexosComUrl
      .map((ax) => {
        const isImg = String(ax.mimeType || '').startsWith('image/');
        const mediaHtml = isImg && ax.signedUrl
          ? `<img src="${ax.signedUrl}" alt="${escapeHTML(ax.categoriaLabel)}" data-lightbox-src="${ax.signedUrl}" data-lightbox-cap="${escapeHTML(ax.categoriaLabel)}" />`
          : `<div class="cd-anexo-pdf-box"><i data-lucide="file-text"></i><span>PDF / Arquivo</span></div>`;

        return `
          <div class="cd-anexo-card">
            ${mediaHtml}
            <div class="cd-anexo-card-body">
              <span class="cd-anexo-cat">${escapeHTML(ax.categoriaLabel || ax.categoria)}</span>
              <span class="cd-anexo-file">${escapeHTML(ax.nomeArquivo)}</span>
              ${ax.signedUrl ? `<a href="${ax.signedUrl}" target="_blank" rel="noopener" download="${escapeHTML(ax.nomeArquivo)}" class="cd-btn cd-btn-outline cd-btn-sm">Abrir / Baixar</a>` : ''}
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Assinatura Candidato
  const candWrap = document.getElementById('det-ass-candidato-wrap');
  candWrap.innerHTML = assCandUrl
    ? `<img src="${assCandUrl}" alt="Assinatura do Candidato" />`
    : '<span class="cd-muted">Sem assinatura</span>';
  document.getElementById('det-ass-candidato-meta').textContent = ficha.assinado_candidato_em
    ? `Assinado em ${formatDateTimeBR(ficha.assinado_candidato_em)}`
    : '';

  // Assinatura Responsável
  sigResponsavelCtrl?.limpar();
  const respExistente = document.getElementById('det-ass-resp-existente');
  const respCanvasWrap = document.getElementById('det-ass-resp-canvas-wrap');
  const btnReassinar = document.getElementById('btn-reassinar-resp');

  if (assRespUrl) {
    respExistente.innerHTML = `<img src="${assRespUrl}" alt="Assinatura do Responsável" />`;
    respExistente.classList.remove('cd-hidden');
    respCanvasWrap.classList.add('cd-hidden');
    btnReassinar.classList.remove('cd-hidden');
    document.getElementById('det-ass-resp-meta').textContent = ficha.assinado_responsavel_em
      ? `Assinado por ${ficha.responsavel_nome || 'Responsável'} em ${formatDateTimeBR(ficha.assinado_responsavel_em)}`
      : '';
  } else {
    respExistente.classList.add('cd-hidden');
    respCanvasWrap.classList.remove('cd-hidden');
    btnReassinar.classList.add('cd-hidden');
    document.getElementById('det-ass-resp-meta').textContent = 'Aguardando assinatura do responsável.';
  }

  if (window.lucide) window.lucide.createIcons();
}

function fecharDetalheFicha() {
  fichaAtual = null;
  document.getElementById('adm-ficha-detail').classList.add('cd-hidden');
  document.getElementById('adm-fichas-list').classList.remove('cd-hidden');
}

async function salvarDadosAdmin() {
  if (!fichaAtual) return;
  const btn = document.getElementById('btn-salvar-admin');
  btn.disabled = true;

  try {
    const empresa = document.getElementById('adm-empresa').value.trim();
    const dataAdmissao = document.getElementById('adm-data-admissao').value || null;
    const funcao = document.getElementById('adm-funcao').value.trim();
    const sindicato = document.getElementById('adm-sindicato').value.trim();
    const expDiasRaw = document.getElementById('adm-experiencia-dias').value;
    const expDias = expDiasRaw ? Number(expDiasRaw) : null;
    const salario = document.getElementById('adm-salario').value.trim();
    const horIni = document.getElementById('adm-hor-ini').value;
    const horFim = document.getElementById('adm-hor-fim').value;
    const intIni = document.getElementById('adm-int-ini').value;
    const intFim = document.getElementById('adm-int-fim').value;
    const sabIni = document.getElementById('adm-sab-ini').value;
    const sabFim = document.getElementById('adm-sab-fim').value;
    const obs = document.getElementById('adm-obs').value.trim();
    const respNome = document.getElementById('adm-responsavel-nome').value.trim();

    let assRespPath = fichaAtual.assinatura_responsavel_path || '';
    let assRespEm = fichaAtual.assinado_responsavel_em || null;

    if (sigResponsavelCtrl && sigResponsavelCtrl.temAssinatura()) {
      const blob = await sigResponsavelCtrl.toBlob();
      const pastaBase = (fichaAtual.assinatura_candidato_path || fichaAtual.id).split('/')[0];
      assRespPath = `${pastaBase}/assinatura_responsavel_${Date.now()}.png`;
      const { error: upErr } = await sb.storage
        .from(BUCKET_COLETAS)
        .upload(assRespPath, blob, { contentType: 'image/png', upsert: true });
      if (upErr) throw upErr;
      assRespEm = new Date().toISOString();
      signedUrlsAtuais.assResponsavel = await getSignedUrl(assRespPath);
    }

    let novoStatus = 'aguardando_empresa';
    if (empresa && assRespPath) {
      novoStatus = 'concluido';
    } else if (empresa) {
      novoStatus = 'aguardando_assinatura';
    }

    const updates = {
      empresa,
      data_admissao: dataAdmissao,
      funcao,
      sindicato,
      contrato_experiencia_dias: expDias,
      salario,
      horario_trabalho_inicio: horIni,
      horario_trabalho_fim: horFim,
      horario_intervalo_inicio: intIni,
      horario_intervalo_fim: intFim,
      horario_sabado_inicio: sabIni,
      horario_sabado_fim: sabFim,
      observacoes_admin: obs,
      responsavel_id: currentUser?.id || null,
      responsavel_nome: respNome,
      assinatura_responsavel_path: assRespPath,
      assinado_responsavel_em: assRespEm,
      status: novoStatus
    };

    const { data, error } = await sb
      .from('coletas_admissao')
      .update(updates)
      .eq('id', fichaAtual.id)
      .select()
      .single();

    if (error) throw error;

    fichaAtual = data;
    const idx = fichasCache.findIndex((x) => x.id === data.id);
    if (idx >= 0) fichasCache[idx] = data;

    showToast('Dados da empresa e assinatura salvos com sucesso!');
    await abrirDetalheFicha(data.id);
    renderListaFichasAdmin();
  } catch (err) {
    console.error('Erro ao salvar:', err);
    showToast('Erro ao salvar: ' + (err.message || 'verifique suas permissões.'));
  } finally {
    btn.disabled = false;
  }
}

async function excluirFichaAtual() {
  if (!fichaAtual) return;
  if (!confirm(`Tem certeza que deseja excluir permanentemente a ficha de ${fichaAtual.nome}?`)) {
    return;
  }

  try {
    const paths = [
      ...(fichaAtual.anexos || []).map((a) => a.path).filter(Boolean),
      fichaAtual.assinatura_candidato_path,
      fichaAtual.assinatura_responsavel_path
    ].filter(Boolean);

    if (paths.length) {
      await sb.storage.from(BUCKET_COLETAS).remove(paths);
    }

    const { error } = await sb
      .from('coletas_admissao')
      .delete()
      .eq('id', fichaAtual.id);

    if (error) throw error;

    fichasCache = fichasCache.filter((x) => x.id !== fichaAtual.id);
    fecharDetalheFicha();
    renderListaFichasAdmin();
    showToast('Ficha excluída.');
  } catch (err) {
    showToast('Erro ao excluir: ' + err.message);
  }
}

function baixarTodosAnexos() {
  const lista = signedUrlsAtuais.anexos || [];
  if (!lista.length) {
    showToast('Não há anexos nesta ficha.');
    return;
  }
  lista.forEach((ax, i) => {
    if (!ax.signedUrl) return;
    setTimeout(() => {
      const a = document.createElement('a');
      a.href = ax.signedUrl;
      a.download = ax.nomeArquivo || `anexo-${i + 1}`;
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }, i * 350);
  });
}

// ============================================================================
// IMPRESSÃO / GERAÇÃO DE PDF PARA CONTABILIDADE
// ============================================================================
async function imprimirPdfContabilidade() {
  if (!fichaAtual) return;

  const empresa = document.getElementById('adm-empresa').value.trim() || fichaAtual.empresa || '______________________________________';
  const dataAdm = formatDateBR(document.getElementById('adm-data-admissao').value || fichaAtual.data_admissao) || '____/____/______';
  const funcao = document.getElementById('adm-funcao').value.trim() || fichaAtual.funcao || '______________________';
  const sindicato = document.getElementById('adm-sindicato').value.trim() || fichaAtual.sindicato || '______________';
  const expDias = document.getElementById('adm-experiencia-dias').value || fichaAtual.contrato_experiencia_dias || '____';
  const salario = document.getElementById('adm-salario').value.trim() || fichaAtual.salario || '______________';
  const horIni = document.getElementById('adm-hor-ini').value || fichaAtual.horario_trabalho_inicio || '____';
  const horFim = document.getElementById('adm-hor-fim').value || fichaAtual.horario_trabalho_fim || '____';
  const intIni = document.getElementById('adm-int-ini').value || fichaAtual.horario_intervalo_inicio || '____';
  const intFim = document.getElementById('adm-int-fim').value || fichaAtual.horario_intervalo_fim || '____';
  const sabIni = document.getElementById('adm-sab-ini').value || fichaAtual.horario_sabado_inicio || '____';
  const sabFim = document.getElementById('adm-sab-fim').value || fichaAtual.horario_sabado_fim || '____';
  const respNome = document.getElementById('adm-responsavel-nome').value.trim() || fichaAtual.responsavel_nome || 'Responsável pela Empresa';

  const temCat = (catId) => (fichaAtual.anexos || []).some((a) => a.categoria === catId);

  // Usa assinatura já salva ou a desenhada agora no canvas
  let assRespSrc = signedUrlsAtuais.assResponsavel;
  if (sigResponsavelCtrl && sigResponsavelCtrl.temAssinatura()) {
    assRespSrc = sigResponsavelCtrl.toDataURL();
  }
  const assCandSrc = signedUrlsAtuais.assCandidato;

  const chk = (ok) => `<span class="print-chk-box">${ok ? 'X' : '&nbsp;'}</span>`;

  const paginaFichaHtml = `
    <div class="print-ficha-page">
      <div class="print-empresa-row">
        EMPRESA: <span style="font-weight:400;">${escapeHTML(empresa)}</span>
        <span style="float:right;font-size:8.5pt;font-weight:400;">Protocolo: ${escapeHTML(fichaAtual.protocolo)}</span>
      </div>

      <div class="print-title">COLETA DE DADOS PARA REGISTRO / DECLARAÇÃO</div>

      <div class="print-apresentar-title">Apresentar:</div>
      <ul class="print-checklist">
        <li>${chk(temCat('ctps'))} <span>Carteira de Trabalho original, e também Xérox da pág. Da foto/Verso e dos Últimos Registros.</span></li>
        <li>${chk(temCat('aso'))} <span>Atestado Médico Admissional c/ Médico Trabalho credenciado pelo MTE <em>(Consultar o Contador para definição de função - em conformidade com CBO)</em></span></li>
        <li>${chk(temCat('foto_3x4'))} <span>1 Foto 3 x 4</span></li>
        <li>${chk(temCat('cpf_doc') || temCat('docs_pessoais'))} <span>Xeróx do CPF (${escapeHTML(fichaAtual.cpf || '—')})</span></li>
        <li>${chk(temCat('rg_doc') || temCat('docs_pessoais'))} <span>Xeróx da Identidade (RG/CNH)</span></li>
        <li>${chk(temCat('titulo_eleitor') || temCat('docs_pessoais'))} <span>Xeróx do Título de Eleitor</span></li>
        <li>${chk(temCat('cartao_cidadao'))} <span>Xeróx do Cartão do Cidadão (Caso já possua)</span></li>
      </ul>

      <div class="print-main-box">
        <div class="print-line">
          <div class="print-field">Nome: <span class="print-val">${escapeHTML(fichaAtual.nome)}</span></div>
        </div>
        <div class="print-line">
          <div class="print-field" style="flex:2;">Endereço: <span class="print-val">${escapeHTML(fichaAtual.endereco)}</span></div>
          <div class="print-field">Bairro: <span class="print-val">${escapeHTML(fichaAtual.bairro)}</span></div>
        </div>
        <div class="print-line">
          <div class="print-field">Fone: <span class="print-val">${escapeHTML(fichaAtual.fone)}</span></div>
          <div class="print-field">Cidade: <span class="print-val">${escapeHTML(fichaAtual.cidade)}</span></div>
          <div class="print-field" style="max-width:70px;">UF: <span class="print-val">${escapeHTML(fichaAtual.uf)}</span></div>
        </div>

        <div class="print-line">
          <div class="print-field">Data admissão: <span class="print-val">${escapeHTML(dataAdm)}</span></div>
          <div class="print-field">Função: <span class="print-val">${escapeHTML(funcao)}</span></div>
          <div class="print-field">Sindicato: <span class="print-val">${escapeHTML(sindicato)}</span></div>
        </div>

        <div class="print-line">
          <div class="print-field">
            Solicito o desconto da Contribuição Sindical na admissão e Futuras Anuais?
            <strong>(${fichaAtual.contribuicao_sindical ? 'X' : ' '}) SIM</strong>
            <strong>(${!fichaAtual.contribuicao_sindical ? 'X' : ' '}) NÃO</strong>
          </div>
        </div>

        <div class="print-line">
          <div class="print-field">
            Está recebendo Seguro Desemprego? <span class="print-val">${fichaAtual.recebendo_seguro_desemprego ? 'Sim' : 'Não'}</span>
            &nbsp;ou Deu entrada e não recebeu ainda? <span class="print-val">${fichaAtual.deu_entrada_seguro_desemprego ? 'Sim' : 'Não'}</span>
          </div>
        </div>

        <div class="print-line">
          <div class="print-field">
            Quantas vezes já recebeu Seguro Desemprego:
            01 [${fichaAtual.vezes_seguro_desemprego === '01' ? 'X' : ' '}] &nbsp;
            02 [${fichaAtual.vezes_seguro_desemprego === '02' ? 'X' : ' '}] &nbsp;
            03 [${fichaAtual.vezes_seguro_desemprego === '03' ? 'X' : ' '}] &nbsp;
            Nenhuma [${fichaAtual.vezes_seguro_desemprego === '0' ? 'X' : ' '}]
          </div>
        </div>

        <div class="print-line">
          <div class="print-field">Se Contrato por experiência - Período: <span class="print-val">${escapeHTML(expDias)}</span> Dias</div>
        </div>

        <div class="print-line">
          <div class="print-field">
            Horário Trabalho das: <span class="print-val">${escapeHTML(horIni)}</span> às <span class="print-val">${escapeHTML(horFim)}</span>.
            Intervalo: <span class="print-val">${escapeHTML(intIni)}</span> às <span class="print-val">${escapeHTML(intFim)}</span>
            // Sáb: <span class="print-val">${escapeHTML(sabIni)}</span> às <span class="print-val">${escapeHTML(sabFim)}</span>
          </div>
        </div>

        <div class="print-line">
          <div class="print-field">Escolaridade: <span class="print-val">${escapeHTML(fichaAtual.escolaridade || '—')}</span></div>
          <div class="print-field">Salário: R$ <span class="print-val">${escapeHTML(salario)}</span></div>
        </div>

        <div class="print-line">
          <div class="print-field">
            Estado Civil:
            (${fichaAtual.estado_civil === 'casado' ? 'X' : ' '}) casado
            (${fichaAtual.estado_civil === 'solteiro' ? 'X' : ' '}) solteiro
            (${fichaAtual.estado_civil === 'outros' ? 'X' : ' '}) outros
            &nbsp; Nome cônjuge: <span class="print-val">${escapeHTML(fichaAtual.nome_conjuge || '—')}</span>
          </div>
        </div>

        <div class="print-line">
          <div class="print-field">
            Tem filhos menores de 14 anos: <span class="print-val">${fichaAtual.tem_filhos_menores_14 ? `Sim (${fichaAtual.qtd_filhos_menores_14})` : 'Não'}</span>
            &nbsp; Até 14 anos e em idade escolar: <span class="print-val">${fichaAtual.filhos_idade_escolar ? `Sim (${fichaAtual.qtd_filhos_idade_escolar})` : 'Não'}</span>
          </div>
        </div>

        <div class="print-filhos-box">
          <strong><u>Se possuir filhos menores de 14 anos e salário até R$ 1.425,50, apresentar também:</u></strong>
          <ul class="print-checklist" style="margin:4px 0 0;">
            <li>${chk(temCat('filhos_cpf_certidao'))} <span>Xérox Do CPF e da Certidão de Nascimento</span></li>
            <li>${chk(temCat('filhos_vacina'))} <span>Xérox do cartão de vacina do filho ou dependente COM IDADE ATÉ 06 ANOS</span></li>
            <li>${chk(temCat('filhos_escolar'))} <span>Atestado de Frequência escolar para filhos em idade escolar (a partir de 7 anos)</span></li>
          </ul>
        </div>

        <div class="print-line">
          <div class="print-field">
            Tem outros vínculos empregatícios?
            (${fichaAtual.outros_vinculos_empregaticios ? 'X' : ' '}) Sim
            (${!fichaAtual.outros_vinculos_empregaticios ? 'X' : ' '}) Não
          </div>
        </div>

        <div class="print-declaracao">
          <strong>DECLARO</strong> sob as penas da lei que, se porventura houver outro vínculo de emprego simultâneo,
          obrigo-me a manter meu empregador informado para efeitos de retenção de INSS na alíquota correspondente,
          bem como reafirmo minha opção quanto ao desconto da contribuição sindical assinalada acima.
        </div>

        <div class="print-signatures-row">
          <div class="print-sig-col">
            ${assCandSrc ? `<img src="${assCandSrc}" class="print-sig-img" alt="Assinatura Empregado" />` : '<div style="height:54px;"></div>'}
            <div class="print-sig-line">Assinatura Empregado (${escapeHTML(fichaAtual.nome)})</div>
            <div class="print-sig-meta">${fichaAtual.assinado_candidato_em ? `Assinado em ${formatDateTimeBR(fichaAtual.assinado_candidato_em)}` : ''}</div>
          </div>

          <div class="print-sig-col">
            ${assRespSrc ? `<img src="${assRespSrc}" class="print-sig-img" alt="Assinatura Responsável" />` : '<div style="height:54px;"></div>'}
            <div class="print-sig-line">Assinatura Responsável (${escapeHTML(respNome)})</div>
            <div class="print-sig-meta">${fichaAtual.assinado_responsavel_em ? `Assinado em ${formatDateTimeBR(fichaAtual.assinado_responsavel_em)}` : ''}</div>
          </div>
        </div>
      </div>
    </div>
  `;

  const anexosPagesHtml = (signedUrlsAtuais.anexos || [])
    .map((ax, idx) => {
      const isImg = String(ax.mimeType || '').startsWith('image/');
      return `
        <div class="print-anexo-page">
          <div class="print-anexo-header">
            <span><strong>Anexo ${idx + 1}:</strong> ${escapeHTML(ax.categoriaLabel || ax.categoria)}</span>
            <span>${escapeHTML(fichaAtual.nome)} • ${escapeHTML(fichaAtual.protocolo)}</span>
          </div>
          ${
            isImg && ax.signedUrl
              ? `<img src="${ax.signedUrl}" class="print-anexo-img" alt="${escapeHTML(ax.categoriaLabel)}" />`
              : `<div class="print-anexo-pdf-notice">
                   <strong>Arquivo em PDF anexado digitalmente:</strong><br/>
                   ${escapeHTML(ax.nomeArquivo)}<br/><br/>
                   <em>Baixe este arquivo PDF pelo botão "Baixar Anexos" no painel administrativo para enviar junto à contabilidade.</em>
                 </div>`
          }
        </div>
      `;
    })
    .join('');

  const printArea = document.getElementById('print-area');
  printArea.innerHTML = paginaFichaHtml + anexosPagesHtml;

  // Aguarda carregamento de todas as imagens na área de impressão antes de chamar window.print()
  const imgs = Array.from(printArea.querySelectorAll('img'));
  if (imgs.length) {
    showToast('Preparando documento e anexos para impressão/PDF...');
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise((res) => {
            if (img.complete) return res();
            img.onload = res;
            img.onerror = res;
            setTimeout(res, 6000);
          })
      )
    );
  }

  window.print();
}

// ============================================================================
// INICIALIZAÇÃO E EVENTOS
// ============================================================================
function init() {
  renderTodosBlocosDocumentos();
  sigCandidatoCtrl = criarControladorAssinatura('canvas-ass-candidato');
  sigResponsavelCtrl = criarControladorAssinatura('canvas-ass-responsavel');

  // Máscaras
  document.getElementById('f-cpf')?.addEventListener('input', (e) => {
    e.target.value = aplicarMascaraCPF(e.target.value);
  });
  document.getElementById('f-fone')?.addEventListener('input', (e) => {
    e.target.value = aplicarMascaraTelefone(e.target.value);
  });

  // Filhos condicional
  document.querySelectorAll('input[name="tem_filhos_14"]').forEach((r) => {
    r.addEventListener('change', (e) => {
      document.getElementById('filhos-detalhes-box').classList.toggle('cd-hidden', e.target.value !== 'sim');
    });
  });
  document.querySelectorAll('input[name="filhos_escolar"]').forEach((r) => {
    r.addEventListener('change', (e) => {
      document.getElementById('wrap-qtd-escolar').classList.toggle('cd-hidden', e.target.value !== 'sim');
    });
  });

  // Delegação de eventos para upload/remoção/lightbox de documentos
  document.addEventListener('change', (e) => {
    const input = e.target.closest('input[data-upload-cat]');
    if (!input) return;
    handleSelecaoArquivos(input.dataset.uploadCat, input.files);
    input.value = '';
  });

  document.addEventListener('click', (e) => {
    const remBtn = e.target.closest('[data-remove-cat]');
    if (remBtn) {
      removerArquivoSelecionado(remBtn.dataset.removeCat, remBtn.dataset.removeId);
      return;
    }

    const lbImg = e.target.closest('[data-lightbox-src]');
    if (lbImg) {
      document.getElementById('lightbox-img').src = lbImg.dataset.lightboxSrc;
      document.getElementById('lightbox-caption').textContent = lbImg.dataset.lightboxCap || '';
      document.getElementById('img-lightbox').classList.remove('cd-hidden');
      return;
    }

    const fichaRow = e.target.closest('[data-open-ficha]');
    if (fichaRow) {
      abrirDetalheFicha(fichaRow.dataset.openFicha);
    }
  });

  // Lightbox fechar
  document.getElementById('lightbox-close')?.addEventListener('click', () => {
    document.getElementById('img-lightbox').classList.add('cd-hidden');
  });
  document.getElementById('img-lightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'img-lightbox') {
      document.getElementById('img-lightbox').classList.add('cd-hidden');
    }
  });

  // Limpar assinaturas
  document.getElementById('btn-limpar-ass-cand')?.addEventListener('click', () => sigCandidatoCtrl?.limpar());
  document.getElementById('btn-limpar-ass-resp')?.addEventListener('click', () => sigResponsavelCtrl?.limpar());
  document.getElementById('btn-reassinar-resp')?.addEventListener('click', () => {
    document.getElementById('det-ass-resp-existente').classList.add('cd-hidden');
    document.getElementById('det-ass-resp-canvas-wrap').classList.remove('cd-hidden');
    document.getElementById('btn-reassinar-resp').classList.add('cd-hidden');
  });

  // Envio formulário candidato
  document.getElementById('coleta-form')?.addEventListener('submit', enviarFormularioCandidato);
  document.getElementById('btn-nova-ficha')?.addEventListener('click', resetarFormularioCandidato);

  // Alternância Admin / Candidato
  document.getElementById('btn-toggle-admin')?.addEventListener('click', () => {
    const adminVisible = !document.getElementById('admin-view').classList.contains('cd-hidden');
    if (adminVisible) abrirModoCandidato();
    else abrirModoAdmin();
  });
  document.getElementById('btn-voltar-candidato-login')?.addEventListener('click', abrirModoCandidato);
  document.getElementById('btn-voltar-form')?.addEventListener('click', abrirModoCandidato);

  // Login e ações Admin
  document.getElementById('admin-login-form')?.addEventListener('submit', loginAdmin);
  document.getElementById('btn-atualizar-lista')?.addEventListener('click', carregarFichasAdmin);
  document.getElementById('btn-adm-logout')?.addEventListener('click', async () => {
    await sb.auth.signOut();
    abrirModoCandidato();
    showToast('Sessão encerrada.');
  });

  document.querySelectorAll('.cd-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cd-filter-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      filtroStatusAtual = btn.dataset.status || 'todos';
      renderListaFichasAdmin();
    });
  });
  document.getElementById('adm-search')?.addEventListener('input', renderListaFichasAdmin);

  document.getElementById('btn-fechar-detalhe')?.addEventListener('click', fecharDetalheFicha);
  document.getElementById('btn-preset-empresa')?.addEventListener('click', () => {
    document.getElementById('adm-empresa').value = 'Pastelaria Doce Vício';
  });
  document.getElementById('btn-salvar-admin')?.addEventListener('click', salvarDadosAdmin);
  document.getElementById('btn-excluir-ficha')?.addEventListener('click', excluirFichaAtual);
  document.getElementById('btn-baixar-anexos')?.addEventListener('click', baixarTodosAnexos);
  document.getElementById('btn-imprimir-pdf')?.addEventListener('click', imprimirPdfContabilidade);

  // Se vier ?admin=1 na URL, abre direto o painel RH
  const params = new URLSearchParams(window.location.search);
  if (params.get('admin') === '1') {
    abrirModoAdmin();
  }

  if (window.lucide) window.lucide.createIcons();
}

document.addEventListener('DOMContentLoaded', init);
