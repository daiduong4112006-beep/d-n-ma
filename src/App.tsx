import {projectStorage as localStorage} from './utils/projectStorage';
import {CloudSyncStatus} from './components/CloudSyncStatus';
import { subscribeStorageKeys } from './utils/storageEvents';
import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Lock } from 'lucide-react';
import {canOpenAdmin} from './utils/adminAccess';
import {subscribeAccountControl} from './lib/admin';
import {setAccountControl} from './utils/accountControls';
import {useExperiencePreferences} from './utils/experiencePreferences';
const ResetPasswordPage=lazy(()=>import('./pages/ResetPassword').then(m=>({default:m.ResetPasswordPage})));
const SupabaseMigrationPage=lazy(()=>import('./pages/SupabaseMigration').then(m=>({default:m.SupabaseMigrationPage})));
const AdminPage=lazy(()=>import('./pages/Admin').then(m=>({default:m.AdminPage})));
import { Quiz, QuizAttempt, Question, WrongQuestionDetail, GlobalStatistics, StudyOptions } from './types/quiz';
import {
  getQuizzes,
  saveQuiz,
  saveQuizzes,
  reconcileQuizzesFromCloud,
  deleteQuiz,
  saveAttempt,
  getWrongQuestionsList,
  getGlobalStatistics,
  resetToDemoData,
  getEffectiveUserId,
  clearAllUserData,
  getDeletedQuizIds,
  transferGuestDataToUser,
  updateAllFlashcardProgressFromCloud,
  updateAllQuizLearningProgressFromCloud,
  updatePracticeMistakesProgressFromCloud,
} from './utils/storage';
import { getSubjectsList } from './utils/statistics';
import {
  auth,
  isLocalTestEnvironment,
  onAuthStateChanged,
  subscribeQuizzes,
  subscribeAttempts,
  subscribeUserDoc,
  subscribeStarredVocabulary,
  subscribeJapaneseCourses,
  subscribeStudyProgress,
  subscribeAllFlashcardProgress,
  subscribeAllQuizLearningProgress,
  subscribePracticeMistakesProgress,
  subscribeJpd123AccessList,
  flushAllPendingProgressSync,
  syncQuizToFirestore,
  flushQuizWrites,
  saveUserToFirestore,
  logoutUser,
  deleteCurrentUserAccount,
  deleteUserFromFirestore,
  syncJapaneseCourseToFirestore,
  submitSharedResult,
} from './lib/cloud';
import { updateStarredWordsFromCloud } from './utils/vocabulary';
import { reconcileJapaneseCoursesFromCloud, saveJapaneseCourses, getJapaneseCourses, saveAllowedJpd123Emails, canAccessJpd123, DEFAULT_JPD123_COURSE, getCleanDefaultJpdCourse } from './utils/japaneseStorage';
import { updateStudyProgressFromCloud } from './utils/studyProgressStorage';

// Components
import { Sidebar } from './components/Sidebar';
import { AuthModal } from './components/AuthModal';
import { Snowfall } from './components/Snowfall';
import { EmailVerifyBanner } from './components/EmailVerifyBanner';
import './utils/installPrompt'; // bắt sự kiện cài app sớm cho nút trong Cài đặt
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';

// Pages
import { Dashboard } from './pages/Dashboard';
import {
  SharedQuizPage,
  QuizDetailPage,
  QuizFormPage,
  QuizPage,
  QuizResult,
  ReviewPage,
  PracticeMistakes,
  Statistics,
  ImportQuiz,
  SettingsPage,
  SavedVocabularyPage,
  SubjectsPage,
  PageLoading,
} from './app/lazyPages';
import { getPageTitle } from './app/pageTitles';
import { useThemeAndSound } from './hooks/useThemeAndSound';

export default function App() {
  const [accountDisabled,setAccountDisabled]=useState(false);
  const [syncAuthIdentity,setSyncAuthIdentity]=useState('');
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [wrongQuestions, setWrongQuestions] = useState<WrongQuestionDetail[]>([]);
  const [stats, setStats] = useState<GlobalStatistics>({
    totalQuestions: 0,
    questionsAnswered: 0,
    correctAnswers: 0,
    wrongAnswers: 0,
    accuracy: 0,
    bestScorePercentage: 0,
    quizzesCompleted: 0,
  });

  // Selected Quiz for Full Page Details
  const [selectedQuizDetail, setSelectedQuizDetail] = useState<Quiz | null>(null);

  // Active state for quiz execution
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null);
  const [activeStudyOptions, setActiveStudyOptions] = useState<StudyOptions | undefined>(undefined);
  const [quizToEdit, setQuizToEdit] = useState<Quiz | null>(null);
  const [currentAttempt, setCurrentAttempt] = useState<QuizAttempt | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong'>('all');

  // Search & Filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('All');


  // User Auth State
  const [currentUser, setCurrentUser] = useState<{ email: string; name: string } | null>(() => {
    try {
      const saved = localStorage.getItem('mcq_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const preferences=useExperiencePreferences(currentUser?.email);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

  // Giao diện sáng/tối & âm thanh (đồng bộ theo tài khoản)
  const { isDarkMode, soundEnabled, handleToggleDarkMode, handleToggleSound } = useThemeAndSound(currentUser?.email);

  useEffect(()=>{const open=()=>setIsShortcutsOpen(true);window.addEventListener('dm-open-shortcuts',open);return()=>window.removeEventListener('dm-open-shortcuts',open);},[]);
  useEffect(()=>{document.documentElement.dataset.reading=activeTab==='japanese'?'standard':preferences.reading;document.documentElement.dataset.density=activeTab==='japanese'?'comfortable':preferences.density;document.documentElement.dataset.motion=preferences.reduceMotion?'reduce':'normal';},[preferences,activeTab]);
  useEffect(()=>{let stop=()=>{};let previous='';const authStop=onAuthStateChanged(auth,user=>{stop();if(previous)setAccountControl(previous,null);setAccountDisabled(false);const email=user?.email?.toLowerCase();setSyncAuthIdentity(user?.emailVerified?email||'':'');previous=email||'';if(!email||!user.emailVerified)return;stop=subscribeAccountControl(email,c=>{setAccountControl(email,c);setAccountDisabled(c?.disabled===true&&!canOpenAdmin());},()=>{});});return()=>{authStop();stop();if(previous)setAccountControl(previous,null);};},[]);
  // Global Keyboard Shortcuts (Press '?' to show cheat sheet)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setIsShortcutsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const refreshData = () => {
    const loadedQuizzes = getQuizzes();
    setQuizzes(loadedQuizzes);
    setWrongQuestions(getWrongQuestionsList());
    setStats(getGlobalStatistics());
  };

  useEffect(()=>subscribeStorageKeys(
    key=>key.startsWith('mcq_master_quizzes_v1')||key.startsWith('mcq_master_attempts_v1'),
    ()=>{refreshData();setSelectedQuizDetail(prev=>prev?getQuizzes().find(q=>q.id===prev.id)||null:null);}
  ),[currentUser?.email]);

  // Browser History Navigation Manager (supports Back/Forward buttons in browser)
  const navigateTo = (
    tab: string,
    options?: {
      quizDetail?: Quiz | null;
      activeQuiz?: Quiz | null;
      studyOptions?: StudyOptions;
      quizToEdit?: Quiz | null;
      attempt?: QuizAttempt | null;
      reviewFilter?: 'all' | 'wrong';
    },
    replace: boolean = false
  ) => {
    const nextQuizDetail = options?.quizDetail !== undefined ? options.quizDetail : (tab === 'quiz-detail' ? selectedQuizDetail : null);
    const nextActiveQuiz = options?.activeQuiz !== undefined ? options.activeQuiz : (tab === 'quiz-mode' ? activeQuiz : null);
    const nextQuizToEdit = options?.quizToEdit !== undefined ? options.quizToEdit : (tab === 'edit-quiz' ? quizToEdit : null);
    const nextAttempt = options?.attempt !== undefined ? options.attempt : currentAttempt;
    const nextStudyOptions = options?.studyOptions !== undefined ? options.studyOptions : activeStudyOptions;
    const nextReviewFilter = options?.reviewFilter !== undefined ? options.reviewFilter : reviewFilter;

    setActiveTab(tab);
    setSelectedQuizDetail(nextQuizDetail);
    setActiveQuiz(nextActiveQuiz);
    setQuizToEdit(nextQuizToEdit);
    if (options?.attempt !== undefined) setCurrentAttempt(nextAttempt);
    if (options?.studyOptions !== undefined) setActiveStudyOptions(nextStudyOptions);
    if (options?.reviewFilter !== undefined) setReviewFilter(nextReviewFilter);

    // Prepare hash URL
    let hash = `#${tab}`;
    if (tab === 'quiz-detail' && nextQuizDetail) {
      hash = `#quiz-detail?id=${nextQuizDetail.id}`;
    } else if (tab === 'quiz-mode' && nextActiveQuiz) {
      hash = `#quiz-mode?id=${nextActiveQuiz.id}`;
    } else if (tab === 'edit-quiz' && nextQuizToEdit) {
      hash = `#edit-quiz?id=${nextQuizToEdit.id}`;
    }

    const stateData = {
      tab,
      quizDetailId: nextQuizDetail?.id || null,
      activeQuizId: nextActiveQuiz?.id || null,
      quizToEditId: nextQuizToEdit?.id || null,
      reviewFilter: nextReviewFilter,
      timestamp: Date.now(),
    };

    try {
      if (replace) {
        window.history.replaceState(stateData, '', hash);
      } else {
        if (window.location.hash !== hash || window.history.state?.tab !== tab) {
          window.history.pushState(stateData, '', hash);
        }
      }
    } catch (e) {
      console.warn('History navigation notice:', e);
    }
  };

  useEffect(()=>{
    const unSubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        const userObj = {
          email: firebaseUser.email || '',
          name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || '',
        };
        setCurrentUser(userObj);
        localStorage.setItem('mcq_user', JSON.stringify(userObj));
        transferGuestDataToUser(userObj.email);
        refreshData();
      } else {
        localStorage.removeItem('mcq_user');
        setCurrentUser(null);
        refreshData();
      }
    });

    return()=>unSubAuth();
  },[]);

  // Synchronize Browser Back / Forward buttons (popstate event)
  useEffect(() => {
    const normalizeRoute = (rawHash: string) => {
      const decoded = decodeURIComponent(rawHash.replace(/^#/, '')).trim();
      const [rawRoute, queryString] = decoded.split('?');
      const route = rawRoute ? rawRoute.replace(/\s+/g, '-') : '';
      return { route, queryString };
    };

    const handlePopState = (event: PopStateEvent) => {
      const state = event.state;
      const { route, queryString } = normalizeRoute(window.location.hash || 'dashboard');
      const params = new URLSearchParams(queryString || '');
      const paramId = params.get('id');

      const targetTab = state?.tab || route || 'dashboard';
      const targetQuizDetailId = state?.quizDetailId || (route === 'quiz-detail' ? paramId : null);
      const targetActiveQuizId = state?.activeQuizId || (route === 'quiz-mode' ? paramId : null);
      const targetQuizToEditId = state?.quizToEditId || (route === 'edit-quiz' ? paramId : null);
      const targetReviewFilter = state?.reviewFilter || 'all';

      setActiveTab(targetTab || 'dashboard');

      if (targetQuizDetailId) {
        const found = quizzes.find((q) => q.id === targetQuizDetailId) || getQuizzes().find((q) => q.id === targetQuizDetailId);
        if (found) setSelectedQuizDetail(found);
      } else if (targetTab === 'dashboard' || targetTab === 'my-quizzes') {
        setSelectedQuizDetail(null);
      }

      if (targetQuizToEditId) {
        const found = quizzes.find((q) => q.id === targetQuizToEditId) || getQuizzes().find((q) => q.id === targetQuizToEditId);
        if (found) setQuizToEdit(found);
      } else if (targetTab !== 'edit-quiz') {
        setQuizToEdit(null);
      }

      if (targetActiveQuizId) {
        const found = quizzes.find((q) => q.id === targetActiveQuizId) || getQuizzes().find((q) => q.id === targetActiveQuizId);
        if (found) setActiveQuiz(found);
      }

      if (targetReviewFilter) {
        setReviewFilter(targetReviewFilter);
      }
    };

    window.addEventListener('popstate', handlePopState);
    const hashChanged=()=>handlePopState({state:null} as PopStateEvent);
    window.addEventListener('hashchange',hashChanged);
    return () => {window.removeEventListener('popstate', handlePopState);window.removeEventListener('hashchange',hashChanged);};
  }, [quizzes]);

  // Handle Initial Load Hash URL
  useEffect(() => {
    const raw = window.location.hash.replace(/^#/, '');
    if (raw) {
      const decoded = decodeURIComponent(raw).trim();
      const [rawRoute, queryString] = decoded.split('?');
      const route = rawRoute ? rawRoute.replace(/\s+/g, '-') : '';
      const params = new URLSearchParams(queryString || '');
      const paramId = params.get('id');
      if (route) {
        setActiveTab(route);
        if (paramId) {
          const loaded = getQuizzes();
          const found = loaded.find((q) => q.id === paramId);
          if (found) {
            if (route === 'quiz-detail') setSelectedQuizDetail(found);
            if (route === 'quiz-mode') setActiveQuiz(found);
            if (route === 'edit-quiz') setQuizToEdit(found);
          }
        }
      }
      try {
        window.history.replaceState(
          {
            tab: route || 'dashboard',
            quizDetailId: paramId || null,
            timestamp: Date.now(),
          },
          '',
          `#${route || 'dashboard'}${queryString ? `?${queryString}` : ''}`
        );
      } catch {}
    } else {
      try {
        window.history.replaceState({ tab: 'dashboard', timestamp: Date.now() }, '', '#dashboard');
      } catch {}
    }
  }, []);

  // Update selected quiz detail if quizzes reload
  useEffect(() => {
    if (activeTab === 'quiz-detail' && !selectedQuizDetail && quizzes.length > 0) {
      const hash = window.location.hash.replace(/^#/, '');
      const [, queryString] = hash.split('?');
      const params = new URLSearchParams(queryString || '');
      const paramId = params.get('id');
      if (paramId) {
        const found = quizzes.find((q) => q.id === paramId);
        if (found) setSelectedQuizDetail(found);
      }
    }
  }, [quizzes, activeTab, selectedQuizDetail]);

  useEffect(() => {
    let unSubQuizzes: (() => void) | null = null;
    let unSubAttempts: (() => void) | null = null;
    let unSubUserDoc: (() => void) | null = null;
    let unSubStarredVocab: (() => void) | null = null;
    let unSubCourses: (() => void) | null = null;
    let unSubProgress: (() => void) | null = null;
    let unSubAllFlashcards: (() => void) | null = null;
    let unSubAllQuizProgress: (() => void) | null = null;
    let unSubPracticeMistakes: (() => void) | null = null;
    let unSubJpd123Access: (() => void) | null = null;

    refreshData();

    const email = currentUser?.email || auth.currentUser?.email;
    if(accountDisabled||!syncAuthIdentity||syncAuthIdentity!==email?.toLowerCase())return;

    if (email) {
      let hasLoadedUserDoc = false;
      // Listen in real-time to user document in Firestore to keep profile name synchronized
      unSubUserDoc = subscribeUserDoc(email, (userDoc) => {
        if (userDoc) {
          hasLoadedUserDoc = true;
          if (userDoc.name && userDoc.name !== currentUser?.name) {
            const updated = { email, name: userDoc.name };
            setCurrentUser(updated);
            localStorage.setItem('mcq_user', JSON.stringify(updated));
          }
        } else if (hasLoadedUserDoc) {
          // Account was explicitly deleted in Firestore on another browser or on server!
          console.warn('Account deleted in Firestore. Real-time automatic logout across browsers...');
          const targetEmail = email;
          logoutUser().catch(() => {});
          clearAllUserData(targetEmail);
          localStorage.removeItem('mcq_user');
          setCurrentUser(null);
          setQuizzes([]);
          setWrongQuestions([]);
          setStats({
            totalQuestions: 0,
            questionsAnswered: 0,
            correctAnswers: 0,
            wrongAnswers: 0,
            accuracy: 0,
            bestScorePercentage: 0,
            quizzesCompleted: 0,
          });
          refreshData();
        }
      });

      // Real-time sync for Starred Vocabulary ("Từ cần lưu ý ghi nhớ") across PC and Phone
      unSubStarredVocab = subscribeStarredVocabulary(email, (cloudWords) => {
        updateStarredWordsFromCloud(cloudWords);
      });

      // Real-time sync for Japanese Study Progress (typing, flashcards, kanji) across PC and Phone
      unSubProgress = subscribeStudyProgress(email, (items) => {
        updateStudyProgressFromCloud(items);
      });

      // Global real-time sync for All Flashcards Progress (PC <-> Phone)
      unSubAllFlashcards = subscribeAllFlashcardProgress(email, (cloudData) => {
        updateAllFlashcardProgressFromCloud(cloudData);
      });

      // Global real-time sync for All Quiz Practice Learning Progress (PC <-> Phone)
      unSubAllQuizProgress = subscribeAllQuizLearningProgress(email, (cloudData) => {
        updateAllQuizLearningProgressFromCloud(cloudData);
      });

      // Global real-time sync for Practice Mistakes Progress (PC <-> Phone)
      unSubPracticeMistakes = subscribePracticeMistakesProgress(email, (cloudData) => {
        updatePracticeMistakesProgressFromCloud(cloudData);
      });
    }

    // Real-time sync for Japanese Courses across PC and Phone (regardless of active tab)
    if (email) {
      unSubCourses = subscribeJapaneseCourses(email, cloud=>{
        if(Array.isArray(cloud))reconcileJapaneseCoursesFromCloud(cloud,email);
      });
    }

    // Real-time sync for JPD123 access list across all devices
    unSubJpd123Access = subscribeJpd123AccessList((emails) => {
      saveAllowedJpd123Emails(emails, true);
    });

    const activeUserId = getEffectiveUserId();

    if (activeUserId && activeUserId !== 'guest_user') {
      unSubQuizzes = subscribeQuizzes(
        activeUserId,
        (incomingQuizzes,deleted) => {
          const cloudQuizzes=reconcileQuizzesFromCloud(incomingQuizzes,deleted);
          // Cloud Firestore is authoritative for logged-in users.
          // This ensures created, edited, and deleted quizzes sync instantly in real-time across all devices.
          setQuizzes(cloudQuizzes);
          // Reconciliation above persists the safe snapshot.
          setSelectedQuizDetail((prev) => {
            if (!prev) return null;
            const updated = cloudQuizzes.find((q) => q.id === prev.id);
            return updated || null;
          });
          setWrongQuestions(getWrongQuestionsList());
          setStats(getGlobalStatistics());
        },
        (err) => {
          console.warn('Quiz subscription notice:', err);
          refreshData();
        }
      );

      unSubAttempts = subscribeAttempts(activeUserId, (cloudAttempts) => {
        const userEmail = currentUser?.email || auth.currentUser?.email || '';
        const sanitized = userEmail.replace(/[^a-z0-9]/g, '_');
        const attemptsKey = `mcq_master_attempts_v1_${sanitized}`;
        localStorage.setItem(attemptsKey, JSON.stringify(cloudAttempts));
        setStats(getGlobalStatistics());
      });
    }

    const handleBeforeUnload = () => {
      flushQuizWrites().catch(() => {});
      flushAllPendingProgressSync().catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushAllPendingProgressSync().catch(() => {});
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (unSubUserDoc) unSubUserDoc();
      if (unSubQuizzes) unSubQuizzes();
      if (unSubAttempts) unSubAttempts();
      if (unSubStarredVocab) unSubStarredVocab();
      if (unSubCourses) unSubCourses();
      if (unSubProgress) unSubProgress();
      if (unSubAllFlashcards) unSubAllFlashcards();
      if (unSubAllQuizProgress) unSubAllQuizProgress();
      if (unSubPracticeMistakes) unSubPracticeMistakes();
      if (unSubJpd123Access) unSubJpd123Access();
    };
  }, [currentUser?.email,syncAuthIdentity,accountDisabled]);

  const handleStartQuizWithOptions = (quizId: string, options?: StudyOptions) => {
    const target = quizzes.find((q) => q.id === quizId);
    if (!target) return;
    if (target.questions.length === 0) {
      alert('Bộ đề này chưa có câu hỏi nào. Vui lòng thêm câu hỏi trước khi thi!');
      return;
    }
    navigateTo('quiz-mode', { activeQuiz: target, studyOptions: options });
  };

  const handleQuizCompleted = (attempt: QuizAttempt) => {
    saveAttempt(attempt);
    // Bộ đề từ link chia sẻ ở chế độ lớp học → gửi điểm cho người chia sẻ
    const src = quizzes.find((q) => q.id === attempt.quizId);
    if (src?.sharedFrom && src.sharedClassMode && (attempt.mode || 'normal') === 'normal') {
      submitSharedResult(src.sharedFrom, {
        score: attempt.correctAnswers,
        total: attempt.totalQuestions,
        name: currentUser?.name,
      }).catch(() => {});
    }
    setCurrentAttempt(attempt);
    refreshData();
    navigateTo('quiz-result', { attempt });
  };

  const handleSaveQuiz = (quiz: Quiz) => {
    saveQuiz(quiz);
    refreshData();
    navigateTo('dashboard', { quizDetail: null, quizToEdit: null });
  };

  const handleDeleteQuiz = (quizId: string) => {
    deleteQuiz(quizId);
    if (selectedQuizDetail?.id === quizId) {
      setSelectedQuizDetail(null);
    }
    refreshData();
  };

  const handlePracticeSingleQuestion = (quizId: string, questionId: string) => {
    const parentQuiz = quizzes.find((q) => q.id === quizId);
    if (!parentQuiz) return;

    const question = parentQuiz.questions.find((q) => q.id === questionId);
    if (!question) return;

    const singleQuiz: Quiz = {
      id: `single-${Date.now()}`,
      title: `Practice: ${question.question.substring(0, 30)}...`,
      description: `Targeted practice for difficult question`,
      subject: parentQuiz.subject,
      topic: parentQuiz.topic,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      timesCompleted: 0,
      questions: [question],
    };

    navigateTo('quiz-mode', { activeQuiz: singleQuiz });
  };

  const handleResetDemo = () => {
    if (window.confirm('Khôi phục lại dữ liệu demo ban đầu?')) {
      resetToDemoData();
      refreshData();
      navigateTo('dashboard', { quizDetail: null });
    }
  };

  const handleClearAll = async () => {
    const SUPER_ADMIN = 'daiduong4112006@gmail.com';
    if (currentUser?.email?.toLowerCase().trim() !== SUPER_ADMIN) {
      alert('BẢO MẬT HỆ THỐNG:\n\nChỉ tài khoản Quản trị viên tối cao (daiduong4112006@gmail.com) mới có quyền Reset Server và xóa toàn bộ dữ liệu!');
      return;
    }

    if (
      window.confirm(
        'XÁC NHẬN XÓA TÀI KHOẢN VÀ DỮ LIỆU CỦA BẠN:\n\nToàn bộ bộ đề, lượt làm bài, cài đặt của tài khoản này trên máy chủ và trên máy sẽ bị xóa, tài khoản sẽ bị đăng xuất. (Dữ liệu của người dùng khác không bị ảnh hưởng – việc quản trị dữ liệu toàn hệ thống thực hiện trong Supabase Dashboard.)'
      )
    ) {
      try {
        await deleteCurrentUserAccount();
      } catch (error) {
        alert('Chưa xóa được tài khoản: '+(error as Error).message);
        return;
      }
      try {
        await logoutUser();
      } catch (e) {
        console.error('Logout error during clear:', e);
      }
      clearAllUserData(currentUser?.email);
      localStorage.removeItem('mcq_user');
      setCurrentUser(null);
      setQuizzes([]);
      setWrongQuestions([]);
      setStats({
        totalQuestions: 0,
        questionsAnswered: 0,
        correctAnswers: 0,
        wrongAnswers: 0,
        accuracy: 0,
        bestScorePercentage: 0,
        quizzesCompleted: 0,
      });
      navigateTo('dashboard', { quizDetail: null });
      alert('Đã xóa tài khoản và toàn bộ dữ liệu của bạn.');
    }
  };

  const handleExportBackup = () => {
    const backupData = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      quizzes,
      attempts: localStorage.getItem('mcq_master_attempts_v1')
        ? JSON.parse(localStorage.getItem('mcq_master_attempts_v1')!)
        : [],
    };

    const jsonStr = JSON.stringify(backupData, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mcq_master_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const subjectsList = getSubjectsList(quizzes);

  const pageTitle = getPageTitle(activeTab);
  if(accountDisabled)return <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"><Lock size={36}/><h1>Tài khoản đã bị tạm khóa</h1><p>Liên hệ quản trị viên để được hỗ trợ.</p><button onClick={async()=>{await logoutUser();localStorage.removeItem('mcq_user');setCurrentUser(null);setAccountDisabled(false);}}>Đăng xuất</button></div>;

  // Yêu cầu đăng nhập cho TOÀN BỘ ứng dụng — chưa login thì chỉ thấy màn welcome
  if (!currentUser) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-br from-indigo-50 via-slate-50 to-purple-50 dark:from-slate-950 dark:via-slate-950 dark:to-indigo-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 antialiased">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-8 space-y-6">
          <div className="text-center space-y-3">
            <div className="w-20 h-20 mx-auto rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg">
              <span className="text-3xl">📘</span>
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">DUN MASTER</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Ôn luyện trắc nghiệm · Flashcard · JPD123</p>
          </div>
          <div className="rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 p-4 text-center space-y-2">
            <div className="text-3xl">🔒</div>
            <p className="text-sm font-bold text-indigo-900 dark:text-indigo-200">Cần đăng nhập để sử dụng</p>
            <p className="text-xs text-slate-600 dark:text-slate-400">Tất cả tính năng của ứng dụng chỉ khả dụng sau khi đăng nhập tài khoản.</p>
          </div>
          <button
            type="button"
            onClick={() => setIsAuthModalOpen(true)}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white text-sm font-extrabold shadow-md transition-all cursor-pointer"
          >
            Đăng nhập / Đăng ký
          </button>
          <p className="text-[11px] text-center text-slate-400">Ứng dụng lưu tiến độ học và bộ đề của bạn sau khi đăng nhập.</p>
        </div>
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={() => setIsAuthModalOpen(false)}
          currentUser={currentUser}
          onLoginSuccess={(user) => {
            setCurrentUser(user);
            localStorage.setItem('mcq_user', JSON.stringify(user));
            transferGuestDataToUser(user.email);
            refreshData();
            setIsAuthModalOpen(false);
          }}
          onLogout={() => {
            setCurrentUser(null);
            localStorage.removeItem('mcq_user');
          }}
        />
      </div>
    );
  }

  return (
    <div data-grid={activeTab!=='japanese'&&preferences.showGrid} style={{position:'relative',zIndex:1}} className={`mcq-experience ${preferences.focusMode&&['quiz-mode','review-mode'].includes(activeTab)?'mcq-focus':''} min-h-screen w-full max-w-full overflow-x-clip text-slate-900 dark:text-slate-100 flex flex-col md:flex-row antialiased`}>
      <Snowfall disabled={!preferences.snowfallEnabled || preferences.reduceMotion || ['quiz-mode','review-mode','practice-mistakes'].includes(activeTab)} />
      {isLocalTestEnvironment&&<div className="fixed bottom-3 left-3 z-[200] rounded-xl border border-amber-500 bg-slate-900 text-amber-200 text-[10px] p-2 shadow-lg"><strong>KIỂM THỬ CỤC BỘ · DỮ LIỆU GIẢ LẬP</strong><button className="ml-3 underline cursor-pointer" onClick={async()=>{await logoutUser();localStorage.clear();window.location.reload();}}>Dọn phiên kiểm thử</button></div>}
      {/* Left Sidebar Navigation */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          navigateTo(tab);
        }}
        onCreateNewQuiz={() => {
          navigateTo('import-export', { quizToEdit: null });
        }}
        title={pageTitle}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        selectedSubject={selectedSubject}
        onSubjectChange={setSelectedSubject}
        subjectsList={(() => {
          const set = new Set<string>();
          quizzes.forEach((q) => {
            if (q.subject && q.subject.trim()) set.add(q.subject.trim());
          });
          return ['All', ...Array.from(set)];
        })()}
        currentUser={currentUser}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        isDarkMode={isDarkMode}
        onToggleDarkMode={handleToggleDarkMode}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-h-screen md:h-screen overflow-hidden">
        <EmailVerifyBanner />
        {/* Scrollable Main Workspace */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 pt-2 pb-4 sm:pb-6 lg:pb-8">
          <CloudSyncStatus email={currentUser?.email}/>
          <Suspense fallback={<PageLoading />}>
          {/* Main List: My Quizzes */}
          {(activeTab === 'dashboard' || activeTab === 'my-quizzes' || !['dashboard', 'my-quizzes', 'quiz-detail', 'create-quiz', 'edit-quiz', 'quiz-mode', 'quiz-result', 'review-mode', 'practice-mistakes', 'statistics', 'import-export', 'saved-vocabulary', 'japanese', 'settings', 'admin', 'shared', 'sync-migration', 'reset-password'].includes(activeTab)) && (
            <Dashboard
              quizzes={quizzes}
              onStartQuizWithOptions={handleStartQuizWithOptions}
              onSelectQuizDetails={(quiz) => {
                navigateTo('quiz-detail', { quizDetail: quiz });
              }}
              onEditQuiz={(id) => {
                const target = quizzes.find((q) => q.id === id);
                if (target) {
                  navigateTo('edit-quiz', { quizToEdit: target });
                }
              }}
              onDeleteQuiz={handleDeleteQuiz}
              onCreateQuiz={() => {
                navigateTo('import-export', { quizToEdit: null });
              }}
              onNavigateToImport={() => navigateTo('import-export')}
              onPracticeQuizMistakes={(quizId) => {
                const target = quizzes.find((q) => q.id === quizId);
                if (target) {
                  // Filter quiz to wrong questions only
                  const wrongQs = target.questions.filter(
                    (q) => q.timesAnswered > 0 && q.timesCorrect / q.timesAnswered < 0.8
                  );
                  if (wrongQs.length === 0) {
                    alert('Bộ đề này chưa có câu hỏi nào bị làm sai!');
                    return;
                  }
                  const wrongQuiz: Quiz = {
                    ...target,
                    title: `${target.title} - (Luyện câu sai)`,
                    questions: wrongQs,
                  };
                  navigateTo('quiz-mode', { activeQuiz: wrongQuiz });
                }
              }}
              searchTerm={searchTerm}
              selectedSubject={selectedSubject}
              currentUser={currentUser}
              onOpenAuthModal={() => setIsAuthModalOpen(true)}
              onQuizCreated={(newQuiz) => {
                refreshData();
                navigateTo('quiz-detail', { quizDetail: newQuiz });
              }}
            />
          )}

          {/* Bộ đề được chia sẻ (mở từ link #shared?id=...) - YÊU CẦU ĐĂNG NHẬP */}
          {activeTab === 'shared' && (
            currentUser ? (
              <SharedQuizPage
                quizzes={quizzes}
                onSaveCopy={(copy) => {
                  const list = saveQuiz(copy);
                  setQuizzes(list);
                  return list.find((x) => x.id === copy.id) || copy;
                }}
                onOpenQuiz={(quiz) => navigateTo('quiz-detail', { quizDetail: quiz })}
                onBack={() => navigateTo('dashboard')}
              />
            ) : (
              <div className="max-w-md mx-auto mt-20 p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-md text-center space-y-4">
                <div className="w-14 h-14 mx-auto rounded-full bg-indigo-100 dark:bg-indigo-950 flex items-center justify-center">
                  <span className="text-2xl">🔒</span>
                </div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">Cần đăng nhập để mở bộ đề được chia sẻ</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">Bạn phải đăng nhập tài khoản DUN MASTER trước khi xem và lưu bộ đề từ link chia sẻ.</p>
                <button
                  type="button"
                  onClick={() => setIsAuthModalOpen(true)}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold cursor-pointer transition-all"
                >
                  Đăng nhập ngay
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('dashboard')}
                  className="w-full py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Quay về trang chính
                </button>
              </div>
            )
          )}

          {/* Full-Screen Quiz Details Page */}
          {activeTab === 'quiz-detail' && (
            selectedQuizDetail ? (
              <QuizDetailPage
                quiz={selectedQuizDetail}
                currentUser={currentUser}
                onOpenAuthModal={() => setIsAuthModalOpen(true)}
                onUpdateQuiz={(updatedQuiz) => {
                  const list = saveQuiz(updatedQuiz);
                  setQuizzes(list);
                  setSelectedQuizDetail(updatedQuiz);
                  setWrongQuestions(getWrongQuestionsList());
                  setStats(getGlobalStatistics());
                }}
                onBack={() => {
                  navigateTo('dashboard', { quizDetail: null });
                }}
                onStartPractice={(quizId, options, customQuestionsList) => {
                  if (customQuestionsList) {
                    navigateTo('quiz-mode', { activeQuiz: customQuestionsList, studyOptions: options });
                  } else {
                    handleStartQuizWithOptions(quizId, options);
                  }
                }}
                onEditQuiz={(id) => {
                  const target = quizzes.find((q) => q.id === id);
                  if (target) {
                    navigateTo('edit-quiz', { quizToEdit: target });
                  }
                }}
                onDeleteQuiz={(id) => {
                  handleDeleteQuiz(id);
                  navigateTo('dashboard', { quizDetail: null });
                }}
              />
            ) : (
              <div className="py-20 text-center space-y-4">
                <p className="text-sm text-slate-500 dark:text-slate-400">Không tìm thấy thông tin bộ đề hoặc đang tải...</p>
                <button
                  type="button"
                  onClick={() => navigateTo('dashboard')}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold"
                >
                  Quay lại trang chủ
                </button>
              </div>
            )
          )}

          {/* Create or Edit Quiz */}
          {(activeTab === 'create-quiz' || activeTab === 'edit-quiz') && (
            currentUser ? (
              <QuizFormPage
                quizToEdit={quizToEdit}
                onSaveQuiz={handleSaveQuiz}
                onCancel={() => navigateTo('dashboard', { quizToEdit: null })}
              />
            ) : (
              <div className="p-8 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-4 max-w-md mx-auto my-12 shadow-sm">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 mx-auto border border-indigo-100 dark:border-indigo-900">
                  <Lock className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-extrabold text-lg text-slate-900 dark:text-slate-100">
                    Yêu cầu đăng nhập
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Bạn cần Đăng ký hoặc Đăng nhập để tạo bộ đề mới và lưu dữ liệu cá nhân.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAuthModalOpen(true)}
                  className="w-full py-2.5 px-4 text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition-all cursor-pointer shadow-xs active:scale-[0.98]"
                >
                  Đăng ký / Đăng nhập ngay
                </button>
              </div>
            )
          )}

          {/* Quiz Mode Runner */}
          {activeTab === 'quiz-mode' && (
            activeQuiz ? (
              <QuizPage
                quiz={activeQuiz}
                studyOptions={activeStudyOptions}
                onQuizCompleted={handleQuizCompleted}
                onExit={() => {
                  if (selectedQuizDetail) {
                    navigateTo('quiz-detail', { quizDetail: selectedQuizDetail });
                  } else {
                    navigateTo('dashboard');
                  }
                }}
              />
            ) : (
              <div className="py-20 text-center space-y-4">
                <p className="text-sm text-slate-500 dark:text-slate-400">Không tìm thấy bài luyện tập hoặc đã hoàn thành.</p>
                <button
                  type="button"
                  onClick={() => navigateTo('dashboard')}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold"
                >
                  Quay lại trang chủ
                </button>
              </div>
            )
          )}

          {/* Quiz Result Screen */}
          {activeTab === 'quiz-result' && (
            currentAttempt ? (
              <QuizResult
                attempt={currentAttempt}
                onReviewAll={() => {
                  navigateTo('review-mode', { reviewFilter: 'all' });
                }}
                onReviewWrong={() => {
                  navigateTo('review-mode', { reviewFilter: 'wrong' });
                }}
                onRetry={() => {
                  if (currentAttempt) {
                    handleStartQuizWithOptions(currentAttempt.quizId);
                  }
                }}
                onDashboard={() => navigateTo('dashboard', { quizDetail: null })}
              />
            ) : (
              <div className="py-20 text-center space-y-4">
                <p className="text-sm text-slate-500 dark:text-slate-400">Chưa có kết quả bài thi.</p>
                <button
                  type="button"
                  onClick={() => navigateTo('dashboard')}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold"
                >
                  Quay lại trang chủ
                </button>
              </div>
            )
          )}

          {/* Answer Review Page */}
          {activeTab === 'review-mode' && (
            currentAttempt ? (
              <ReviewPage
                attempt={currentAttempt}
                initialFilter={reviewFilter}
                onBackToDashboard={() => navigateTo('dashboard', { quizDetail: null })}
                onRetry={() => handleStartQuizWithOptions(currentAttempt.quizId)}
              />
            ) : (
              <div className="py-20 text-center space-y-4">
                <p className="text-sm text-slate-500 dark:text-slate-400">Chưa có kết quả để xem lại.</p>
                <button
                  type="button"
                  onClick={() => navigateTo('dashboard')}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold"
                >
                  Quay lại trang chủ
                </button>
              </div>
            )
          )}

          {/* Practice Mistakes Mode */}
          {activeTab === 'practice-mistakes' && (
            <PracticeMistakes
              wrongQuestionsList={wrongQuestions}
              onRefreshList={() => setWrongQuestions(getWrongQuestionsList())}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          )}

          {/* Statistics Analytics */}
          {activeTab === 'statistics' && (
            <Statistics
              stats={stats}
              quizzes={quizzes}
              onPracticeSingleQuestion={handlePracticeSingleQuestion}
            />
          )}

          {/* Import & Export */}
          {activeTab === 'import-export' && (
            currentUser ? (
              <ImportQuiz
                quizzes={quizzes}
                onSaveImportedQuiz={handleSaveQuiz}
                onAppendToQuiz={(targetId, parsedQs) => {
                  const target = quizzes.find((q) => q.id === targetId);
                  if (!target) return;
                  const newQuestions: Question[] = parsedQs.map((q, idx) => ({
                    id: `q-appended-${Date.now()}-${idx}`,
                    question: q.question,
                    options: q.options,
                    correctAnswer: q.correctAnswer,
                    correctAnswers: q.correctAnswers || [q.correctAnswer],
                    explanation: q.explanation,
                    note: q.note,
                    difficulty: q.difficulty,
                    imageUrl: q.imageUrl,
                    timesAnswered: 0,
                    timesCorrect: 0,
                    timesWrong: 0,
                    mastered: false,
                  }));
                  const updated = {
                    ...target,
                    questions: [...target.questions, ...newQuestions],
                  };
                  saveQuiz(updated);
                  refreshData();
                  navigateTo('dashboard', { quizDetail: null });
                }}
              />
            ) : (
              <div className="p-8 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-4 max-w-md mx-auto my-12 shadow-sm">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 mx-auto border border-indigo-100 dark:border-indigo-900">
                  <Lock className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-extrabold text-lg text-slate-900 dark:text-slate-100">
                    Yêu cầu đăng nhập
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Bạn cần Đăng ký hoặc Đăng nhập để nhập / xuất file bộ đề thi của riêng bạn.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAuthModalOpen(true)}
                  className="w-full py-2.5 px-4 text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition-all cursor-pointer shadow-xs active:scale-[0.98]"
                >
                  Đăng ký / Đăng nhập ngay
                </button>
              </div>
            )
          )}

          {/* Saved Vocabulary Notes Section */}
          {activeTab === 'saved-vocabulary' && (
            <SavedVocabularyPage onBackToDashboard={() => navigateTo('dashboard')} />
          )}

          {/* Japanese Learning Section */}
          {activeTab === 'japanese' && (
            <SubjectsPage
              currentUser={currentUser}
              onBackToDashboard={() => navigateTo('dashboard')}
            />
          )}

          {activeTab==='reset-password'&&<ResetPasswordPage/>}
          {activeTab==='sync-migration'&&<SupabaseMigrationPage/>}
          {activeTab==='admin'&&<AdminPage/>}
          {/* Settings */}
          {activeTab === 'settings' && (
            <SettingsPage
              currentUser={currentUser}
              onResetDemoData={handleResetDemo}
              onExportAllBackup={handleExportBackup}
              onClearAllData={handleClearAll}
              isDarkMode={isDarkMode}
              onToggleDarkMode={handleToggleDarkMode}
              soundEnabled={soundEnabled}
              onToggleSound={handleToggleSound}
            />
          )}
          </Suspense>
        </main>
      </div>

      {/* User Auth Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        currentUser={currentUser}
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          localStorage.setItem('mcq_user', JSON.stringify(user));
          transferGuestDataToUser(user.email);
          refreshData();
        }}
        onLogout={() => {
          setCurrentUser(null);
          localStorage.removeItem('mcq_user');
        }}
      />

      {/* Keyboard Shortcuts Cheat Sheet Modal */}
      <KeyboardShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />
    </div>
  );
}
