/* === STATUS APLIKASI (STATE) === */
const state = {
  quiz: getSampleQuiz(),
  hasUserMutatedQuiz: false,
  lastLightboxTrigger: null,
  prevBodyOverflow: '',
  theme: getInitialTheme(),
  currentRoute: 'home',
  sessionQuestions: [],
  currentIndex: 0,
  correctCount: 0,
  answered: false,
  selectedIndices: new Set(),
  answers: [],
  validatorDraft: null,
  validatorFilter: 'all',
  validatorExpandedIds: new Set(),
  hasUserMutatedDraft: false,
  deferredInstallPrompt: null
};

let validatorIdSeq = 0;
let validatorSaveTimer = null;

/* === REFERENSI ELEMEN HTML === */
const el = {
  themeMeta: document.querySelector('meta[name="theme-color"]'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  themeIconMoon: document.getElementById('theme-icon-moon'),
  themeIconSun: document.getElementById('theme-icon-sun'),
  themeToggleLabel: document.getElementById('theme-toggle-label'),

  // Navigasi
  menuToggleBtn: document.getElementById('menu-toggle-btn'),
  bottomMenuBtn: document.getElementById('bottom-menu-btn'),
  sideNavCloseBtn: document.getElementById('side-nav-close-btn'),
  sideNav: document.getElementById('side-nav'),
  drawerBackdrop: document.getElementById('drawer-backdrop'),
  megaToggleBtn: document.getElementById('mega-toggle-btn'),
  megaMenu: document.getElementById('mega-menu'),
  breadcrumbsList: document.getElementById('breadcrumbs-list'),
  navSearchForm: document.getElementById('nav-search-form'),
  navSearchInput: document.getElementById('nav-search-input'),
  drawerSearchForm: document.getElementById('drawer-search-form'),
  drawerSearchInput: document.getElementById('drawer-search-input'),

  // View utama
  homeView: document.getElementById('home-view'),
  quizView: document.getElementById('quiz-view'),
  resultView: document.getElementById('result-view'),
  placeholderView: document.getElementById('placeholder-view'),
  placeholderPattern: document.getElementById('placeholder-pattern'),
  placeholderTitle: document.getElementById('placeholder-title'),
  placeholderDesc: document.getElementById('placeholder-desc'),
  placeholderMeta: document.getElementById('placeholder-meta'),
  placeholderHomeBtn: document.getElementById('placeholder-home-btn'),
  placeholderQuizBtn: document.getElementById('placeholder-quiz-btn'),

  // Validator / Pratinjau impor DOCX
  validatorView: document.getElementById('validator-view'),
  validatorFileMeta: document.getElementById('validator-file-meta'),
  validatorDropzone: document.getElementById('validator-dropzone'),
  validatorDocxInput: document.getElementById('validator-docx-input'),
  validatorLoadActiveBtn: document.getElementById('validator-load-active-btn'),
  validatorStatus: document.getElementById('validator-status'),
  validatorWorkspace: document.getElementById('validator-workspace'),
  validatorTitleInput: document.getElementById('validator-title-input'),
  validatorStatTotal: document.getElementById('validator-stat-total'),
  validatorStatReady: document.getElementById('validator-stat-ready'),
  validatorStatIssue: document.getElementById('validator-stat-issue'),
  validatorMediaSummary: document.getElementById('validator-media-summary'),
  validatorFilterBtns: Array.from(document.querySelectorAll('[data-validator-filter]')),
  validatorList: document.getElementById('validator-list'),
  validatorEmptyFilter: document.getElementById('validator-empty-filter'),
  validatorSaveHint: document.getElementById('validator-save-hint'),
  validatorHomeBtn: document.getElementById('validator-home-btn'),
  validatorOcrMathBtn: document.getElementById('validator-ocr-math-btn'),
  validatorDownloadDocxBtn: document.getElementById('validator-download-docx-btn'),
  validatorDiscardBtn: document.getElementById('validator-discard-btn'),
  validatorSaveStartBtn: document.getElementById('validator-save-start-btn'),

  installBtn: document.getElementById('install-btn'),

  dropzone: document.getElementById('dropzone'),
  docxInput: document.getElementById('docx-input'),
  copySampleBtn: document.getElementById('copy-sample-btn'),
  sampleFormatText: document.getElementById('sample-format-text'),
  statusMessage: document.getElementById('status-message'),

  quizTitle: document.getElementById('quiz-title'),
  quizMeta: document.getElementById('quiz-meta'),
  shuffleToggle: document.getElementById('shuffle-toggle'),
  shuffleOptionsToggle: document.getElementById('shuffle-options-toggle'),
  startBtn: document.getElementById('start-btn'),
  resetBtn: document.getElementById('reset-btn'),

  progressText: document.getElementById('progress-text'),
  scoreBadge: document.getElementById('score-badge'),
  quitBtn: document.getElementById('quit-btn'),
  progressFill: document.getElementById('progress-fill'),
  passageBox: document.getElementById('passage-box'),
  questionTypeBadge: document.getElementById('question-type-badge'),
  questionNumber: document.getElementById('question-number'),
  questionText: document.getElementById('question-text'),
  optionsContainer: document.getElementById('options-container'),
  feedbackBox: document.getElementById('feedback-box'),
  nextBtn: document.getElementById('next-btn'),

  finalScore: document.getElementById('final-score'),
  finalSubtitle: document.getElementById('final-subtitle'),
  statCorrect: document.getElementById('stat-correct'),
  statWrong: document.getElementById('stat-wrong'),
  reviewList: document.getElementById('review-list'),
  retryBtn: document.getElementById('retry-btn'),
  homeBtn: document.getElementById('home-btn'),

  // Lightbox gambar
  imgLightbox: document.getElementById('img-lightbox'),
  imgLightboxBackdrop: document.getElementById('img-lightbox-backdrop'),
  imgLightboxClose: document.getElementById('img-lightbox-close'),
  imgLightboxImg: document.getElementById('img-lightbox-img'),
  imgLightboxCaption: document.getElementById('img-lightbox-caption')
};
