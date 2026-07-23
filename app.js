const QUESTIONS = window.PCPR_QUESTIONS || [];
const STORAGE_KEY = 'pcpr_simulado_v6';
const LOCAL_RANKING_KEY = 'pcpr_ranking_local_v6';
const LOCAL_EVENTS_KEY = 'pcpr_eventos_locais_v6';
const DISCIPLINES = [...new Set(QUESTIONS.map((q) => q.discipline))];

const initialState = () => ({
  candidate: '',
  mode: 'training',
  answers: {},
  revealed: {},
  bookmarks: {},
  notes: {},
  current: 0,
  startedAt: null,
  elapsed: 0,
  elapsedBase: 0,
  finished: false,
  reviewing: false,
  audioEnabled: true,
  startDiscipline: DISCIPLINES[0] || ''
});

let state = initialState();
let timerId = null;
let notesTimer = null;
let cachedSupabase = null;
const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[char]));
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && typeof saved === 'object') state = { ...initialState(), ...saved };
  } catch (error) {
    console.warn('Não foi possível carregar o progresso salvo.', error);
  }
}

function saveState() {
  if (!state.finished) state.elapsed = getElapsed();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function clearSavedAttempt() {
  localStorage.removeItem(STORAGE_KEY);
}

function getElapsed() {
  if (!state.startedAt) return Number(state.elapsed || 0);
  return Math.floor((Date.now() - state.startedAt) / 1000) + Number(state.elapsedBase || 0);
}

function formatTime(seconds) {
  const value = Math.max(0, Number(seconds || 0));
  const h = String(Math.floor(value / 3600)).padStart(2, '0');
  const m = String(Math.floor((value % 3600) / 60)).padStart(2, '0');
  const s = String(value % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}


function updateAudioButton() {
  const button = $('audioToggleButton');
  if (!button) return;
  button.setAttribute('aria-pressed', String(Boolean(state.audioEnabled)));
  button.textContent = state.audioEnabled ? '🔊 Vozes ativadas' : '🔇 Vozes desativadas';
  button.classList.toggle('muted', !state.audioEnabled);
}

function speakFallback(text, type) {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'pt-BR';
  utterance.volume = 0.95;
  utterance.rate = type === 'correct' ? 1.08 : 0.82;
  utterance.pitch = type === 'correct' ? 1.42 : 0.55;

  const voices = window.speechSynthesis.getVoices();
  const portugueseVoice = voices.find((voice) => /^pt(-|_)/i.test(voice.lang || ''));
  if (portugueseVoice) utterance.voice = portugueseVoice;
  window.speechSynthesis.speak(utterance);
}

function playAnswerVoice(isCorrect) {
  if (!state.audioEnabled) return;
  const type = isCorrect ? 'correct' : 'wrong';
  const text = isCorrect ? 'Resposta correta.' : 'Resposta incorreta.';
  const customUrl = window.APP_CONFIG?.feedbackAudio?.[type]?.trim?.();

  if (customUrl) {
    const audio = new Audio(customUrl);
    audio.volume = 0.9;
    audio.play().catch(() => speakFallback(text, type));
    return;
  }
  speakFallback(text, type);
}

function toggleAudio() {
  state.audioEnabled = !state.audioEnabled;
  if (!state.audioEnabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  saveState();
  updateAudioButton();
  trackEvent('audio_feedback_alterado', { enabled: state.audioEnabled });
}

function countByDiscipline(discipline) {
  return QUESTIONS.filter((q) => q.discipline === discipline).length;
}

function answeredCount() {
  return Object.keys(state.answers).filter((id) => state.answers[id] !== null && state.answers[id] !== undefined).length;
}

function supabaseReady() {
  const config = window.SUPABASE_CONFIG || {};
  return Boolean(config.url && config.anonKey && window.supabase);
}

function supabaseClient() {
  if (!supabaseReady()) return null;
  if (!cachedSupabase) {
    cachedSupabase = window.supabase.createClient(
      window.SUPABASE_CONFIG.url,
      window.SUPABASE_CONFIG.anonKey
    );
  }
  return cachedSupabase;
}


function initializeAnalytics() {
  const measurementId = window.APP_CONFIG?.gaMeasurementId?.trim();
  if (!measurementId) return;

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.appendChild(script);

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag(){ window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', measurementId, { anonymize_ip: true });
}

function saveLocalEvent(eventType, payload = {}) {
  try {
    const rows = JSON.parse(localStorage.getItem(LOCAL_EVENTS_KEY)) || [];
    rows.push({ event_type: eventType, payload, created_at: new Date().toISOString() });
    localStorage.setItem(LOCAL_EVENTS_KEY, JSON.stringify(rows.slice(-500)));
  } catch (_) {}
}

async function trackEvent(eventType, payload = {}) {
  saveLocalEvent(eventType, payload);

  if (typeof window.gtag === 'function') {
    window.gtag('event', eventType, payload);
  }

  const client = supabaseClient();
  if (!client) return;
  try {
    await client.from('event_logs').insert({
      event_type: eventType,
      exam_version: 'PCPR-2026-SIM-06',
      session_key: getSessionKey(),
      metadata: payload
    });
  } catch (error) {
    console.warn('Evento não enviado ao Supabase.', error);
  }
}

function getSessionKey() {
  let key = sessionStorage.getItem('pcpr_session_key');
  if (!key) {
    key = (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).toString();
    sessionStorage.setItem('pcpr_session_key', key);
  }
  return key;
}

async function loadPublicStats() {
  const client = supabaseClient();
  if (!client) return false;
  try {
    const { data, error } = await client.rpc('public_simulator_stats', {
      requested_exam_version: 'PCPR-2026-SIM-06'
    });
    if (error) throw error;
    const stats = Array.isArray(data) ? data[0] : data;
    if (!stats) return false;
    $('statViews').textContent = Number(stats.views || 0).toLocaleString('pt-BR');
    $('statStarts').textContent = Number(stats.starts || 0).toLocaleString('pt-BR');
    $('statFinishes').textContent = Number(stats.finishes || 0).toLocaleString('pt-BR');
    return true;
  } catch (error) {
    console.warn('Estatísticas públicas indisponíveis.', error);
    return false;
  }
}

async function loadPublicStatsWithRetry(attempt = 0) {
  const loaded = await loadPublicStats();
  if (!loaded && attempt < 5) setTimeout(() => loadPublicStatsWithRetry(attempt + 1), 800);
}

function renderModeChoices() {
  document.querySelectorAll('.mode-choice').forEach((button) => {
    button.classList.toggle('selected', button.dataset.mode === state.mode);
    button.onclick = () => {
      state.mode = button.dataset.mode;
      renderModeChoices();
      saveState();
    };
  });
}

function renderStartBlocks() {
  $('startBlocks').innerHTML = DISCIPLINES.map((discipline) => `
    <button class="block-choice ${state.startDiscipline === discipline ? 'selected' : ''}" data-discipline="${escapeHtml(discipline)}" type="button">
      <strong>${escapeHtml(discipline)}</strong>
      <span>${countByDiscipline(discipline)} questões</span>
    </button>
  `).join('');

  document.querySelectorAll('.block-choice').forEach((button) => {
    button.onclick = () => {
      state.startDiscipline = button.dataset.discipline;
      renderStartBlocks();
      validateStart();
      saveState();
    };
  });
}

function validateStart() {
  $('startButton').disabled = !$('candidateName').value.trim() || !state.startDiscipline;
}

function startExam() {
  const candidate = $('candidateName').value.trim();
  if (!candidate) return;

  state = {
    ...state,
    candidate,
    current: Math.max(0, QUESTIONS.findIndex((q) => q.discipline === state.startDiscipline)),
    startedAt: Date.now(),
    elapsedBase: Number(state.elapsed || 0),
    finished: false,
    reviewing: false
  };
  saveState();
  trackEvent('simulado_iniciado', {
    mode: state.mode,
    start_discipline: state.startDiscipline
  });
  showExam();
}

function showExam() {
  $('startScreen').classList.add('hidden');
  $('resultScreen').classList.add('hidden');
  $('examShell').classList.remove('hidden');
  $('sidebarName').textContent = state.candidate;
  $('sidebarMode').textContent = state.mode === 'training' ? 'Treinamento • correção imediata' : 'Simulado • correção no final';
  renderDisciplineNav();
  renderPalette();
  renderQuestion();
  updateAudioButton();
  startTimer();
}

function startTimer() {
  clearInterval(timerId);
  $('timerMetric').textContent = formatTime(getElapsed());
  if (state.finished) return;
  timerId = setInterval(() => {
    $('timerMetric').textContent = formatTime(getElapsed());
  }, 1000);
}

function renderDisciplineNav() {
  const currentQuestion = QUESTIONS[state.current];
  $('disciplineNav').innerHTML = DISCIPLINES.map((discipline) => {
    const total = countByDiscipline(discipline);
    const done = QUESTIONS.filter((q) => q.discipline === discipline && state.answers[q.id] !== undefined).length;
    return `
      <button class="discipline-link ${currentQuestion?.discipline === discipline ? 'active' : ''}" data-discipline="${escapeHtml(discipline)}" type="button">
        <span>${escapeHtml(discipline)}</span><span class="count">${done}/${total}</span>
      </button>
    `;
  }).join('');

  document.querySelectorAll('.discipline-link').forEach((button) => {
    button.onclick = () => goToDiscipline(button.dataset.discipline);
  });
  $('answeredMetric').textContent = `${answeredCount()}/${QUESTIONS.length}`;
}

function goToDiscipline(discipline) {
  const index = QUESTIONS.findIndex((q) => q.discipline === discipline);
  if (index < 0) return;
  state.current = index;
  refreshQuestionArea();
}

function renderPalette() {
  $('palette').innerHTML = QUESTIONS.map((q, index) => {
    const classes = [
      state.answers[q.id] !== undefined ? 'answered' : '',
      state.bookmarks[q.id] ? 'flagged' : '',
      index === state.current ? 'current' : ''
    ].filter(Boolean).join(' ');
    return `<button class="${classes}" data-index="${index}" type="button" title="Questão ${q.id}">${q.id}</button>`;
  }).join('');

  document.querySelectorAll('#palette button').forEach((button) => {
    button.onclick = () => {
      state.current = Number(button.dataset.index);
      refreshQuestionArea();
    };
  });
}

function buildResolutionSteps(q) {
  const trap = q.trap ? `Observe a pegadinha indicada: ${q.trap}` : 'Elimine as alternativas que ampliam, restringem ou distorcem a regra cobrada.';
  return [
    `Localize no comando o núcleo do assunto: “${q.subject}”.`,
    `Confronte o caso apresentado com a regra explicada pelo professor, sem acrescentar informações que o enunciado não trouxe.`,
    trap
  ];
}

function buildReviewSummary(q) {
  const correct = q.options[q.correct];
  const cleaned = correct.explanation.replace(/^Correta\.\s*/i, '').trim();
  return `Ponto-chave de ${q.subject}: ${cleaned} ${q.professorComment}`;
}

function renderTeacherComment(q, selected) {
  const selectedCorrect = selected === q.correct;
  const selectedLetter = selected !== undefined ? q.options[selected].letter : '—';
  const correctLetter = q.options[q.correct].letter;
  const statusClass = selectedCorrect ? 'correct' : 'wrong';
  const statusText = selectedCorrect ? 'Resposta correta' : `Resposta incorreta • marcada ${selectedLetter}`;

  $('teacherComment').innerHTML = `
    <div class="feedback-header">
      <div>
        <div class="eyebrow">Correção comentada</div>
        <h3>Comentário do professor</h3>
      </div>
      <span class="result-badge ${statusClass}">${statusText}</span>
    </div>

    <div class="explanation-grid">
      <section class="explanation-section">
        <h4>Gabarito e fundamento</h4>
        <p><strong>Gabarito: ${correctLetter}.</strong> ${escapeHtml(q.professorComment)}</p>
      </section>

      <section class="explanation-section">
        <h4>Resumo completo do assunto cobrado</h4>
        <p class="theory-text">${escapeHtml(q.theory || buildReviewSummary(q))}</p>
      </section>

      <section class="explanation-section">
        <h4>Como resolver passo a passo</h4>
        <ol class="resolution-steps">
          ${buildResolutionSteps(q).map((step) => `<li>${escapeHtml(step)}</li>`).join('')}
        </ol>
      </section>

      <section class="explanation-section">
        <h4>Análise de todas as alternativas</h4>
        <div class="alt-analysis">
          ${q.options.map((option, index) => `
            <div class="alt-explanation ${index === q.correct ? 'correct' : 'wrong'}">
              <strong>${option.letter}) ${escapeHtml(option.text)} — ${index === q.correct ? 'CORRETA' : 'ERRADA'}</strong>
              <span>${escapeHtml(option.explanation)}</span>
            </div>
          `).join('')}
        </div>
      </section>

      ${q.trap ? `<div class="trap"><strong>Pegadinha FGV:</strong> ${escapeHtml(q.trap)}</div>` : ''}

      <section class="explanation-section">
        <h4>Referência utilizada na adaptação</h4>
        <p>${escapeHtml(q.source)}</p>
      </section>
    </div>
  `;
  $('teacherComment').classList.remove('hidden');
}

function renderQuestion() {
  const q = QUESTIONS[state.current];
  if (!q) return;

  const selected = state.answers[q.id];
  const explanationVisible = Boolean(state.finished || state.reviewing || state.revealed[q.id]);
  const answerLocked = explanationVisible && !state.finished && !state.reviewing && state.mode === 'training';

  $('questionBlock').textContent = q.block;
  $('disciplineTitle').textContent = q.discipline;
  $('questionNumber').textContent = `Questão ${q.id} de ${QUESTIONS.length}`;
  $('questionSubject').textContent = q.subject;
  $('questionLevel').textContent = q.level;
  const hasPassage = Boolean(q.passage && q.passage.trim());
  $('passageCard').classList.toggle('hidden', !hasPassage);
  $('passageTitle').textContent = hasPassage ? (q.passageTitle || 'Texto-base') : '';
  $('passageText').textContent = hasPassage ? q.passage : '';
  $('questionContext').textContent = q.context || '';
  $('questionStatement').textContent = q.statement;
  $('questionSource').textContent = q.source;

  $('options').innerHTML = q.options.map((option, index) => {
    const classes = ['option'];
    if (selected === index) classes.push('selected');
    if (explanationVisible && index === q.correct) classes.push('correct');
    if (explanationVisible && selected === index && index !== q.correct) classes.push('incorrect-selected');
    const isDisabled = state.finished || state.reviewing || answerLocked;
    const selectedBadge = selected === index ? '<span class="option-check">Sua resposta</span>' : '';
    const correctBadge = explanationVisible && index === q.correct && selected !== index ? '<span class="option-check answer-key">Gabarito</span>' : '';
    return `
      <button class="${classes.join(' ')}" data-index="${index}" type="button" role="radio" aria-checked="${selected === index}" ${isDisabled ? 'disabled' : ''}>
        <span class="option-letter">${option.letter}</span>
        <span class="option-text">${escapeHtml(option.text)}</span>
        ${selectedBadge}${correctBadge}
      </button>
    `;
  }).join('');

  if (!state.finished && !state.reviewing && !answerLocked) {
    document.querySelectorAll('.option').forEach((button) => {
      button.onclick = () => selectOption(Number(button.dataset.index));
    });
  }

  if (selected === undefined) {
    $('answerStatus').classList.add('hidden');
    $('answerStatus').innerHTML = '';
  } else {
    $('answerStatus').classList.remove('hidden');
    const modeMessage = state.mode === 'training'
      ? 'A correção comentada foi exibida automaticamente abaixo das alternativas.'
      : 'A alternativa permanecerá salva; o gabarito e a explicação serão liberados somente após a finalização.';
    $('answerStatus').innerHTML = `<strong>Resposta registrada:</strong> alternativa ${q.options[selected].letter}. <span>${modeMessage}</span>`;
  }

  const trainingAvailable = state.mode === 'training' && selected !== undefined && !state.finished && !state.reviewing;
  $('trainingActions').classList.toggle('hidden', !trainingAvailable);
  $('explanationButton').classList.toggle('hidden', !trainingAvailable || explanationVisible);
  $('changeAnswerButton').classList.toggle('hidden', !trainingAvailable || !explanationVisible);

  if (explanationVisible && selected !== undefined) renderTeacherComment(q, selected);
  else {
    $('teacherComment').classList.add('hidden');
    $('teacherComment').innerHTML = '';
  }

  $('bookmarkButton').classList.toggle('active', Boolean(state.bookmarks[q.id]));
  $('bookmarkButton').textContent = state.bookmarks[q.id] ? '★ Marcada para revisão' : '☆ Marcar revisão';

  $('questionNotes').value = state.notes[q.id] || '';
  $('prevButton').disabled = state.current === 0;
  $('nextButton').textContent = state.current === QUESTIONS.length - 1 ? 'Ir para a primeira' : 'Próxima →';
}

function selectOption(index) {
  const q = QUESTIONS[state.current];
  state.answers[q.id] = index;

  // No treinamento, a correção é liberada no mesmo instante da marcação.
  // No simulado real, nenhuma informação do gabarito é exibida antes do término.
  if (state.mode === 'training') state.revealed[q.id] = true;
  else delete state.revealed[q.id];

  saveState();
  trackEvent('questao_respondida', {
    question_id: q.id,
    discipline: q.discipline,
    mode: state.mode
  });

  if (state.mode === 'training') {
    trackEvent('explicacao_aberta', {
      question_id: q.id,
      discipline: q.discipline,
      correct: index === q.correct,
      automatic: true
    });
    playAnswerVoice(index === q.correct);
  }

  renderQuestion();
  renderPalette();
  renderDisciplineNav();

  if (state.mode === 'training') {
    setTimeout(() => $('teacherComment').scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }
}

function revealExplanation() {
  const q = QUESTIONS[state.current];
  if (state.answers[q.id] === undefined) return;
  state.revealed[q.id] = true;
  saveState();
  trackEvent('explicacao_aberta', {
    question_id: q.id,
    discipline: q.discipline,
    correct: state.answers[q.id] === q.correct
  });
  renderQuestion();
  setTimeout(() => $('teacherComment').scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
}

function changeAnswer() {
  const q = QUESTIONS[state.current];
  delete state.revealed[q.id];
  saveState();
  renderQuestion();
  setTimeout(() => $('options').scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
}

function toggleBookmark() {
  const q = QUESTIONS[state.current];
  state.bookmarks[q.id] = !state.bookmarks[q.id];
  if (!state.bookmarks[q.id]) delete state.bookmarks[q.id];
  saveState();
  renderQuestion();
  renderPalette();
}

function saveNote() {
  const q = QUESTIONS[state.current];
  const value = $('questionNotes').value.trim();
  if (value) state.notes[q.id] = value;
  else delete state.notes[q.id];
  saveState();
}

function nextQuestion() {
  state.current = (state.current + 1) % QUESTIONS.length;
  refreshQuestionArea();
}

function previousQuestion() {
  if (state.current <= 0) return;
  state.current -= 1;
  refreshQuestionArea();
}

function refreshQuestionArea() {
  renderQuestion();
  renderPalette();
  renderDisciplineNav();
  saveState();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openFinish() {
  $('finishSummary').textContent = `Você respondeu ${answeredCount()} de ${QUESTIONS.length} questões. As questões não respondidas serão contabilizadas como erradas.`;
  $('confirmModal').classList.remove('hidden');
}

function scoreExam() {
  let score = 0;
  const by = {};
  QUESTIONS.forEach((q) => {
    by[q.discipline] ??= { correct: 0, total: 0 };
    by[q.discipline].total += 1;
    if (state.answers[q.id] === q.correct) {
      score += 1;
      by[q.discipline].correct += 1;
    }
  });
  return { score, by, percent: Math.round((score / QUESTIONS.length) * 100) };
}

function localRankingRead() {
  try { return JSON.parse(localStorage.getItem(LOCAL_RANKING_KEY)) || []; }
  catch (_) { return []; }
}

function localRankingWrite(rows) {
  localStorage.setItem(LOCAL_RANKING_KEY, JSON.stringify(rows.slice(0, 100)));
}

async function submitRanking(result) {
  const row = {
    candidate_name: state.candidate,
    score: result.score,
    total: QUESTIONS.length,
    percentage: result.percent,
    duration_seconds: state.elapsed,
    discipline_scores: result.by,
    exam_version: 'PCPR-2026-SIM-06',
    mode: state.mode
  };

  const client = supabaseClient();
  if (client) {
    try {
      const { error } = await client.from('attempts').insert(row);
      if (error) throw error;
      return;
    } catch (error) {
      console.warn('Supabase indisponível; ranking local ativado.', error);
    }
  }

  const rows = localRankingRead();
  rows.push({ ...row, completed_at: new Date().toISOString() });
  rows.sort((a, b) => b.score - a.score || a.duration_seconds - b.duration_seconds);
  localRankingWrite(rows);
}

async function fetchRanking() {
  const client = supabaseClient();
  if (client) {
    try {
      const { data, error } = await client
        .from('attempts')
        .select('candidate_name,score,total,percentage,duration_seconds,completed_at,mode')
        .eq('exam_version', 'PCPR-2026-SIM-06')
        .eq('mode', state.mode)
        .order('score', { ascending: false })
        .order('duration_seconds', { ascending: true })
        .limit(20);
      if (error) throw error;
      return { rows: data || [], global: true };
    } catch (error) {
      console.warn('Ranking global indisponível.', error);
    }
  }
  return { rows: localRankingRead().filter((row) => (row.mode || 'exam') === state.mode).slice(0, 20), global: false };
}

async function finishExam() {
  clearInterval(timerId);
  state.elapsed = getElapsed();
  state.startedAt = null;
  state.finished = true;
  state.reviewing = false;
  saveState();
  $('confirmModal').classList.add('hidden');

  const result = scoreExam();
  await submitRanking(result);
  trackEvent('simulado_finalizado', {
    score: result.score,
    percentage: result.percent,
    duration_seconds: state.elapsed,
    mode: state.mode
  });
  renderResults(result);
}

async function renderResults(result) {
  $('examShell').classList.add('hidden');
  $('resultScreen').classList.remove('hidden');
  $('resultName').textContent = state.candidate;
  $('resultScore').textContent = result.score;
  document.querySelector('.score-ring').style.setProperty('--pct', result.percent);
  $('resultMessage').textContent = result.score >= 85
    ? 'Excelente desempenho. Faça a revisão das erradas e mantenha a velocidade.'
    : result.score >= 70
      ? 'Desempenho competitivo. Corrija os pontos fracos para subir de faixa.'
      : result.score >= 50
        ? 'Base em construção. Use a correção detalhada para fazer uma revisão dirigida.'
        : 'Reforce a teoria e refaça as questões erradas antes de uma nova tentativa.';

  $('disciplineResults').innerHTML = DISCIPLINES.map((discipline) => {
    const item = result.by[discipline];
    const percentage = Math.round((item.correct / item.total) * 100);
    return `<div class="discipline-result"><span>${escapeHtml(discipline)}</span><strong>${item.correct}/${item.total}</strong><span>${percentage}%</span></div>`;
  }).join('');

  const ranking = await fetchRanking();
  $('rankingStatus').textContent = ranking.global
    ? `Ranking global do modo ${state.mode === 'training' ? 'Treinamento comentado' : 'Simulado real'} conectado ao Supabase.`
    : `Ranking local do modo ${state.mode === 'training' ? 'Treinamento comentado' : 'Simulado real'}. Conecte o Supabase para reunir participantes de diferentes dispositivos.`;
  $('ranking').innerHTML = ranking.rows.length
    ? ranking.rows.map((row, index) => `
      <div class="ranking-row ${row.candidate_name === state.candidate && row.score === result.score ? 'me' : ''}">
        <strong>${index + 1}º</strong>
        <span>${escapeHtml(row.candidate_name)}</span>
        <span>${row.score}/${row.total} • ${formatTime(row.duration_seconds || 0)}</span>
      </div>
    `).join('')
    : '<p class="small-note">Nenhuma tentativa registrada.</p>';
}

function reviewQuestions() {
  $('resultScreen').classList.add('hidden');
  $('examShell').classList.remove('hidden');
  state.reviewing = true;
  state.current = 0;
  renderDisciplineNav();
  renderPalette();
  renderQuestion();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function restartCurrentAttempt() {
  if (!confirm('Reiniciar esta tentativa agora? Todas as respostas, anotações e o tempo desta tentativa serão apagados.')) return;
  clearInterval(timerId);
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();

  const preserved = {
    candidate: state.candidate,
    mode: state.mode,
    startDiscipline: state.startDiscipline,
    audioEnabled: state.audioEnabled
  };
  state = { ...initialState(), ...preserved };
  state.current = Math.max(0, QUESTIONS.findIndex((q) => q.discipline === state.startDiscipline));
  state.startedAt = Date.now();
  state.elapsedBase = 0;
  clearSavedAttempt();
  saveState();
  trackEvent('simulado_reiniciado', { mode: state.mode, start_discipline: state.startDiscipline });
  showExam();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function restartExam() {
  if (!confirm('Iniciar uma nova tentativa? O ranking anterior será mantido, mas o progresso atual será apagado.')) return;
  clearInterval(timerId);
  const previousCandidate = state.candidate;
  const previousAudio = state.audioEnabled;
  state = initialState();
  state.candidate = previousCandidate;
  state.audioEnabled = previousAudio;
  clearSavedAttempt();
  $('resultScreen').classList.add('hidden');
  $('examShell').classList.add('hidden');
  $('startScreen').classList.remove('hidden');
  $('candidateName').value = previousCandidate;
  renderModeChoices();
  renderStartBlocks();
  validateStart();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$('candidateName').addEventListener('input', validateStart);
$('startButton').onclick = startExam;
$('nextButton').onclick = nextQuestion;
$('prevButton').onclick = previousQuestion;
$('explanationButton').onclick = revealExplanation;
$('changeAnswerButton').onclick = changeAnswer;
$('bookmarkButton').onclick = toggleBookmark;
$('togglePalette').onclick = () => $('palette').classList.toggle('hidden');
$('saveButton').onclick = () => {
  saveNote();
  saveState();
  $('saveButton').textContent = 'Salvo ✓';
  setTimeout(() => { $('saveButton').textContent = 'Salvar'; }, 1000);
};
$('questionNotes').addEventListener('input', () => {
  clearTimeout(notesTimer);
  notesTimer = setTimeout(saveNote, 350);
});
$('audioToggleButton').onclick = toggleAudio;
$('restartAttemptButton').onclick = restartCurrentAttempt;
$('finishButton').onclick = openFinish;
$('cancelFinish').onclick = () => $('confirmModal').classList.add('hidden');
$('confirmFinish').onclick = finishExam;
$('reviewButton').onclick = reviewQuestions;
$('restartButton').onclick = restartExam;

initializeAnalytics();
loadState();
updateAudioButton();
renderModeChoices();
renderStartBlocks();
validateStart();
trackEvent('simulado_visualizado', { page: 'home' });
setTimeout(() => loadPublicStatsWithRetry(), 600);

if (state.candidate && !state.finished && state.startedAt) {
  $('candidateName').value = state.candidate;
  showExam();
} else if (state.finished && state.candidate) {
  $('candidateName').value = state.candidate;
  renderResults(scoreExam());
}
