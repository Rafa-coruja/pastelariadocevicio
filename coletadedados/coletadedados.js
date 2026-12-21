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
    titulo: 'Carteira de Trabalho Digital (Completa) ou Física',
    descricao: 'Carteira de Trabalho Digital impressa completa ou a física com cópia (foto/verso/últimos registros).',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'aso',
    titulo: 'Exame Médico Admissional (ASO)',
    descricao: 'Obrigatório.',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'cartao_cidadao',
    titulo: 'Cartão do PIS',
    descricao: 'Se não possuir, enviar o número anotado na CTPS, Meu INSS, App Caixa ou pelo 0800-726-0101.',
    obrigatorio: false,
    capture: 'environment'
  },
  {
    id: 'cpf_doc',
    titulo: 'CPF (Cópia / Foto)',
    descricao: 'Foto ou arquivo do CPF.',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'rg_doc',
    titulo: 'RG / Identidade (Cópia / Foto)',
    descricao: 'Tire foto ou anexe frente e verso (1ª e 2ª página).',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'titulo_eleitor',
    titulo: 'Título de Eleitor (Cópia / Foto)',
    descricao: 'Foto ou PDF do Título de Eleitor (ou e-Título).',
    obrigatorio: true,
    capture: 'environment'
  },
  {
    id: 'foto_3x4',
    titulo: '01 Foto 3x4',
    descricao: 'Tire uma foto nítida de rosto com fundo claro ou anexe sua foto 3x4.',
    obrigatorio: true,
    capture: 'user'
  }
];

const DOCS_FILHOS = [
  {
    id: 'certidao_casamento',
    titulo: 'Certidão de Casamento',
    descricao: 'Obrigatório apenas se o cônjuge for dependente.',
    obrigatorio: false,
    capture: 'environment'
  },
  {
    id: 'filhos_cpf_certidao',
    titulo: 'Certidão de Nascimento (Filhos menores de 14 anos)',
    descricao: 'Cópia/foto da Certidão de Nascimento de cada filho menor de 14 anos.',
    obrigatorio: false,
    capture: 'environment'
  },
  {
    id: 'filhos_vacina',
    titulo: 'Comprovante de Vacinação (Filhos até 07 anos)',
    descricao: 'Cópia/foto do cartão de vacinação de filhos até 07 anos de idade.',
    obrigatorio: false,
    capture: 'environment'
  },
  {
    id: 'filhos_escolar',
    titulo: 'Declaração de Frequência à Escola (a partir de 07 anos)',
    descricao: 'Para filhos em idade escolar a partir dos 07 anos de idade.',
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

function aplicarMascaraCEP(valor) {
  const d = String(valor || '').replace(/\D/g, '').slice(0, 8);
  return d.replace(/(\d{5})(\d)/, '$1-$2');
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
  const numero = document.getElementById('f-numero').value.trim();
  const complemento = document.getElementById('f-complemento').value.trim();
  const cep = document.getElementById('f-cep').value.trim();
  const bairro = document.getElementById('f-bairro').value.trim();
  const cidade = document.getElementById('f-cidade').value.trim();
  const uf = document.getElementById('f-uf').value.trim();
  const escolaridade = document.getElementById('f-escolaridade').value.trim();
  const idadeRaw = document.getElementById('f-idade').value;
  const idadeAtual = idadeRaw ? Number(idadeRaw) : null;
  const raca = document.querySelector('input[name="autodeclaracao_raca"]:checked')?.value || '';
  const estadoCivil = document.querySelector('input[name="estado_civil"]:checked')?.value || 'solteiro';
  const nomeConjuge = document.getElementById('f-conjuge').value.trim();

  const contribSindical = document.querySelector('input[name="contribuicao_sindical"]:checked')?.value === 'sim';
  const vezesSeguro = document.querySelector('input[name="vezes_seguro"]:checked')?.value || '0';
  const outrosVinculos = document.querySelector('input[name="outros_vinculos"]:checked')?.value === 'sim';

  const possuiDependentes = document.querySelector('input[name="possui_dependentes"]:checked')?.value === 'sim';
  const depConjuge = possuiDependentes && document.getElementById('f-dep-conjuge').checked;
  const depFilhos = possuiDependentes && document.getElementById('f-dep-filhos').checked;
  const qtdFilhos14 = depFilhos ? Number(document.getElementById('f-qtd-filhos-14').value || 0) : 0;
  const declaracaoAceita = document.getElementById('f-declaracao').checked;

  // Validações
  if (!nome || !cpf || !fone || !endereco || !numero || !cep || !bairro || !cidade || !uf || !escolaridade || !idadeAtual) {
    showToast('Preencha todos os campos obrigatórios de Dados Pessoais.');
    return;
  }

  if (!raca) {
    showToast('Selecione sua Autodeclaração Étnico-Racial.');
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
      numero,
      complemento,
      cep,
      bairro,
      fone,
      cidade,
      uf,
      escolaridade,
      idade_atual: idadeAtual,
      autodeclaracao_etnico_racial: raca,
      estado_civil: estadoCivil,
      nome_conjuge: nomeConjuge,
      contribuicao_sindical: contribSindical,
      recebendo_seguro_desemprego: false,
      deu_entrada_seguro_desemprego: false,
      vezes_seguro_desemprego: vezesSeguro,
      possui_dependentes: possuiDependentes,
      dependente_conjuge: depConjuge,
      dependente_filhos: depFilhos,
      tem_filhos_menores_14: depFilhos && qtdFilhos14 > 0,
      qtd_filhos_menores_14: qtdFilhos14,
      filhos_idade_escolar: false,
      qtd_filhos_idade_escolar: 0,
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
  document.getElementById('dependentes-detalhes-box').classList.add('cd-hidden');
  document.getElementById('filhos-qtd-wrap').classList.add('cd-hidden');
  atualizarPreviewDeclaracao();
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
  document.getElementById('adm-salario').value = ficha.salario || '';
  document.getElementById('adm-experiencia-tipo').value = ficha.contrato_experiencia_tipo || '';
  document.getElementById('adm-hor-ini').value = ficha.horario_trabalho_inicio || '';
  document.getElementById('adm-hor-fim').value = ficha.horario_trabalho_fim || '';
  document.getElementById('adm-int-ini').value = ficha.horario_intervalo_inicio || '';
  document.getElementById('adm-int-fim').value = ficha.horario_intervalo_fim || '';
  document.getElementById('adm-sab-ini').value = ficha.horario_sabado_inicio || '';
  document.getElementById('adm-sab-fim').value = ficha.horario_sabado_fim || '';
  document.getElementById('adm-nao-sabado').checked = Boolean(ficha.nao_trabalha_sabados);
  document.getElementById('adm-cod-sindicato').value = ficha.cod_sindicato || '';
  document.getElementById('adm-cod-jornada').value = ficha.cod_jornada || '';
  document.getElementById('adm-cod-horario').value = ficha.cod_horario || '';
  document.getElementById('adm-obs').value = ficha.observacoes_admin || '';
  document.getElementById('adm-responsavel-nome').value =
    ficha.responsavel_nome || currentProfile?.nome || '';

  // Resumo candidato
  const depsTexto = ficha.possui_dependentes
    ? [ficha.dependente_conjuge ? 'Cônjuge' : '', ficha.dependente_filhos ? `Filhos (${ficha.qtd_filhos_menores_14 || 0} < 14a)` : '']
        .filter(Boolean)
        .join(', ') || 'Sim'
    : 'Não';

  const resumoItens = [
    ['Nome', ficha.nome],
    ['CPF', ficha.cpf || '—'],
    ['Telefone', ficha.fone],
    ['Endereço', `${ficha.endereco}${ficha.numero ? `, Nº ${ficha.numero}` : ''}${ficha.complemento ? ` (${ficha.complemento})` : ''}`],
    ['CEP / Bairro', `${ficha.cep || '—'} • ${ficha.bairro}`],
    ['Cidade / UF', `${ficha.cidade} / ${ficha.uf}`],
    ['Autodeclaração Étnico-Racial', ficha.autodeclaracao_etnico_racial || '—'],
    ['Grau de Instrução', ficha.escolaridade || '—'],
    ['Idade Atual', ficha.idade_atual ? `${ficha.idade_atual} anos` : '—'],
    ['Estado Civil', `${ficha.estado_civil}${ficha.nome_conjuge ? ` (${ficha.nome_conjuge})` : ''}`],
    ['Contribuição Sindical', ficha.contribuicao_sindical ? 'SIM' : 'NÃO'],
    ['Vezes Seg. Desemprego', ficha.vezes_seguro_desemprego || '0'],
    ['Dependentes', depsTexto],
    ['Outros vínculos', ficha.outros_vinculos_empregaticios ? 'SIM' : 'NÃO']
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
    const salario = document.getElementById('adm-salario').value.trim();
    const expTipo = document.getElementById('adm-experiencia-tipo').value;
    const horIni = document.getElementById('adm-hor-ini').value;
    const horFim = document.getElementById('adm-hor-fim').value;
    const intIni = document.getElementById('adm-int-ini').value;
    const intFim = document.getElementById('adm-int-fim').value;
    const sabIni = document.getElementById('adm-sab-ini').value;
    const sabFim = document.getElementById('adm-sab-fim').value;
    const naoSabado = document.getElementById('adm-nao-sabado').checked;
    const codSindicato = document.getElementById('adm-cod-sindicato').value.trim();
    const codJornada = document.getElementById('adm-cod-jornada').value.trim();
    const codHorario = document.getElementById('adm-cod-horario').value.trim();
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
      contrato_experiencia_tipo: expTipo,
      salario,
      horario_trabalho_inicio: horIni,
      horario_trabalho_fim: horFim,
      horario_intervalo_inicio: intIni,
      horario_intervalo_fim: intFim,
      horario_sabado_inicio: sabIni,
      horario_sabado_fim: sabFim,
      nao_trabalha_sabados: naoSabado,
      cod_sindicato: codSindicato,
      cod_jornada: codJornada,
      cod_horario: codHorario,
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
  const dataAdm = formatDateBR(document.getElementById('adm-data-admissao').value || fichaAtual.data_admissao) || '____ - ____ - ______';
  const funcao = document.getElementById('adm-funcao').value.trim() || fichaAtual.funcao || '______________________';
  const salario = document.getElementById('adm-salario').value.trim() || fichaAtual.salario || '______________';
  const expTipo = document.getElementById('adm-experiencia-tipo').value || fichaAtual.contrato_experiencia_tipo || '';
  const horIni = document.getElementById('adm-hor-ini').value || fichaAtual.horario_trabalho_inicio || '____';
  const horFim = document.getElementById('adm-hor-fim').value || fichaAtual.horario_trabalho_fim || '____';
  const intIni = document.getElementById('adm-int-ini').value || fichaAtual.horario_intervalo_inicio || '____';
  const intFim = document.getElementById('adm-int-fim').value || fichaAtual.horario_intervalo_fim || '____';
  const sabIni = document.getElementById('adm-sab-ini').value || fichaAtual.horario_sabado_inicio || '____';
  const sabFim = document.getElementById('adm-sab-fim').value || fichaAtual.horario_sabado_fim || '____';
  const naoSabado = document.getElementById('adm-nao-sabado').checked;
  const codSind = document.getElementById('adm-cod-sindicato').value.trim() || fichaAtual.cod_sindicato || '________';
  const codJorn = document.getElementById('adm-cod-jornada').value.trim() || fichaAtual.cod_jornada || '________';
  const codHor = document.getElementById('adm-cod-horario').value.trim() || fichaAtual.cod_horario || '________';
  const respNome = document.getElementById('adm-responsavel-nome').value.trim() || fichaAtual.responsavel_nome || 'Responsável pela Empresa';

  const temCat = (catId) => (fichaAtual.anexos || []).some((a) => a.categoria === catId);

  let assRespSrc = signedUrlsAtuais.assResponsavel;
  if (sigResponsavelCtrl && sigResponsavelCtrl.temAssinatura()) {
    assRespSrc = sigResponsavelCtrl.toDataURL();
  }
  const assCandSrc = signedUrlsAtuais.assCandidato;

  const chk = (ok) => `<span class="print-chk-box">${ok ? 'X' : '&nbsp;'}</span>`;
  const raca = fichaAtual.autodeclaracao_etnico_racial || '';
  const expSim = expTipo && expTipo !== 'nao';

  const pagina1Html = `
    <div class="print-ficha-page">
      <div class="print-empresa-row">
        EMPREGADOR: <span style="font-weight:400;">${escapeHTML(empresa)}</span>
        <span style="float:right;font-size:8pt;font-weight:400;">Protocolo: ${escapeHTML(fichaAtual.protocolo)}</span>
      </div>

      <div class="print-title">COLETA DE DADOS PARA REGISTRO E DECLARAÇÕES</div>
      <div class="print-subtitle">Procedimento para Admissão e informações úteis:</div>

      <p style="font-size:8.8pt;margin-bottom:5px;">
        Para registro de funcionários é necessário que seja providenciado o preenchimento total da Ficha Cadastral e os documentos abaixo citados:
      </p>

      <ul class="print-checklist">
        <li>${chk(temCat('ctps'))} <span>CARTEIRA DE TRABALHO DIGITAL IMPRESSA COMPLETA OU A FÍSICA COM CÓPIA;</span></li>
        <li>${chk(temCat('aso'))} <span>EXAME MÉDICO ADMISSIONAL (OBRIGATÓRIO);</span></li>
        <li>${chk(temCat('cartao_cidadao'))} <span>CARTÃO DO PIS (se não possuir, enviar o número anotado na CTPS, Meu INSS, App Caixa ou 0800-726-0101);</span></li>
        <li>${chk(temCat('cpf_doc') || temCat('docs_pessoais'))} <span>CPF (Cópia) — <strong>${escapeHTML(fichaAtual.cpf || '—')}</strong>;</span></li>
        <li>${chk(temCat('rg_doc') || temCat('docs_pessoais'))} <span>RG / IDENTIDADE (Cópia);</span></li>
        <li>${chk(temCat('certidao_casamento'))} <span>CERTIDÃO DE CASAMENTO (Se cônjuge for dependente) (Cópia);</span></li>
        <li>${chk(temCat('filhos_cpf_certidao'))} <span>CERTIDÃO DE NASCIMENTO (FILHOS MENORES DE 14 ANOS) (Cópia);</span></li>
        <li>${chk(temCat('filhos_vacina'))} <span>COMPROVANTE DE VACINAÇÃO DE FILHOS ATÉ 07 ANOS DE IDADE (Cópia);</span></li>
        <li>${chk(temCat('filhos_escolar'))} <span>DECLARAÇÃO DE FREQUÊNCIA À ESCOLA DOS FILHOS A PARTIR DOS 07 ANOS DE IDADE;</span></li>
        <li>${chk(temCat('titulo_eleitor') || temCat('docs_pessoais'))} <span>TÍTULO DE ELEITOR (Cópia);</span></li>
        <li>${chk(temCat('foto_3x4'))} <span>01 FOTO 3X4;</span></li>
        <li>${chk(Boolean(assCandSrc))} <span>FICHA CADASTRAL TOTALMENTE PREENCHIDA E ASSINADA <em>no verso</em> (Obrigatório).</span></li>
      </ul>

      <div class="print-main-box">
        <div class="print-line">
          <div class="print-field">Nome: <span class="print-val">${escapeHTML(fichaAtual.nome)}</span></div>
        </div>
        <div class="print-line">
          <div class="print-field" style="flex:3;">Endereço: <span class="print-val">${escapeHTML(fichaAtual.endereco)}</span></div>
          <div class="print-field" style="max-width:95px;">Nº: <span class="print-val">${escapeHTML(fichaAtual.numero || '—')}</span></div>
        </div>
        <div class="print-line">
          <div class="print-field">Complemento: <span class="print-val">${escapeHTML(fichaAtual.complemento || '—')}</span></div>
          <div class="print-field">CEP: <span class="print-val">${escapeHTML(fichaAtual.cep || '—')}</span></div>
          <div class="print-field">Bairro: <span class="print-val">${escapeHTML(fichaAtual.bairro)}</span></div>
        </div>
        <div class="print-line">
          <div class="print-field">Cidade: <span class="print-val">${escapeHTML(fichaAtual.cidade)}</span></div>
          <div class="print-field" style="max-width:65px;">UF: <span class="print-val">${escapeHTML(fichaAtual.uf)}</span></div>
          <div class="print-field">Telefone: <span class="print-val">${escapeHTML(fichaAtual.fone)}</span></div>
        </div>

        <div class="print-line">
          <div class="print-field">
            Autodeclaração Étnico-Racial:
            (${raca === 'Branca' ? 'X' : ' '}) Branca &nbsp;
            (${raca === 'Preta' ? 'X' : ' '}) Preta &nbsp;
            (${raca === 'Parda' ? 'X' : ' '}) Parda &nbsp;
            (${raca === 'Amarela' ? 'X' : ' '}) Amarela &nbsp;
            (${raca === 'Indígena' ? 'X' : ' '}) Indígena
          </div>
        </div>

        <div class="print-line">
          <div class="print-field" style="flex:2;">Grau de Instrução: <span class="print-val">${escapeHTML(fichaAtual.escolaridade || '—')}</span></div>
          <div class="print-field">Idade Atual: <span class="print-val">${escapeHTML(fichaAtual.idade_atual || '—')}</span></div>
        </div>

        <div class="print-line">
          <div class="print-field">
            Quantas vezes já recebeu Seguro Desemprego:
            01 [${fichaAtual.vezes_seguro_desemprego === '01' ? 'X' : ' '}] &nbsp;
            02 [${fichaAtual.vezes_seguro_desemprego === '02' ? 'X' : ' '}] &nbsp;
            Mais de 03 [${fichaAtual.vezes_seguro_desemprego === 'Mais de 03' || fichaAtual.vezes_seguro_desemprego === '03' ? 'X' : ' '}] &nbsp;
            Nenhuma [${fichaAtual.vezes_seguro_desemprego === '0' ? 'X' : ' '}]
          </div>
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
            Solicito o desconto da Contribuição Sindical na admissão e Futuras Anuais?
            <strong>(${fichaAtual.contribuicao_sindical ? 'X' : ' '}) SIM</strong>
            <strong>(${!fichaAtual.contribuicao_sindical ? 'X' : ' '}) NÃO</strong>
          </div>
        </div>

        <div class="print-line">
          <div class="print-field">
            Possui Dependentes:
            (${fichaAtual.possui_dependentes ? 'X' : ' '}) SIM
            (${!fichaAtual.possui_dependentes ? 'X' : ' '}) NÃO
            &nbsp; <u>Se sim, Marcar quem:</u>
            (${fichaAtual.dependente_conjuge ? 'X' : ' '}) Cônjuge &nbsp;
            (${fichaAtual.dependente_filhos ? 'X' : ' '}) Filhos ${fichaAtual.qtd_filhos_menores_14 ? `(${fichaAtual.qtd_filhos_menores_14} < 14a)` : ''}
          </div>
        </div>

        <div class="print-empresa-section">
          <div class="print-empresa-title">PARA PREENCHIMENTO EXCLUSIVO PELA EMPRESA/CONTRATANTES (OBRIGATÓRIO)</div>
          <div class="print-line">
            <div class="print-field"><strong>HORÁRIO DE TRABALHO</strong></div>
            <div class="print-field">SALÁRIO CONTRATUAL: R$ <span class="print-val">${escapeHTML(salario)}</span></div>
          </div>
          <div class="print-line">
            <div class="print-field">
              SEG A SEXTA: ENTRADA: <span class="print-val">${escapeHTML(horIni)}</span> SAÍDA: <span class="print-val">${escapeHTML(horFim)}</span>
              &nbsp; INTERVALO ALMOÇO DAS <span class="print-val">${escapeHTML(intIni)}</span> ÀS <span class="print-val">${escapeHTML(intFim)}</span>
            </div>
          </div>
          <div class="print-line">
            <div class="print-field">
              SÁBADOS: ENTRADA: <span class="print-val">${naoSabado ? '—' : escapeHTML(sabIni)}</span>
              SAÍDA: <span class="print-val">${naoSabado ? '—' : escapeHTML(sabFim)}</span>
              &nbsp; (${naoSabado ? 'X' : ' '}) NÃO TRABALHA AOS SÁBADOS
            </div>
          </div>
          <div class="print-line">
            <div class="print-field">Data Admissão: <span class="print-val">${escapeHTML(dataAdm)}</span></div>
            <div class="print-field" style="flex:2;">Função/Cargo: <span class="print-val">${escapeHTML(funcao)}</span></div>
          </div>
          <div class="print-line">
            <div class="print-field">
              Contrato Experiência:
              (${expSim ? 'X' : ' '}) SIM
              (${expTipo === 'nao' ? 'X' : ' '}) NÃO —
              (${expTipo === '30+30' ? 'X' : ' '}) 30+30
              (${expTipo === '45+45' ? 'X' : ' '}) 45+45 /
              (${expTipo === '60' ? 'X' : ' '}) 60 dias /
              (${expTipo === '30' ? 'X' : ' '}) 30 dias
              (${expTipo === '45' ? 'X' : ' '}) 45 dias
            </div>
          </div>
        </div>

        <div class="print-contabilidade-box">
          <strong>PARA USO EXCLUSIVO DA CONTABILIDADE:</strong><br />
          Cód. Sindicato: <span class="print-val">${escapeHTML(codSind)}</span> &nbsp;&nbsp;
          Cód. Jornada: <span class="print-val">${escapeHTML(codJorn)}</span> &nbsp;&nbsp;
          Cód. Horário: <span class="print-val">${escapeHTML(codHor)}</span>
        </div>
      </div>
    </div>
  `;

  const pagina2Html = `
    <div class="print-page-2">
      <div class="print-decl-block">
        <h3>1- Declaração de Múltiplos Vínculos</h3>
        <p>
          Possui outros Vínculos Empregatícios em outros horários?
          &nbsp; <strong>(${fichaAtual.outros_vinculos_empregaticios ? 'X' : ' '}) SIM</strong>
          &nbsp; <strong>(${!fichaAtual.outros_vinculos_empregaticios ? 'X' : ' '}) NÃO</strong>
        </p>
        <p>
          <em>DECLARO, sob as penas da lei que, se porventura houver outro vínculo de emprego simultâneo, obrigo-me a
          manter meu empregador informado para efeitos de retenção de INSS na alíquota correspondente.</em>
        </p>
      </div>

      <div class="print-decl-block">
        <h3>
          2 - AUTODECLARAÇÃO ÉTNICO-RACIAL<br />
          <span style="font-weight:400;font-size:9.8pt;">(conforme artigo 39 da Lei nº 12.288/2010 e Portaria MTE nº 3.784/2023)</span>
        </h3>
        <p>
          Eu, <span class="print-val">${escapeHTML(fichaAtual.nome)}</span>, inscrito(a) no CPF nº
          <span class="print-val">${escapeHTML(fichaAtual.cpf || '—')}</span>,
          AUTODECLARO, sob as penas da Lei, minha raça/etnia como sendo o indicado na página 1 acima
          (<strong>${escapeHTML(raca || '—')}</strong>).
        </p>
        <p>
          Igualmente, registro meu consentimento para a empresa inserir esse dado nos registros trabalhistas exigidos
          por lei, conforme a previsão do artigo 7º da Lei nº 13.709/2018.
        </p>
        <p>
          O termo acima está em sintonia com a exigência do artigo 39 da Lei nº 12.228/2010, alterada pela Lei nº
          14.553/2023 e pela Portaria MTE nº 3.784/2023.
        </p>
      </div>

      <div class="print-signatures-row" style="margin-top:45px;">
        <div class="print-sig-col">
          ${assCandSrc ? `<img src="${assCandSrc}" class="print-sig-img" alt="Assinatura Empregado(a)" />` : '<div style="height:54px;"></div>'}
          <div class="print-sig-line">Empregado(a) — ${escapeHTML(fichaAtual.nome)}</div>
          <div class="print-sig-meta">${fichaAtual.assinado_candidato_em ? `Assinado digitalmente em ${formatDateTimeBR(fichaAtual.assinado_candidato_em)}` : ''}</div>
        </div>

        <div class="print-sig-col">
          ${assRespSrc ? `<img src="${assRespSrc}" class="print-sig-img" alt="Assinatura Responsável" />` : '<div style="height:54px;"></div>'}
          <div class="print-sig-line">Responsável / Empregador (${escapeHTML(respNome)})</div>
          <div class="print-sig-meta">${fichaAtual.assinado_responsavel_em ? `Assinado digitalmente em ${formatDateTimeBR(fichaAtual.assinado_responsavel_em)}` : ''}</div>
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
  printArea.innerHTML = pagina1Html + pagina2Html + anexosPagesHtml;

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
function atualizarPreviewDeclaracao() {
  const nome = document.getElementById('f-nome')?.value.trim() || '[seu nome]';
  const cpf = document.getElementById('f-cpf')?.value.trim() || '[seu CPF]';
  const raca = document.querySelector('input[name="autodeclaracao_raca"]:checked')?.value || '[selecione acima]';
  const elNome = document.getElementById('decl-nome-preview');
  const elCpf = document.getElementById('decl-cpf-preview');
  const elRaca = document.getElementById('decl-raca-preview');
  if (elNome) elNome.textContent = nome;
  if (elCpf) elCpf.textContent = cpf;
  if (elRaca) elRaca.textContent = raca;
}

function init() {
  renderTodosBlocosDocumentos();
  sigCandidatoCtrl = criarControladorAssinatura('canvas-ass-candidato');
  sigResponsavelCtrl = criarControladorAssinatura('canvas-ass-responsavel');

  // Máscaras e preview da Declaração 2
  document.getElementById('f-nome')?.addEventListener('input', atualizarPreviewDeclaracao);
  document.getElementById('f-cpf')?.addEventListener('input', (e) => {
    e.target.value = aplicarMascaraCPF(e.target.value);
    atualizarPreviewDeclaracao();
  });
  document.getElementById('f-cep')?.addEventListener('input', (e) => {
    e.target.value = aplicarMascaraCEP(e.target.value);
  });
  document.getElementById('f-fone')?.addEventListener('input', (e) => {
    e.target.value = aplicarMascaraTelefone(e.target.value);
  });
  document.querySelectorAll('input[name="autodeclaracao_raca"]').forEach((r) => {
    r.addEventListener('change', atualizarPreviewDeclaracao);
  });

  // Dependentes condicional
  document.querySelectorAll('input[name="possui_dependentes"]').forEach((r) => {
    r.addEventListener('change', (e) => {
      document.getElementById('dependentes-detalhes-box').classList.toggle('cd-hidden', e.target.value !== 'sim');
    });
  });
  document.getElementById('f-dep-filhos')?.addEventListener('change', (e) => {
    document.getElementById('filhos-qtd-wrap').classList.toggle('cd-hidden', !e.target.checked);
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
