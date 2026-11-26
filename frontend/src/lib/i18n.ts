import type {
  ConceptLesson,
  ImageAnalysisResult,
  LocalizedConceptText,
  LocalizedLessonText,
} from "@/lib/analyzeImage";
import type { NarrationSection } from "@/lib/narrateConcept";

export type AppLanguage = "en" | "hi" | "gu";

export const DEFAULT_LANGUAGE: AppLanguage = "en";
export const LANGUAGE_STORAGE_KEY = "ai-guru-language";

export interface LanguageOption {
  code: AppLanguage;
  nativeLabel: string;
  shortBadge: string;
  emoji: string;
  englishName: string;
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  {
    code: "en",
    nativeLabel: "English",
    shortBadge: "ABC",
    emoji: "🌟",
    englishName: "English",
  },
  {
    code: "hi",
    nativeLabel: "हिन्दी",
    shortBadge: "अ आ",
    emoji: "🪷",
    englishName: "Hindi",
  },
  {
    code: "gu",
    nativeLabel: "ગુજરાતી",
    shortBadge: "ક ખ",
    emoji: "🪁",
    englishName: "Gujarati",
  },
] as const;

export function isAppLanguage(value: unknown): value is AppLanguage {
  return value === "en" || value === "hi" || value === "gu";
}

export type AppMessageKey =
  | "uploadEmpty"
  | "uploadTooBig"
  | "uploadInvalidType"
  | "uploadNetworkError"
  | "uploadFailed"
  | "uploadPreviewFailed"
  | "analyzeTimeout"
  | "analyzeNetworkError"
  | "analyzeFailed"
  | "cameraUnsupported"
  | "cameraPermissionDenied"
  | "cameraNotFound"
  | "cameraBusy"
  | "cameraOverconstrained"
  | "cameraStartError"
  | "narrationQuotaError"
  | "narrationTimeoutError"
  | "narrationNetworkError"
  | "narrationFailedError"
  | "videoTimeout"
  | "videoNetworkError"
  | "videoFailed"
  | "speechUnsupported";

export interface UiCopy {
  languageSelectorLabel: string;
  chooseLanguagePrompt: string;
  homeTitle: string;
  homeSubtitle: string;
  magicalBookAria: string;
  takePicture: string;
  uploadPicture: string;
  uploadPictureAria: string;
  sendingPicture: string;
  sendingAlt: string;
  guruReading: string;
  readingAlt: string;
  readyLessonAlt: string;
  conceptsReady: (count: number) => string;
  openLesson: string;
  unreadableAlt: string;
  retakePicture: string;
  dismiss: string;
  dismissErrorAria: string;
  tryAgain: string;
  tryReadingAgain: string;
  fallbackPageLabel: string;
  footerMagic: string;
  mascotAria: string;
  mascotGreeting: string;
  mascotGiggle: string;
  cameraCloseAria: string;
  cameraCaptureAria: string;
  cameraPreviewTitle: string;
  cameraPreviewSubtitle: string;
  cameraErrorTitle: string;
  cameraErrorSubtitle: string;
  cameraDefaultTitle: string;
  cameraDefaultSubtitle: string;
  cameraWakingUp: string;
  cameraAllowHint: string;
  cameraCancel: string;
  cameraTapToSnap: string;
  cameraGettingReady: string;
  cameraCapturedAlt: string;
  cameraUsePicture: string;
  cameraClose: string;
  lessonCloseAria: string;
  lessonThumbnailAlt: string;
  lessonConceptProgress: (current: number, total: number) => string;
  lessonChooseConceptAria: string;
  lessonConceptTabAria: (index: number, title: string) => string;
  lessonWhatItMeans: string;
  lessonWatchAndLearn: string;
  lessonVideoAria: (title: string) => string;
  lessonRealLifeExample: string;
  lessonGurusStory: string;
  lessonPrevious: string;
  lessonNext: string;
  lessonAllDone: string;
  narrationListenShort: string;
  narrationListenFull: string;
  narrationLoading: string;
  narrationStop: string;
  narrationRetry: string;
  narrationPlayAria: (section: NarrationSection) => string;
  narrationStopAria: (section: NarrationSection) => string;
  narrationLoadingAria: (section: NarrationSection) => string;
  videoGenerating: string;
  videoPlayStory: string;
  videoPauseStory: string;
  videoResumeStory: string;
  videoReplay: string;
  interactiveTapPrompt: string;
  interactiveAllCounted: string;
  interactiveAddMore: (count: number) => string;
  interactiveWatchMp4: string;
  interactivePlayMode: string;
  interactiveDucksLabel: string;
  interactiveBalloonsLabel: string;
  interactiveDurationBadge: (narSec: number, maxSec: number) => string;
  videoVoiceOnAria: string;
  videoVoiceOffAria: string;
  videoRetry: string;
  videoVoiceUnavailable: (languageName: string) => string;
  savedChaptersHeading: string;
  builtinBadge: string;
  addMorePages: string;
  createChapterLesson: string;
  clearPages: string;
  pagesQueuedLabel: (count: number) => string;
  pagesBadge: (count: number) => string;
  chapterReviewTitle: string;
  chapterReviewSubtitle: string;
  chapterReviewStart: string;
  chapterReviewConceptsHeading: (count: number) => string;
  practiceQaTitle: string;
  qaCorrectFeedback: string;
  qaTryAgainFeedback: string;
  measurementSubSceneLabel: (current: number, total: number) => string;
  measurementConvertBtn: string;
  measurementUnitRelationBtn: string;
  messages: Record<AppMessageKey, string>;
}

const UI_COPY: Record<AppLanguage, UiCopy> = {
  en: {
    languageSelectorLabel: "Choose language",
    chooseLanguagePrompt: "Speak & learn in:",
    homeTitle: "Hey Little Explorer! 🌈",
    homeSubtitle: "What shall we learn today?",
    magicalBookAria:
      "An open magical storybook with floating letters, numbers, rainbow, stars, and a smiling planet",
    takePicture: "Take a Picture",
    uploadPicture: "Upload a Picture",
    uploadPictureAria: "Upload a picture",
    sendingPicture: "Sending your picture to Guru... ✨",
    sendingAlt: "Uploading picture thumbnail",
    guruReading: "Guru is reading your book...",
    readingAlt: "Book page thumbnail",
    readyLessonAlt: "Ready lesson thumbnail",
    conceptsReady: (count) =>
      `${count} fun ${count === 1 ? "concept" : "concepts"} ready!`,
    openLesson: "Open Lesson",
    unreadableAlt: "Unreadable picture thumbnail",
    retakePicture: "Retake Picture",
    dismiss: "Dismiss",
    dismissErrorAria: "Dismiss error message",
    tryAgain: "Try Again",
    tryReadingAgain: "Try Reading Again",
    fallbackPageLabel: "Your book page",
    footerMagic: "Let's make learning magical!",
    mascotAria: "Say hi to Guru, your friendly learning mascot",
    mascotGreeting: "Hi, I'm Guru!",
    mascotGiggle: "Yay! Hi Explorer!",
    cameraCloseAria: "Close camera",
    cameraCaptureAria: "Capture photograph",
    cameraPreviewTitle: "Ooh, Great Shot!",
    cameraPreviewSubtitle: "Look at your picture below!",
    cameraErrorTitle: "Camera Check",
    cameraErrorSubtitle: "Let's fix this together",
    cameraDefaultTitle: "Snap a Magical Picture!",
    cameraDefaultSubtitle: "Point at something fun to learn about",
    cameraWakingUp: "Waking up your camera...",
    cameraAllowHint: 'Tap "Allow" if your browser asks!',
    cameraCancel: "Cancel",
    cameraTapToSnap: "Tap to take picture!",
    cameraGettingReady: "Getting camera ready...",
    cameraCapturedAlt: "Captured photograph preview",
    cameraUsePicture: "Use This Picture",
    cameraClose: "Close",
    lessonCloseAria: "Close lesson",
    lessonThumbnailAlt: "Scanned textbook page thumbnail",
    lessonConceptProgress: (current, total) => `${current} / ${total}`,
    lessonChooseConceptAria: "Choose a concept",
    lessonConceptTabAria: (index, title) => `Step ${index}: ${title}`,
    lessonWhatItMeans: "What It Means",
    lessonWatchAndLearn: "Watch & Learn",
    lessonVideoAria: (title) => `${title} learning video`,
    lessonRealLifeExample: "Real-Life Example",
    lessonGurusStory: "Guru's Story",
    lessonPrevious: "Back",
    lessonNext: "Next",
    lessonAllDone: "All Done!",
    narrationListenShort: "Listen",
    narrationListenFull: "Listen to Full Lesson",
    narrationLoading: "Getting Voice...",
    narrationStop: "Stop",
    narrationRetry: "Try Again",
    narrationPlayAria: (section) => {
      switch (section) {
        case "title":
          return "Listen to concept title";
        case "explanation":
          return "Listen to what it means";
        case "example":
          return "Listen to real-life example";
        case "story":
          return "Listen to Guru's story";
        case "full":
          return "Listen to full lesson narration";
      }
    },
    narrationStopAria: (section) => {
      switch (section) {
        case "title":
          return "Stop reading concept title";
        case "explanation":
          return "Stop reading explanation";
        case "example":
          return "Stop reading real-life example";
        case "story":
          return "Stop reading Guru's story";
        case "full":
          return "Stop full lesson narration";
      }
    },
    narrationLoadingAria: (section) => `Loading audio for ${section}`,
    videoGenerating: "Guru is drawing your cartoon...",
    videoPlayStory: "Play",
    videoPauseStory: "Pause",
    videoResumeStory: "Resume",
    videoReplay: "Replay",
    interactiveTapPrompt: "Tap objects to count & add!",
    interactiveAllCounted: "Yay! You counted them all!",
    interactiveAddMore: (count) => `+ Add ${count}`,
    interactiveWatchMp4: "Cartoon Video",
    interactivePlayMode: "Interactive Play",
    interactiveDucksLabel: "Ducks",
    interactiveBalloonsLabel: "Balloons",
    interactiveDurationBadge: (narSec, maxSec) =>
      `${narSec.toFixed(1)}s / ${maxSec.toFixed(0)}s`,
    videoVoiceOnAria: "Mute video narration",
    videoVoiceOffAria: "Unmute video narration",
    videoRetry: "Try Cartoon Again",
    videoVoiceUnavailable: (languageName) =>
      `No ${languageName} voice is installed on this browser yet — watching cartoon silently.`,
    savedChaptersHeading: "Your Chapters",
    builtinBadge: "Starter",
    addMorePages: "+ Add Page",
    createChapterLesson: "Create Chapter Lesson",
    clearPages: "Clear",
    pagesQueuedLabel: (count) =>
      `${count} textbook ${count === 1 ? "page" : "pages"} ready to read`,
    pagesBadge: (count) => `${count} ${count === 1 ? "page" : "pages"}`,
    chapterReviewTitle: "Here Is What Guru Found!",
    chapterReviewSubtitle: "Check the extracted topics before we start playing and learning:",
    chapterReviewStart: "Start Learning!",
    chapterReviewConceptsHeading: (count) => `${count} Concepts & Activities`,
    practiceQaTitle: "Quick Brain Check!",
    qaCorrectFeedback: "Yay! You got it right!",
    qaTryAgainFeedback: "Nice try! Let's check again!",
    measurementSubSceneLabel: (current, total) => `Example ${current} of ${total}`,
    measurementConvertBtn: "Convert!",
    measurementUnitRelationBtn: "10 × 100g = 1 kg!",
    messages: {
      uploadEmpty: "That picture file looks empty! Please choose another one.",
      uploadTooBig:
        "That picture is too big! Please pick one smaller than 15 MB.",
      uploadInvalidType: "Please choose a JPG, JPEG, PNG, or WEBP picture!",
      uploadNetworkError:
        "Oops! Guru couldn't reach the helper server. Please make sure it's running and try again!",
      uploadFailed: "Oops! We couldn't upload that picture. Please try again!",
      uploadPreviewFailed:
        "Oops! We couldn't read that picture. Please try another one!",
      analyzeTimeout:
        "Guru took a little too long reading that page. Please try again!",
      analyzeNetworkError:
        "Oops! Guru couldn't reach the helper server to read your book. Please try again!",
      analyzeFailed:
        "Oops! Guru couldn't read that book page right now. Please try again!",
      cameraUnsupported:
        "Your browser doesn't support live camera here. Please upload a picture instead!",
      cameraPermissionDenied:
        "Camera permission is off. Ask a grown-up to allow the camera, or upload a picture!",
      cameraNotFound:
        "We couldn't find a camera on this device. You can upload a picture instead!",
      cameraBusy:
        "Your camera is busy in another app. Close the other app and try again!",
      cameraOverconstrained:
        "We couldn't match the camera settings. Please try again!",
      cameraStartError:
        "Oops! We couldn't open the camera right now. Try again or upload a picture!",
      narrationQuotaError:
        "Guru's voice needs a short rest right now. Please try again shortly!",
      narrationTimeoutError:
        "Guru took a little too long preparing the voice clip. Please try again!",
      narrationNetworkError:
        "Oops! Guru couldn't reach the voice helper. Please try again!",
      narrationFailedError:
        "Oops! Guru couldn't play that voice clip right now. Please try again!",
      videoTimeout:
        "Guru took a little too long drawing that cartoon video. Please try again!",
      videoNetworkError:
        "Oops! Guru couldn't reach the video helper right now. Please try again!",
      videoFailed:
        "Oops! Guru couldn't finish that cartoon right now. Please tap to try again!",
      speechUnsupported:
        "This browser does not support spoken voice playback.",
    },
  },
  hi: {
    languageSelectorLabel: "भाषा चुनें",
    chooseLanguagePrompt: "अपनी भाषा चुनें:",
    homeTitle: "नमस्ते नन्हे दोस्त! 🌈",
    homeSubtitle: "आज हम क्या सीखेंगे?",
    magicalBookAria:
      "अक्षरों, संख्याओं, इंद्रधनुष, तारों और मुस्कुराते ग्रह वाली जादुई खुली किताब",
    takePicture: "फोटो खींचो",
    uploadPicture: "फोटो अपलोड करो",
    uploadPictureAria: "फोटो अपलोड करें",
    sendingPicture: "आपकी फोटो गुरु के पास जा रही है... ✨",
    sendingAlt: "अपलोड हो रही फोटो",
    guruReading: "गुरु आपकी किताब पढ़ रहे हैं...",
    readingAlt: "किताब के पन्ने की फोटो",
    readyLessonAlt: "तैयार पाठ की फोटो",
    conceptsReady: (count) => `${count} मज़ेदार बातें तैयार हैं!`,
    openLesson: "पाठ खोलो",
    unreadableAlt: "धुंधली फोटो",
    retakePicture: "फिर से फोटो खींचो",
    dismiss: "बंद करें",
    dismissErrorAria: "संदेश बंद करें",
    tryAgain: "फिर से कोशिश करें",
    tryReadingAgain: "फिर से पढ़ें",
    fallbackPageLabel: "आपकी किताब का पन्ना",
    footerMagic: "आओ सीखने को जादुई बनाएं!",
    mascotAria: "अपने प्यारे दोस्त गुरु को नमस्ते बोलें",
    mascotGreeting: "नमस्ते, मैं गुरु हूँ!",
    mascotGiggle: "वाह! नमस्ते दोस्त!",
    cameraCloseAria: "कैमरा बंद करें",
    cameraCaptureAria: "फोटो खींचें",
    cameraPreviewTitle: "वाह, बढ़िया फोटो!",
    cameraPreviewSubtitle: "नीचे अपनी फोटो देखो!",
    cameraErrorTitle: "कैमरा जांच",
    cameraErrorSubtitle: "आओ इसे ठीक करें",
    cameraDefaultTitle: "जादुई फोटो खींचो!",
    cameraDefaultSubtitle: "किताब के पन्ने की ओर कैमरा दिखाओ",
    cameraWakingUp: "कैमरा शुरू हो रहा है...",
    cameraAllowHint: 'अगर पूछा जाए तो "Allow" दबाएं!',
    cameraCancel: "रद्द करें",
    cameraTapToSnap: "फोटो लेने के लिए दबाएं!",
    cameraGettingReady: "कैमरा तैयार हो रहा है...",
    cameraCapturedAlt: "खींची गई फोटो",
    cameraUsePicture: "यह फोटो इस्तेमाल करें",
    cameraClose: "बंद करें",
    lessonCloseAria: "पाठ बंद करें",
    lessonThumbnailAlt: "किताब के पन्ने की झलक",
    lessonConceptProgress: (current, total) => `${current} / ${total}`,
    lessonChooseConceptAria: "सीखने का भाग चुनें",
    lessonConceptTabAria: (index, title) => `भाग ${index}: ${title}`,
    lessonWhatItMeans: "इसका मतलब",
    lessonWatchAndLearn: "देखो और सीखो",
    lessonVideoAria: (title) => `${title} का वीडियो`,
    lessonRealLifeExample: "रोज़मर्रा का उदाहरण",
    lessonGurusStory: "गुरु की कहानी",
    lessonPrevious: "पीछे",
    lessonNext: "आगे",
    lessonAllDone: "शाबाश, हो गया!",
    narrationListenShort: "सुनें",
    narrationListenFull: "पूरा पाठ सुनें",
    narrationLoading: "आवाज़ आ रही है...",
    narrationStop: "रोकें",
    narrationRetry: "फिर से सुनें",
    narrationPlayAria: (section) => {
      switch (section) {
        case "title":
          return "शीर्षक सुनें";
        case "explanation":
          return "इसका मतलब सुनें";
        case "example":
          return "रोज़मर्रा का उदाहरण सुनें";
        case "story":
          return "गुरु की कहानी सुनें";
        case "full":
          return "पूरा पाठ सुनें";
      }
    },
    narrationStopAria: (section) => {
      switch (section) {
        case "title":
          return "शीर्षक पढ़ना रोकें";
        case "explanation":
          return "व्याख्या सुनना रोकें";
        case "example":
          return "उदाहरण सुनना रोकें";
        case "story":
          return "कहानी सुनना रोकें";
        case "full":
          return "पूरा पाठ सुनना रोकें";
      }
    },
    narrationLoadingAria: () => "आवाज़ लोड हो रही है",
    videoGenerating: "गुरु आपका कार्टून बना रहे हैं...",
    videoPlayStory: "चलाएँ",
    videoPauseStory: "रोकें",
    videoResumeStory: "फिर चलाएँ",
    videoReplay: "फिर देखें",
    interactiveTapPrompt: "गिनने और जोड़ने के लिए टैप करें!",
    interactiveAllCounted: "शाबाश! आपने सब गिन लिए!",
    interactiveAddMore: (count) => `+ ${count} जोड़ें`,
    interactiveWatchMp4: "कार्टून वीडियो",
    interactivePlayMode: "खेलकर सीखें",
    interactiveDucksLabel: "बत्तख",
    interactiveBalloonsLabel: "गुब्बारे",
    interactiveDurationBadge: (narSec, maxSec) =>
      `${narSec.toFixed(1)}s / ${maxSec.toFixed(0)}s`,
    videoVoiceOnAria: "वीडियो की आवाज़ बंद करें",
    videoVoiceOffAria: "वीडियो की आवाज़ चालू करें",
    videoRetry: "कार्टून फिर से बनाएँ",
    videoVoiceUnavailable: (languageName) =>
      `इस डिवाइस पर ${languageName} आवाज़ उपलब्ध नहीं है — कार्टून बिना आवाज़ चल रहा है।`,
    savedChaptersHeading: "आपके अध्याय",
    builtinBadge: "शुरुआती",
    addMorePages: "+ पन्ना जोड़ें",
    createChapterLesson: "अध्याय पाठ बनाएँ",
    clearPages: "साफ़ करें",
    pagesQueuedLabel: (count) =>
      `किताब के ${count} ${count === 1 ? "पन्ना" : "पन्ने"} पढ़ने के लिए तैयार`,
    pagesBadge: (count) => `${count} ${count === 1 ? "पन्ना" : "पन्ने"}`,
    chapterReviewTitle: "देखो गुरु ने क्या पढ़ा!",
    chapterReviewSubtitle: "पाठ शुरू करने से पहले निकले गए विषय देखें:",
    chapterReviewStart: "सीखना शुरू करें!",
    chapterReviewConceptsHeading: (count) => `${count} विषय और अभ्यास`,
    practiceQaTitle: "छोटा सवाल!",
    qaCorrectFeedback: "वाह! बिल्कुल सही जवाब!",
    qaTryAgainFeedback: "अच्छी कोशिश! फिर से सोचो!",
    measurementSubSceneLabel: (current, total) => `उदाहरण ${current} / ${total}`,
    measurementConvertBtn: "बदलें!",
    measurementUnitRelationBtn: "10 × 100g = 1 kg!",
    messages: {
      uploadEmpty: "यह फोटो खाली लग रही है! कोई दूसरी फोटो चुनें।",
      uploadTooBig: "यह फोटो बहुत बड़ी है! 15 MB से छोटी फोटो चुनें।",
      uploadInvalidType: "कृपया JPG, JPEG, PNG, या WEBP फोटो चुनें!",
      uploadNetworkError:
        "अरे! गुरु सर्वर से जुड़ नहीं पाए। कृपया फिर से कोशिश करें!",
      uploadFailed: "अरे! यह फोटो भेजी नहीं जा सकी। फिर से कोशिश करें!",
      uploadPreviewFailed:
        "अरे! हम यह फोटो खोल नहीं पाए। कोई दूसरी फोटो चुनें!",
      analyzeTimeout:
        "गुरु को यह पन्ना पढ़ने में थोड़ा ज़्यादा समय लगा। फिर से कोशिश करें!",
      analyzeNetworkError:
        "अरे! किताब पढ़ने के लिए सर्वर से संपर्क नहीं हो पाया। फिर से कोशिश करें!",
      analyzeFailed:
        "अरे! गुरु अभी यह पन्ना पढ़ नहीं पाए। कृपया फिर से कोशिश करें!",
      cameraUnsupported:
        "यहाँ लाइव कैमरा उपलब्ध नहीं है। कृपया फोटो अपलोड करें!",
      cameraPermissionDenied:
        "कैमरा की अनुमति बंद है। बड़े की मदद से अनुमति दें या फोटो अपलोड करें!",
      cameraNotFound:
        "इस डिवाइस पर कैमरा नहीं मिला। आप फोटो अपलोड कर सकते हैं!",
      cameraBusy:
        "कैमरा किसी दूसरे ऐप में चल रहा है। उसे बंद करके फिर कोशिश करें!",
      cameraOverconstrained:
        "कैमरा सेटिंग मेल नहीं खाई। कृपया फिर से कोशिश करें!",
      cameraStartError:
        "अरे! अभी कैमरा खुल नहीं पाया। फिर कोशिश करें या फोटो अपलोड करें!",
      narrationQuotaError:
        "गुरु की आवाज़ अभी थोड़ा आराम कर रही है। थोड़ी देर बाद सुनें!",
      narrationTimeoutError:
        "आवाज़ तैयार करने में थोड़ा ज़्यादा समय लगा। फिर से कोशिश करें!",
      narrationNetworkError:
        "अरे! आवाज़ सर्वर से जुड़ नहीं पाई। कृपया फिर से कोशिश करें!",
      narrationFailedError:
        "अरे! अभी आवाज़ चल नहीं पाई। कृपया फिर से कोशिश करें!",
      videoTimeout:
        "कार्टून बनाने में थोड़ा ज़्यादा समय लगा। कृपया फिर कोशिश करें!",
      videoNetworkError:
        "अरे! वीडियो सर्वर से जुड़ नहीं पाए। कृपया फिर कोशिश करें!",
      videoFailed:
        "अरे! अभी कार्टून बन नहीं पाया। फिर से कोशिश करें!",
      speechUnsupported:
        "इस ब्राउज़र में बोलकर सुनाने की सुविधा उपलब्ध नहीं है।",
    },
  },
  gu: {
    languageSelectorLabel: "ભાષા પસંદ કરો",
    chooseLanguagePrompt: "તમારી ભાષા પસંદ કરો:",
    homeTitle: "નમસ્તે નાનકડા મિત્ર! 🌈",
    homeSubtitle: "આજે આપણે શું શીખીશું?",
    magicalBookAria:
      "અક્ષરો, અંકો, મેઘધનુષ, તારાઓ અને હસતા ગ્રહ સાથેની જાદુઈ ખુલ્લી ચોપડી",
    takePicture: "ફોટો પાડો",
    uploadPicture: "ફોટો અપલોડ કરો",
    uploadPictureAria: "ફોટો અપલોડ કરો",
    sendingPicture: "તમારો ફોટો ગુરુ પાસે જાય છે... ✨",
    sendingAlt: "અપલોડ થતો ફોટો",
    guruReading: "ગુરુ તમારી ચોપડી વાંચે છે...",
    readingAlt: "ચોપડીના પાનાનો ફોટો",
    readyLessonAlt: "તૈયાર પાઠનો ફોટો",
    conceptsReady: (count) => `${count} મજેદાર વાતો તૈયાર છે!`,
    openLesson: "પાઠ ખોલો",
    unreadableAlt: "ઝાંખો ફોટો",
    retakePicture: "ફરી ફોટો પાડો",
    dismiss: "બંધ કરો",
    dismissErrorAria: "સંદેશ બંધ કરો",
    tryAgain: "ફરી પ્રયત્ન કરો",
    tryReadingAgain: "ફરી વાંચો",
    fallbackPageLabel: "તમારી ચોપડીનું પાનું",
    footerMagic: "ચાલો શીખવાનું જાદુઈ બનાવીએ!",
    mascotAria: "તમારા પ્યારા મિત્ર ગુરુને નમસ્તે કહો",
    mascotGreeting: "નમસ્તે, હું ગુરુ છું!",
    mascotGiggle: "વાહ! નમસ્તે મિત્ર!",
    cameraCloseAria: "કેમેરો બંધ કરો",
    cameraCaptureAria: "ફોટો પાડો",
    cameraPreviewTitle: "વાહ, સરસ ફોટો!",
    cameraPreviewSubtitle: "નીચે તમારો ફોટો જુઓ!",
    cameraErrorTitle: "કેમેરા તપાસ",
    cameraErrorSubtitle: "ચાલો આને ઠીક કરીએ",
    cameraDefaultTitle: "જાદુઈ ફોટો પાડો!",
    cameraDefaultSubtitle: "ચોપડીના પાના તરફ કેમેરો રાખો",
    cameraWakingUp: "કેમેરો શરૂ થાય છે...",
    cameraAllowHint: 'જો પૂછે તો "Allow" દબાવો!',
    cameraCancel: "રદ કરો",
    cameraTapToSnap: "ફોટો પાડવા દબાવો!",
    cameraGettingReady: "કેમેરો તૈયાર થાય છે...",
    cameraCapturedAlt: "પાડેલો ફોટો",
    cameraUsePicture: "આ ફોટો વાપરો",
    cameraClose: "બંધ કરો",
    lessonCloseAria: "પાઠ બંધ કરો",
    lessonThumbnailAlt: "ચોપડીના પાનાની ઝલક",
    lessonConceptProgress: (current, total) => `${current} / ${total}`,
    lessonChooseConceptAria: "શીખવાનો ભાગ પસંદ કરો",
    lessonConceptTabAria: (index, title) => `ભાગ ${index}: ${title}`,
    lessonWhatItMeans: "આનો અર્થ",
    lessonWatchAndLearn: "જુઓ અને શીખો",
    lessonVideoAria: (title) => `${title} નો વિડિયો`,
    lessonRealLifeExample: "રોજિંદું ઉદાહરણ",
    lessonGurusStory: "ગુરુની વાર્તા",
    lessonPrevious: "પાછળ",
    lessonNext: "આગળ",
    lessonAllDone: "શાબાશ, પૂરું થયું!",
    narrationListenShort: "સાંભળો",
    narrationListenFull: "આખો પાઠ સાંભળો",
    narrationLoading: "અવાજ આવે છે...",
    narrationStop: "રોકો",
    narrationRetry: "ફરી સાંભળો",
    narrationPlayAria: (section) => {
      switch (section) {
        case "title":
          return "શીર્ષક સાંભળો";
        case "explanation":
          return "આનો અર્થ સાંભળો";
        case "example":
          return "રોજિંદું ઉદાહરણ સાંભળો";
        case "story":
          return "ગુરુની વાર્તા સાંભળો";
        case "full":
          return "આખો પાઠ સાંભળો";
      }
    },
    narrationStopAria: (section) => {
      switch (section) {
        case "title":
          return "શીર્ષક વાંચવાનું રોકો";
        case "explanation":
          return "સમજૂતી સાંભળવાનું રોકો";
        case "example":
          return "ઉદાહરણ સાંભળવાનું રોકો";
        case "story":
          return "વાર્તા સાંભળવાનું રોકો";
        case "full":
          return "આખો પાઠ સાંભળવાનું રોકો";
      }
    },
    narrationLoadingAria: () => "અવાજ લોડ થઈ રહ્યો છે",
    videoGenerating: "ગુરુ તમારું કાર્ટૂન બનાવી રહ્યા છે...",
    videoPlayStory: "ચલાવો",
    videoPauseStory: "રોકો",
    videoResumeStory: "ફરી શરૂ કરો",
    videoReplay: "ફરી જુઓ",
    interactiveTapPrompt: "ગણવા અને ઉમેરવા માટે દબાવો!",
    interactiveAllCounted: "શાબાશ! તમે બધા ગણી લીધા!",
    interactiveAddMore: (count) => `+ ${count} ઉમેરો`,
    interactiveWatchMp4: "કાર્ટૂન વિડિયો",
    interactivePlayMode: "રમીને શીખો",
    interactiveDucksLabel: "બતક",
    interactiveBalloonsLabel: "ફુગ્ગા",
    interactiveDurationBadge: (narSec, maxSec) =>
      `${narSec.toFixed(1)}s / ${maxSec.toFixed(0)}s`,
    videoVoiceOnAria: "વિડિયોનો અવાજ બંધ કરો",
    videoVoiceOffAria: "વિડિયોનો અવાજ ચાલુ કરો",
    videoRetry: "કાર્ટૂન ફરી બનાવો",
    videoVoiceUnavailable: (languageName) =>
      `આ ઉપકરણમાં ${languageName} અવાજ ઉપલબ્ધ નથી — કાર્ટૂન અવાજ વગર ચાલે છે.`,
    savedChaptersHeading: "તમારા પ્રકરણો",
    builtinBadge: "શરૂઆત",
    addMorePages: "+ પાનું ઉમેરો",
    createChapterLesson: "પ્રકરણ પાઠ બનાવો",
    clearPages: "ખાલી કરો",
    pagesQueuedLabel: (count) =>
      `ચોપડીના ${count} ${count === 1 ? "પાનું" : "પાનાં"} વાંચવા માટે તૈયાર`,
    pagesBadge: (count) => `${count} ${count === 1 ? "પાનું" : "પાનાં"}`,
    chapterReviewTitle: "જુઓ ગુરુએ શું વાંચ્યું!",
    chapterReviewSubtitle: "પાઠ શરૂ કરતા પહેલા નીકળેલા મુદ્દા તપાસો:",
    chapterReviewStart: "શીખવાનું શરૂ કરો!",
    chapterReviewConceptsHeading: (count) => `${count} મુદ્દા અને પ્રવૃત્તિ`,
    practiceQaTitle: "નાનો સવાલ!",
    qaCorrectFeedback: "વાહ! બિલકુલ સાચો જવાબ!",
    qaTryAgainFeedback: "સરસ પ્રયાસ! ફરી વિચારો!",
    measurementSubSceneLabel: (current, total) => `ઉદાહરણ ${current} / ${total}`,
    measurementConvertBtn: "ફેરવો!",
    measurementUnitRelationBtn: "10 × 100g = 1 kg!",
    messages: {
      uploadEmpty: "આ ફોટો ખાલી લાગે છે! બીજો ફોટો પસંદ કરો.",
      uploadTooBig: "આ ફોટો બહુ મોટો છે! 15 MB થી નાનો ફોટો પસંદ કરો.",
      uploadInvalidType: "કૃપા કરીને JPG, JPEG, PNG, અથવા WEBP ફોટો પસંદ કરો!",
      uploadNetworkError:
        "અરે! ગુરુ સર્વર સાથે જોડાઈ શક્યા નહીં. કૃપા કરીને ફરી પ્રયત્ન કરો!",
      uploadFailed: "અરે! આ ફોટો મોકલી શકાયો નહીં. ફરી પ્રયત્ન કરો!",
      uploadPreviewFailed:
        "અરે! અમે આ ફોટો ખોલી શક્યા નહીં. બીજો ફોટો પસંદ કરો!",
      analyzeTimeout:
        "ગુરુને આ પાનું વાંચવામાં થોડો વધુ સમય લાગ્યો. ફરી પ્રયત્ન કરો!",
      analyzeNetworkError:
        "અરે! ચોપડી વાંચવા માટે સર્વર સાથે જોડાણ થઈ શક્યું નહીં. ફરી પ્રયત્ન કરો!",
      analyzeFailed:
        "અરે! ગુરુ અત્યારે આ પાનું વાંચી શક્યા નહીં. કૃપા કરીને ફરી પ્રયત્ન કરો!",
      cameraUnsupported:
        "અહીં લાઇવ કેમેરો ઉપલબ્ધ નથી. કૃપા કરીને ફોટો અપલોડ કરો!",
      cameraPermissionDenied:
        "કેમેરાની પરવાનગી બંધ છે. વડીલની મદદથી મંજૂરી આપો અથવા ફોટો અપલોડ કરો!",
      cameraNotFound:
        "આ ઉપકરણમાં કેમેરો મળ્યો નથી. તમે ફોટો અપલોડ કરી શકો છો!",
      cameraBusy:
        "કેમેરો બીજી એપમાં ચાલી રહ્યો છે. તેને બંધ કરીને ફરી પ્રયત્ન કરો!",
      cameraOverconstrained:
        "કેમેરા સેટિંગ મેળ ખાતું નથી. કૃપા કરીને ફરી પ્રયત્ન કરો!",
      cameraStartError:
        "અરે! અત્યારે કેમેરો ખૂલી શક્યો નહીં. ફરી પ્રયત્ન કરો અથવા ફોટો અપલોડ કરો!",
      narrationQuotaError:
        "ગુરુનો અવાજ હમણાં થોડો આરામ કરે છે. થોડી વાર પછી સાંભળો!",
      narrationTimeoutError:
        "અવાજ તૈયાર થવામાં થોડો વધુ સમય લાગ્યો. ફરી પ્રયત્ન કરો!",
      narrationNetworkError:
        "અરે! અવાજ સર્વર સાથે જોડાઈ શક્યું નહીં. કૃપા કરીને ફરી પ્રયત્ન કરો!",
      narrationFailedError:
        "અરે! અત્યારે અવાજ ચાલી શક્યો નહીં. કૃપા કરીને ફરી પ્રયત્ન કરો!",
      videoTimeout:
        "કાર્ટૂન બનાવવામાં થોડો વધુ સમય લાગ્યો. કૃપા કરીને ફરી પ્રયત્ન કરો!",
      videoNetworkError:
        "અરે! વિડિયો સર્વર સાથે જોડાઈ શકાયું નહીં. ફરી પ્રયત્ન કરો!",
      videoFailed:
        "અરે! અત્યારે કાર્ટૂન બની શક્યું નહીં. ફરી પ્રયત્ન કરો!",
      speechUnsupported:
        "આ બ્રાઉઝરમાં બોલીને સંભળાવવાની સુવિધા ઉપલબ્ધ નથી.",
    },
  },
};

export function getUiCopy(language: AppLanguage): UiCopy {
  return UI_COPY[language] ?? UI_COPY[DEFAULT_LANGUAGE];
}

export function getLocalizedLessonFields(
  analysis: ImageAnalysisResult,
  language: AppLanguage,
): LocalizedLessonText {
  const translated = analysis.translations?.[language];
  if (translated) {
    return translated;
  }
  const englishFallback = analysis.translations?.en;
  if (englishFallback) {
    return englishFallback;
  }
  return {
    subject_name: analysis.subject_name,
    chapter_or_topic: analysis.chapter_or_topic,
    chapter_overview: analysis.chapter_overview,
  };
}

export function getLocalizedConceptFields(
  concept: ConceptLesson,
  language: AppLanguage,
): LocalizedConceptText {
  const translated = concept.translations?.[language];
  if (translated) {
    return translated;
  }
  const englishFallback = concept.translations?.en;
  if (englishFallback) {
    return englishFallback;
  }
  return {
    title: concept.title,
    explanation: concept.explanation,
    real_life_example: concept.real_life_example,
    story_narration: concept.story_narration,
  };
}
