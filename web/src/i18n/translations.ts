export type UiLang = "en-IN" | "hi-IN" | "kn-IN" | "ta-IN" | "te-IN";

export const UI_LANG_ORDER: readonly UiLang[] = [
  "en-IN",
  "hi-IN",
  "kn-IN",
  "ta-IN",
  "te-IN",
];

export const UI_LANG_META: Record<UiLang, { short: string; label: string }> = {
  "en-IN": { short: "EN", label: "English" },
  "hi-IN": { short: "हिं", label: "हिन्दी" },
  "kn-IN": { short: "ಕ", label: "ಕನ್ನಡ" },
  "ta-IN": { short: "த", label: "தமிழ்" },
  "te-IN": { short: "తె", label: "తెలుగు" },
};

export interface Translations {
  nav: {
    howItWorks: string;
    playground: string;
    studio: string;
    extension: string;
    signIn: string;
    signOut: string;
    tryDemo: string;
    starting: string;
    saveAccount: string;
  };
  hero: {
    titleLine1: string;
    titlePrefix2: string;
    titleAccent: string;
    subtitle: string;
    ctaPrimary: string;
    ctaSecondary: string;
    metaNote: string;
    demoCaption: string;
    demoSavedPill: string;
    demoBuyNow: string;
    step1: string;
    step2: string;
    step3: string;
  };
  playground: {
    chip: string;
    titleLine1: string;
    titleLine2: string;
    subtitle: string;
    bullet1: string;
    bullet2: string;
    bullet3: string;
    flow1: string;
    flow2: string;
    flow3: string;
    customItem: string;
    checkout: string;
    reviewSubtitle: string;
    itemTotal: string;
    deliveryFees: string;
    grandTotal: string;
    clonedVoice: string;
    bulbulVoice: string;
    placeOrder: string;
    footnote: string;
  };
  studio: {
    chip: string;
    title: string;
    subtitle: string;
    voiceStudioTitle: string;
    voiceReady: string;
    toneTitle: string;
    startRecording: string;
    previewVoice: string;
    synthesizing: string;
    toneNote: string;
  };
  vault: {
    title: string;
    subtitle: string;
    activeGoalLabel: string;
    noGoal: string;
    speakGoal: string;
    typeInstead: string;
    vaultTitle: string;
    vaultDesc: string;
    recentCalls: string;
    receiptChip: string;
    receiptTitle: string;
    receiptBullet1: string;
    receiptBullet2: string;
    receiptBullet3: string;
    receiptFlow1: string;
    receiptFlow2: string;
    receiptFlow3: string;
    receiptExtracted: string;
    receiptAdded: string;
    dropPrompt: string;
    scanning: string;
    last7Days: string;
  };
  extension: {
    chip: string;
    badge: string;
    title: string;
    subtitle: string;
    replay: string;
    step1: string;
    step2: string;
    step3: string;
    step4: string;
    step5: string;
    downloadBtn: string;
    activeLabel: string;
    footerTagline: string;
  };
}

export const TRANSLATIONS: Record<UiLang, Translations> = {
  "en-IN": {
    nav: {
      howItWorks: "How it works",
      playground: "Playground",
      studio: "Voice Studio",
      extension: "Extension",
      signIn: "Sign In",
      signOut: "Sign Out",
      tryDemo: "Try Live Demo",
      starting: "Starting…",
      saveAccount: "Save Account",
    },
    hero: {
      titleLine1: "Before you click Buy,",
      titlePrefix2: "hear your own",
      titleAccent: "inner voice.",
      subtitle:
        "KhudSe catches impulse checkouts on any shopping or food app and starts a live call in your own cloned voice.",
      ctaPrimary: "Try Live Demo",
      ctaSecondary: "Clone Your Voice · 12s",
      metaNote: "12 Indian languages · Voice cloned in 12s · Free guest demo",
      demoCaption: "Pause for 10 seconds. Do you actually need this today?",
      demoSavedPill: "Order paused · ₹1,499 saved",
      demoBuyNow: "Buy Now · ₹1,499",
      step1: "1. Click Buy Now",
      step2: "2. Inner Voice calls",
      step3: "3. Pause & save ₹1,499",
    },
    playground: {
      chip: "Live Demo",
      titleLine1: "Test it live",
      titleLine2: "with your own mic.",
      subtitle:
        "Pick an item, hit Place Order, and talk it out. Interrupt anytime, it stops and listens instantly.",
      bullet1: "Works right now with zero signup (private 2-hour guest session)",
      bullet2: "Detects your language mid-call across 12 Indian languages",
      bullet3: "Scores your honesty live · unlock guilt-free or vault for 24h",
      flow1: "Pick item",
      flow2: "Click Buy",
      flow3: "Talk live",
      customItem: "Custom Item",
      checkout: "Checkout",
      reviewSubtitle: "Review items & delivery",
      itemTotal: "Item Total",
      deliveryFees: "Delivery & Taxes",
      grandTotal: "Grand Total",
      clonedVoice: "My Cloned Voice",
      bulbulVoice: "Bulbul v4 Flash",
      placeOrder: "Place Order",
      footnote:
        "Your inner voice remembers similar past calls and factors in your last 7 days of scanned receipts.",
    },
    studio: {
      chip: "Voice Clone",
      title: "Sound like yourself. Not a lecture.",
      subtitle:
        "Clone your voice in 12 seconds. Choose how honest your inner voice should be.",
      voiceStudioTitle: "Voice Studio",
      voiceReady: "Voice ready",
      toneTitle: "Inner Voice Tone",
      startRecording: "Start 12s Recording",
      previewVoice: "Preview My Cloned Voice",
      synthesizing: "Synthesizing preview…",
      toneNote: "Tone only. Awareness target stays a fair",
    },
    vault: {
      title: "Watch every pause add up.",
      subtitle: "Speak a goal, cool off for 24 hours, or drop a UPI screenshot.",
      activeGoalLabel: "Active Goal · What your inner voice defends on every call",
      noGoal: "No goal set yet",
      speakGoal: "Speak a New Goal",
      typeInstead: "Type instead",
      vaultTitle: "24h Cool-Off Vault",
      vaultDesc:
        "Skipped orders rest here for 24 hours, and every finished call is saved to semantic memory so your inner voice spots repeat urges next time.",
      recentCalls: "Recent Calls",
      receiptChip: "Receipt Scan",
      receiptTitle: "UPI & Receipt Scanner",
      receiptBullet1: "Drop any UPI screenshot or bill PDF",
      receiptBullet2: "Sarvam Document AI extracts merchant & ₹ total",
      receiptBullet3: "Your inner voice brings up your 7-day spend on calls",
      receiptFlow1: "Drop UPI",
      receiptFlow2: "Scan",
      receiptFlow3: "Remembered",
      receiptExtracted: "Food & Dining · ₹480",
      receiptAdded: "Added to 7-day memory",
      dropPrompt: "Drop UPI screenshot or bill PDF",
      scanning: "Scanning with Document AI…",
      last7Days: "Last 7 days",
    },
    extension: {
      chip: "Extension",
      badge: "Ready · MV3",
      title: "Use KhudSe on any checkout page.",
      subtitle:
        "Download the zip, unzip once, and load it in Chrome in under 30 seconds. Works on Amazon, Flipkart, Meesho, Zomato & more.",
      replay: "Replay install steps",
      step1: "Download & unzip",
      step2: "Extensions",
      step3: "Developer mode",
      step4: "Load unpacked",
      step5: "Pin & ready",
      downloadBtn: "Download Extension (.zip)",
      activeLabel: "Active",
      footerTagline: "Pause before you buy",
    },
  },
  "hi-IN": {
    nav: {
      howItWorks: "कैसे काम करे",
      playground: "डेमो",
      studio: "वॉइस स्टूडियो",
      extension: "एक्सटेंशन",
      signIn: "साइन इन",
      signOut: "साइन आउट",
      tryDemo: "लाइव डेमो",
      starting: "शुरू हो रहा…",
      saveAccount: "अकाउंट सेव करें",
    },
    hero: {
      titleLine1: "Buy दबाने से पहले,",
      titlePrefix2: "सुनें अपनी",
      titleAccent: "अंदर की आवाज़।",
      subtitle:
        "KhudSe किसी भी शॉपिंग या फ़ूड ऐप पर जल्दबाज़ी वाले चेकआउट रोककर आपकी अपनी क्लोन की हुई आवाज़ में लाइव कॉल शुरू करता है।",
      ctaPrimary: "लाइव डेमो आज़माएँ",
      ctaSecondary: "आवाज़ क्लोन करें · 12s",
      metaNote: "12 भारतीय भाषाएँ · 12 सेकंड में वॉइस क्लोन · फ़्री गेस्ट डेमो",
      demoCaption: "बस 10 सेकंड रुको। क्या तुम्हें आज वाकई इसकी ज़रूरत है?",
      demoSavedPill: "ऑर्डर रुका · ₹1,499 बच गए",
      demoBuyNow: "अभी खरीदें · ₹1,499",
      step1: "1. Buy दबाएँ",
      step2: "2. इनर वॉइस कॉल",
      step3: "3. रुकें और ₹1,499 बचाएँ",
    },
    playground: {
      chip: "लाइव डेमो",
      titleLine1: "अपने माइक से",
      titleLine2: "खुद आज़मा कर देखें।",
      subtitle:
        "कोई आइटम चुनें, Place Order दबाएँ और बात करें। बीच में कभी भी बोलें, यह तुरंत रुककर सुनेगा।",
      bullet1: "बिना साइनअप अभी चालू करें (प्राइवेट 2-घंटे का गेस्ट सेशन)",
      bullet2: "कॉल के बीच में 12 भारतीय भाषाओं को खुद पहचानता है",
      bullet3: "ईमानदार सोच का लाइव स्कोर · बेझिझक खरीदें या 24 घंटे रोकें",
      flow1: "आइटम चुनें",
      flow2: "Buy दबाएँ",
      flow3: "लाइव बात करें",
      customItem: "कस्टम आइटम",
      checkout: "चेकआउट",
      reviewSubtitle: "आइटम और डिलीवरी देखें",
      itemTotal: "आइटम टोटल",
      deliveryFees: "डिलीवरी और टैक्स",
      grandTotal: "कुल राशि",
      clonedVoice: "मेरी क्लोन आवाज़",
      bulbulVoice: "Bulbul v4 Flash",
      placeOrder: "ऑर्डर करें",
      footnote:
        "आपकी अंदर की आवाज़ पिछली बातचीत याद रखती है और पिछले 7 दिनों के स्कैन किए गए बिल भी जोड़ती है।",
    },
    studio: {
      chip: "वॉइस क्लोन",
      title: "खुद जैसी आवाज़। कोई लेक्चर नहीं।",
      subtitle:
        "12 सेकंड में अपनी आवाज़ क्लोन करें और तय करें कि आपकी अंदर की आवाज़ कितनी सीधी हो।",
      voiceStudioTitle: "वॉइस स्टूडियो",
      voiceReady: "आवाज़ तैयार",
      toneTitle: "इनर वॉइस टोन",
      startRecording: "12s रिकॉर्डिंग शुरू करें",
      previewVoice: "अपनी क्लोन आवाज़ सुनें",
      synthesizing: "प्रीव्यू बन रहा है…",
      toneNote: "सिर्फ़ टोन बदलता है। लक्ष्य निष्पक्ष रहता है:",
    },
    vault: {
      title: "हर छोटा ठहराव जुड़ता देखें।",
      subtitle: "बोलकर लक्ष्य बनाएँ, 24 घंटे रुकें, या UPI स्क्रीनशॉट डालें।",
      activeGoalLabel: "एक्टिव लक्ष्य · जिसे आपकी अंदर की आवाज़ हर कॉल पर बचाती है",
      noGoal: "अभी कोई लक्ष्य नहीं",
      speakGoal: "बोलकर नया लक्ष्य बताएँ",
      typeInstead: "टाइप करें",
      vaultTitle: "24 घंटे कूल-ऑफ़ वॉल्ट",
      vaultDesc:
        "रोके गए ऑर्डर यहाँ 24 घंटे ठहरते हैं, और हर कॉल सेमांटिक मेमोरी में सेव होती है ताकि अगली बार वही बहाना पकड़ सके।",
      recentCalls: "हाल की कॉल",
      receiptChip: "रसीद स्कैन",
      receiptTitle: "UPI और रसीद स्कैनर",
      receiptBullet1: "कोई भी UPI स्क्रीनशॉट या बिल PDF छोड़ें",
      receiptBullet2: "Sarvam Document AI दुकान और ₹ टोटल निकालता है",
      receiptBullet3: "अगली कॉल पर 7 दिनों का असली खर्च याद दिलाता है",
      receiptFlow1: "UPI डालें",
      receiptFlow2: "स्कैन",
      receiptFlow3: "याद रहा",
      receiptExtracted: "ख़ाना और डाइनिंग · ₹480",
      receiptAdded: "7-दिन मेमोरी में जुड़ा",
      dropPrompt: "UPI स्क्रीनशॉट या बिल PDF छोड़ें",
      scanning: "Document AI से स्कैन हो रहा है…",
      last7Days: "पिछले 7 दिन",
    },
    extension: {
      chip: "एक्सटेंशन",
      badge: "तैयार · MV3",
      title: "किसी भी चेकआउट पेज पर KhudSe चलाएँ।",
      subtitle:
        "ज़िप डाउनलोड करें, एक बार अनज़िप करें और 30 सेकंड में Chrome में लोड करें। Amazon, Flipkart, Meesho, Zomato वग़ैरह पर चलता है।",
      replay: "इंस्टॉल स्टेप्स फिर देखें",
      step1: "डाउनलोड और अनज़िप",
      step2: "Extensions",
      step3: "Developer mode",
      step4: "Load unpacked",
      step5: "पिन और तैयार",
      downloadBtn: "एक्सटेंशन डाउनलोड (.zip)",
      activeLabel: "सक्रिय",
      footerTagline: "खरीदने से पहले रुकें",
    },
  },
  "kn-IN": {
    nav: {
      howItWorks: "ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತೆ",
      playground: "ಡೆಮೊ",
      studio: "ವಾಯ್ಸ್ ಸ್ಟುಡಿಯೋ",
      extension: "ಎಕ್ಸ್‌ಟೆನ್ಶನ್",
      signIn: "ಸೈನ್ ಇನ್",
      signOut: "ಸೈನ್ ಔಟ್",
      tryDemo: "ಲೈವ್ ಡೆಮೊ",
      starting: "ಶುರುವಾಗುತ್ತಿದೆ…",
      saveAccount: "ಖಾತೆ ಉಳಿಸಿ",
    },
    hero: {
      titleLine1: "Buy ಒತ್ತುವ ಮುನ್ನ,",
      titlePrefix2: "ನಿಮ್ಮದೇ",
      titleAccent: "ಒಳಧ್ವನಿ ಕೇಳಿ.",
      subtitle:
        "ಯಾವುದೇ ಶಾಪಿಂಗ್ ಅಥವಾ ಫುಡ್ ಆಪ್‌ನಲ್ಲಿ ಆತುರದ ಚೆಕೌಟ್ ತಡೆದು, ನಿಮ್ಮದೇ ಕ್ಲೋನ್ ಧ್ವನಿಯಲ್ಲಿ ಲೈವ್ ಕರೆ ಶುರು ಮಾಡುತ್ತದೆ.",
      ctaPrimary: "ಲೈವ್ ಡೆಮೊ ನೋಡಿ",
      ctaSecondary: "ಧ್ವನಿ ಕ್ಲೋನ್ ಮಾಡಿ · 12s",
      metaNote: "12 ಭಾರತೀಯ ಭಾಷೆಗಳು · 12 ಸೆಕೆಂಡ್‌ನಲ್ಲಿ ಕ್ಲೋನ್ · ಉಚಿತ ಡೆಮೊ",
      demoCaption: "10 ಸೆಕೆಂಡ್ ನಿಲ್ಸು. ಇವತ್ತು ಇದು ನಿಜವಾಗ್ಲೂ ಬೇಕಾ?",
      demoSavedPill: "ಆರ್ಡರ್ ತಡೆಹಿಡಿಯಲಾಯಿತು · ₹1,499 ಉಳಿತಾಯ",
      demoBuyNow: "ಈಗಲೇ ಖರೀದಿಸಿ · ₹1,499",
      step1: "1. Buy ಒತ್ತಿ",
      step2: "2. ಒಳಧ್ವನಿ ಕರೆ",
      step3: "3. ನಿಲ್ಲಿಸಿ ₹1,499 ಉಳಿಸಿ",
    },
    playground: {
      chip: "ಲೈವ್ ಡೆಮೊ",
      titleLine1: "ನಿಮ್ಮ ಮೈಕ್‌ನಿಂದ",
      titleLine2: "ನೇರವಾಗಿ ಪರೀಕ್ಷಿಸಿ.",
      subtitle:
        "ಒಂದು ವಸ್ತು ಆಯ್ಕೆ ಮಾಡಿ, Place Order ಒತ್ತಿ ಮಾತನಾಡಿ. ಮಧ್ಯೆ ಯಾವಾಗ ಬೇಕಾದರೂ ಮಾತಾಡಿ, ತಕ್ಷಣ ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತದೆ.",
      bullet1: "ಸೈನ್‌ಅಪ್ ಇಲ್ಲದೇ ಈಗಲೇ ಶುರು (2-ಗಂಟೆ ಪ್ರೈವೇಟ್ ಗೆಸ್ಟ್ ಸೆಶನ್)",
      bullet2: "ಮಾತನಾಡುವಾಗಲೇ 12 ಭಾರತೀಯ ಭಾಷೆಗಳನ್ನು ಗುರುತಿಸುತ್ತದೆ",
      bullet3: "ಲೈವ್ ಅರಿವಿನ ಸ್ಕೋರ್ · ನಿಶ್ಚಿಂತೆಯಿಂದ ಖರೀದಿಸಿ ಅಥವಾ 24 ಗಂಟೆ ತಡೆಯಿರಿ",
      flow1: "ವಸ್ತು ಆಯ್ಕೆ",
      flow2: "Buy ಒತ್ತಿ",
      flow3: "ಲೈವ್ ಮಾತು",
      customItem: "ಕಸ್ಟಮ್ ವಸ್ತು",
      checkout: "ಚೆಕೌಟ್",
      reviewSubtitle: "ವಸ್ತುಗಳು ಮತ್ತು ಡೆಲಿವರಿ",
      itemTotal: "ವಸ್ತುವಿನ ಮೊತ್ತ",
      deliveryFees: "ಡೆಲಿವರಿ ಮತ್ತು ತೆರಿಗೆ",
      grandTotal: "ಒಟ್ಟು ಮೊತ್ತ",
      clonedVoice: "ನನ್ನ ಕ್ಲೋನ್ ಧ್ವನಿ",
      bulbulVoice: "Bulbul v4 Flash",
      placeOrder: "ಆರ್ಡರ್ ಮಾಡಿ",
      footnote:
        "ನಿಮ್ಮ ಒಳಧ್ವನಿ ಹಿಂದಿನ ಕರೆಗಳನ್ನು ನೆನಪಿಟ್ಟುಕೊಳ್ಳುತ್ತದೆ ಮತ್ತು ಕಳೆದ 7 ದಿನಗಳ ರಸೀದಿಗಳನ್ನೂ ಗಮನಿಸುತ್ತದೆ.",
    },
    studio: {
      chip: "ವಾಯ್ಸ್ ಕ್ಲೋನ್",
      title: "ನಿಮ್ಮಂತೆಯೇ ಕೇಳಿಸಿ. ಲೆಕ್ಚರ್ ಅಲ್ಲ.",
      subtitle:
        "12 ಸೆಕೆಂಡ್‌ನಲ್ಲಿ ಧ್ವನಿ ಕ್ಲೋನ್ ಮಾಡಿ. ನಿಮ್ಮ ಒಳಧ್ವನಿ ಎಷ್ಟು ನೇರವಾಗಿರಲಿ ಎಂದು ಆಯ್ಕೆ ಮಾಡಿ.",
      voiceStudioTitle: "ವಾಯ್ಸ್ ಸ್ಟುಡಿಯೋ",
      voiceReady: "ಧ್ವನಿ ಸಿದ್ಧ",
      toneTitle: "ಒಳಧ್ವನಿ ಶೈಲಿ",
      startRecording: "12s ರೆಕಾರ್ಡಿಂಗ್ ಶುರು ಮಾಡಿ",
      previewVoice: "ಕ್ಲೋನ್ ಧ್ವನಿ ಕೇಳಿ",
      synthesizing: "ಸಿದ್ಧವಾಗುತ್ತಿದೆ…",
      toneNote: "ಶೈಲಿ ಮಾತ್ರ ಬದಲಾಗುತ್ತದೆ. ಗುರಿ ಸಮಾನವಾಗಿರುತ್ತದೆ:",
    },
    vault: {
      title: "ಪ್ರತಿ ನಿಲ್ಲುವಿಕೆಯೂ ಉಳಿತಾಯವಾಗಲಿ.",
      subtitle: "ಮಾತನಾಡಿ ಗುರಿ ಇಡಿ, 24 ಗಂಟೆ ಕಾಯಿರಿ, ಅಥವಾ UPI ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಹಾಕಿ.",
      activeGoalLabel: "ಸಕ್ರಿಯ ಗುರಿ · ಪ್ರತಿ ಕರೆಯಲ್ಲಿ ರಕ್ಷಿಸುವ ಗುರಿ",
      noGoal: "ಇನ್ನೂ ಗುರಿ ಇಲ್ಲ",
      speakGoal: "ಹೊಸ ಗುರಿ ಹೇಳಿ",
      typeInstead: "ಟೈಪ್ ಮಾಡಿ",
      vaultTitle: "24 ಗಂಟೆ ಕೂಲ್-ಆಫ್ ವಾಲ್ಟ್",
      vaultDesc:
        "ನಿಲ್ಲಿಸಿದ ಆರ್ಡರ್‌ಗಳು 24 ಗಂಟೆ ಇಲ್ಲಿರುತ್ತವೆ. ಹಿಂದಿನ ಕರೆಗಳ ನೆನಪಿನಿಂದ ಮತ್ತೆ ಅದೇ ಕಾರಣ ಹೇಳಿದರೆ ತಕ್ಷಣ ಗೊತ್ತಾಗುತ್ತದೆ.",
      recentCalls: "ಇತ್ತೀಚಿನ ಕರೆಗಳು",
      receiptChip: "ರಸೀದಿ ಸ್ಕ್ಯಾನ್",
      receiptTitle: "UPI ಮತ್ತು ರಸೀದಿ ಸ್ಕ್ಯಾನರ್",
      receiptBullet1: "ಯಾವುದೇ UPI ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಅಥವಾ ಬಿಲ್ PDF ಹಾಕಿ",
      receiptBullet2: "Sarvam Document AI ಅಂಗಡಿ ಮತ್ತು ₹ ಮೊತ್ತ ತೆಗೆಯುತ್ತದೆ",
      receiptBullet3: "ಮುಂದಿನ ಕರೆಯಲ್ಲಿ 7 ದಿನಗಳ ಖರ್ಚನ್ನು ನೆನಪಿಸುತ್ತದೆ",
      receiptFlow1: "UPI ಹಾಕಿ",
      receiptFlow2: "ಸ್ಕ್ಯಾನ್",
      receiptFlow3: "ನೆನಪಿನಲ್ಲಿ",
      receiptExtracted: "ಆಹಾರ ಮತ್ತು ಡೈನಿಂಗ್ · ₹480",
      receiptAdded: "7-ದಿನ ಮೆಮೊರಿಗೆ ಸೇರಿತು",
      dropPrompt: "UPI ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಅಥವಾ ಬಿಲ್ PDF ಹಾಕಿ",
      scanning: "Document AI ಸ್ಕ್ಯಾನ್ ಆಗುತ್ತಿದೆ…",
      last7Days: "ಕಳೆದ 7 ದಿನಗಳು",
    },
    extension: {
      chip: "ಎಕ್ಸ್‌ಟೆನ್ಶನ್",
      badge: "ಸಿದ್ಧ · MV3",
      title: "ಯಾವುದೇ ಚೆಕೌಟ್ ಪೇಜ್‌ನಲ್ಲಿ KhudSe ಬಳಸಿ.",
      subtitle:
        "zip ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ, ಒಮ್ಮೆ unzip ಮಾಡಿ, 30 ಸೆಕೆಂಡ್‌ನಲ್ಲಿ Chrome ಗೆ ಲೋಡ್ ಮಾಡಿ. Amazon, Flipkart, Meesho, Zomato ಮತ್ತು ಇನ್ನಷ್ಟು ಸೈಟ್‌ಗಳಲ್ಲಿ ಕೆಲಸ ಮಾಡುತ್ತದೆ.",
      replay: "ಸ್ಟೆಪ್ಸ್ ಮತ್ತೆ ನೋಡಿ",
      step1: "ಡೌನ್‌ಲೋಡ್ & unzip",
      step2: "Extensions",
      step3: "Developer mode",
      step4: "Load unpacked",
      step5: "ಪಿನ್ & ಸಿದ್ಧ",
      downloadBtn: "ಎಕ್ಸ್‌ಟೆನ್ಶನ್ ಡೌನ್‌ಲೋಡ್ (.zip)",
      activeLabel: "ಸಕ್ರಿಯ",
      footerTagline: "ಖರೀದಿಸುವ ಮುನ್ನ ಕ್ಷಣ ನಿಲ್ಲಿ",
    },
  },
  "ta-IN": {
    nav: {
      howItWorks: "எப்படி வேலை செய்கிறது",
      playground: "டெமோ",
      studio: "வாய்ஸ் ஸ்டுடியோ",
      extension: "எக்ஸ்டென்ஷன்",
      signIn: "உள்நுழைக",
      signOut: "வெளியேறுக",
      tryDemo: "லைவ் டெமோ",
      starting: "தொடங்குகிறது…",
      saveAccount: "கணக்கைச் சேமி",
    },
    hero: {
      titleLine1: "Buy அழுத்தும் முன்,",
      titlePrefix2: "உங்கள்",
      titleAccent: "உள்ளக்குரலைக் கேளுங்கள்.",
      subtitle:
        "எந்த ஷாப்பிங் அல்லது உணவு ஆப்பிலும் அவசரச் செக்கவுட்டை நிறுத்தி, உங்கள் குளோன் குரலிலேயே லைவ் கால் தொடங்கும்.",
      ctaPrimary: "லைவ் டெமோ முயற்சிக்க",
      ctaSecondary: "குரலைக் குளோன் செய்க · 12s",
      metaNote: "12 இந்திய மொழிகள் · 12 வினாடிகளில் குரல் குளோன் · இலவச டெமோ",
      demoCaption: "10 வினாடி நிறுத்து. இது இன்று உண்மையில் தேவையா?",
      demoSavedPill: "ஆர்டர் நிறுத்தப்பட்டது · ₹1,499 சேமிப்பு",
      demoBuyNow: "இப்போது வாங்கு · ₹1,499",
      step1: "1. Buy அழுத்தவும்",
      step2: "2. உள்ளக்குரல் அழைப்பு",
      step3: "3. நிறுத்தி ₹1,499 சேமிக்கவும்",
    },
    playground: {
      chip: "லைவ் டெமோ",
      titleLine1: "உங்கள் மைக்கிலேயே",
      titleLine2: "நேரடியாகச் சோதியுங்கள்.",
      subtitle:
        "ஒரு பொருளைத் தேர்ந்து, Place Order அழுத்திப் பேசுங்கள். எப்போது வேண்டுமானாலும் குறுக்கிடலாம், உடனே கேட்கும்.",
      bullet1: "பதிவு இல்லாமலேயே தொடங்குங்கள் (2-மணிநேர கெஸ்ட் அமர்வு)",
      bullet2: "பேசும்போதே 12 இந்திய மொழிகளைத் தானாகக் கண்டறியும்",
      bullet3: "நேர்மை மதிப்பெண் நேரலையில் · நிம்மதியாக வாங்கு அல்லது 24 மணி நேரம் நிறுத்து",
      flow1: "தேர்வு",
      flow2: "Buy அழுத்து",
      flow3: "நேரடி உரையாடல்",
      customItem: "தனிப் பொருள்",
      checkout: "செக்கவுட்",
      reviewSubtitle: "பொருள் மற்றும் டெலிவரி",
      itemTotal: "பொருள் தொகை",
      deliveryFees: "டெலிவரி மற்றும் வரி",
      grandTotal: "மொத்தத் தொகை",
      clonedVoice: "என் குளோன் குரல்",
      bulbulVoice: "Bulbul v4 Flash",
      placeOrder: "ஆர்டர் செய்க",
      footnote:
        "முந்தைய அழைப்புகளையும் கடந்த 7 நாட்களில் ஸ்கேன் செய்த பில்களையும் உள்ளக்குரல் நினைவில் கொள்ளும்.",
    },
    studio: {
      chip: "வாய்ஸ் குளோன்",
      title: "உங்களைப் போலவே ஒலிக்கட்டும். அறிவுரை அல்ல.",
      subtitle:
        "12 வினாடிகளில் குரலைக் குளோன் செய்யுங்கள். உள்ளக்குரல் எவ்வளவு நேரடியாக இருக்க வேண்டும் எனத் தேர்வு செய்யுங்கள்.",
      voiceStudioTitle: "வாய்ஸ் ஸ்டுடியோ",
      voiceReady: "குரல் தயார்",
      toneTitle: "உள்ளக்குரல் தொனி",
      startRecording: "12s பதிவு தொடங்கு",
      previewVoice: "குளோன் குரலைக் கேளுங்கள்",
      synthesizing: "தயாராகிறது…",
      toneNote: "தொனி மட்டுமே மாறும். இலக்கு நியாயமாக இருக்கும்:",
    },
    vault: {
      title: "ஒவ்வொரு நிறுத்தமும் சேமிப்பாகட்டும்.",
      subtitle: "பேசி இலக்கு வையுங்கள், 24 மணி நேரம் காத்திருங்கள், அல்லது UPI ஸ்கிரீன்ஷாட் போடுங்கள்.",
      activeGoalLabel: "செயல்பாட்டு இலக்கு · ஒவ்வொரு அழைப்பிலும் பாதுகாப்பது",
      noGoal: "இன்னும் இலக்கு இல்லை",
      speakGoal: "புதிய இலக்கு சொல்லுங்கள்",
      typeInstead: "டைப் செய்க",
      vaultTitle: "24h கூல்-ஆஃப் வால்ட்",
      vaultDesc:
        "நிறுத்தப்பட்ட ஆர்டர்கள் 24 மணி நேரம் இங்கே இருக்கும். முந்தைய காரணங்களை நினைவில் கொண்டு மீண்டும் சுட்டிக்காட்டும்.",
      recentCalls: "சமீபத்திய அழைப்புகள்",
      receiptChip: "ரசீது ஸ்கேன்",
      receiptTitle: "UPI & ரசீது ஸ்கேனர்",
      receiptBullet1: "எந்த UPI ஸ்கிரீன்ஷாட் அல்லது பில் PDF-ஐயும் போடுங்கள்",
      receiptBullet2: "Sarvam Document AI கடை மற்றும் ₹ தொகையை எடுக்கும்",
      receiptBullet3: "அடுத்த அழைப்பில் 7-நாள் செலவை நினைவூட்டும்",
      receiptFlow1: "UPI போடு",
      receiptFlow2: "ஸ்கேன்",
      receiptFlow3: "நினைவில்",
      receiptExtracted: "உணவு & டைனிங் · ₹480",
      receiptAdded: "7-நாள் நினைவில் சேர்க்கப்பட்டது",
      dropPrompt: "UPI ஸ்கிரீன்ஷாட் அல்லது பில் PDF போடுங்கள்",
      scanning: "Document AI ஸ்கேன் செய்கிறது…",
      last7Days: "கடந்த 7 நாட்கள்",
    },
    extension: {
      chip: "எக்ஸ்டென்ஷன்",
      badge: "தயார் · MV3",
      title: "எந்த செக்கவுட் பக்கத்திலும் KhudSe பயன்படுத்துங்கள்.",
      subtitle:
        "zip பதிவிறக்கி, ஒருமுறை unzip செய்து, 30 வினாடிகளில் Chrome-இல் ஏற்றவும். Amazon, Flipkart, Meesho, Zomato மற்றும் பலவற்றில் வேலை செய்யும்.",
      replay: "வழியை மீண்டும் பார்க்க",
      step1: "பதிவிறக்கி unzip",
      step2: "Extensions",
      step3: "Developer mode",
      step4: "Load unpacked",
      step5: "பின் & தயார்",
      downloadBtn: "எக்ஸ்டென்ஷன் பதிவிறக்கம் (.zip)",
      activeLabel: "செயல்பாட்டில்",
      footerTagline: "வாங்கும் முன் ஒரு கணம் நிறுத்துங்கள்",
    },
  },
  "te-IN": {
    nav: {
      howItWorks: "ఎలా పనిచేస్తుంది",
      playground: "డెమో",
      studio: "వాయిస్ స్టూడియో",
      extension: "ఎక్స్‌టెన్షన్",
      signIn: "సైన్ ఇన్",
      signOut: "సైన్ అవుట్",
      tryDemo: "లైవ్ డెమో",
      starting: "మొదలవుతోంది…",
      saveAccount: "ఖాతా సేవ్",
    },
    hero: {
      titleLine1: "Buy నొక్కే ముందు,",
      titlePrefix2: "మీ",
      titleAccent: "అంతరాత్మ గొంతు వినండి.",
      subtitle:
        "ఏ షాపింగ్ లేదా ఫుడ్ యాప్‌లోనైనా తొందరపాటు చెకౌట్‌ను ఆపి, మీ సొంత క్లోన్ గొంతులో లైవ్ కాల్ మొదలుపెడుతుంది.",
      ctaPrimary: "లైవ్ డెమో చూడండి",
      ctaSecondary: "గొంతు క్లోన్ చేయండి · 12s",
      metaNote: "12 భారతీయ భాషలు · 12 సెకన్లలో క్లోన్ · ఉచిత డెమో",
      demoCaption: "10 సెకన్లు ఆగు. ఇది ఈరోజు నిజంగా అవసరమా?",
      demoSavedPill: "ఆర్డర్ ఆగింది · ₹1,499 ఆదా",
      demoBuyNow: "ఇప్పుడే కొనండి · ₹1,499",
      step1: "1. Buy నొక్కండి",
      step2: "2. అంతరాత్మ కాల్",
      step3: "3. ఆపి ₹1,499 ఆదా చేయండి",
    },
    playground: {
      chip: "లైవ్ డెమో",
      titleLine1: "మీ మైక్‌తోనే",
      titleLine2: "నేరుగా పరీక్షించండి.",
      subtitle:
        "ఒక ఐటెమ్ ఎంచుకుని Place Order నొక్కి మాట్లాడండి. మధ్యలో ఎప్పుడైనా ఆపి మాట్లాడవచ్చు.",
      bullet1: "సైన్-అప్ లేకుండానే వెంటనే వాడండి (2-గంటల గెస్ట్ సెషన్)",
      bullet2: "మాట్లాడేటప్పుడే 12 భారతీయ భాషలను గుర్తిస్తుంది",
      bullet3: "నిజాయితీ స్కోర్ లైవ్‌లో · నిశ్చింతగా కొనండి లేదా 24 గంటలు ఆపండి",
      flow1: "ఐటెమ్",
      flow2: "Buy నొక్కు",
      flow3: "లైవ్ మాట",
      customItem: "కస్టమ్ ఐటెమ్",
      checkout: "చెకౌట్",
      reviewSubtitle: "ఐటెమ్స్ & డెలివరీ",
      itemTotal: "ఐటెమ్ మొత్తం",
      deliveryFees: "డెలివరీ & పన్నులు",
      grandTotal: "మొత్తం",
      clonedVoice: "నా క్లోన్ గొంతు",
      bulbulVoice: "Bulbul v4 Flash",
      placeOrder: "ఆర్డర్ చేయండి",
      footnote:
        "పాత కాల్స్ మరియు గత 7 రోజుల స్కాన్ చేసిన రసీదులను మీ అంతరాత్మ గొంతు గుర్తుంచుకుంటుంది.",
    },
    studio: {
      chip: "వాయిస్ క్లోన్",
      title: "మీలాగే వినిపించాలి. లెక్చర్ కాదు.",
      subtitle:
        "12 సెకన్లలో గొంతు క్లోన్ చేయండి. ఎంత నిక్కచ్చిగా మాట్లాడాలో ఎంచుకోండి.",
      voiceStudioTitle: "వాయిస్ స్టూడియో",
      voiceReady: "గొంతు సిద్ధం",
      toneTitle: "అంతరాత్మ శైలి",
      startRecording: "12s రికార్డింగ్ మొదలుపెట్టండి",
      previewVoice: "నా క్లోన్ గొంతు వినండి",
      synthesizing: "ప్రివ్యూ తయారవుతోంది…",
      toneNote: "శైలి మాత్రమే మారుతుంది. లక్ష్యం సమానంగా ఉంటుంది:",
    },
    vault: {
      title: "ప్రతి విరామం ఆదాగా మారనివ్వండి.",
      subtitle: "మాట్లాడి లక్ష్యం పెట్టండి, 24 గంటలు ఆగండి, లేదా UPI స్క్రీన్‌షాట్ వేయండి.",
      activeGoalLabel: "యాక్టివ్ లక్ష్యం · ప్రతి కాల్‌లో కాపాడే లక్ష్యం",
      noGoal: "ఇంకా లక్ష్యం లేదు",
      speakGoal: "కొత్త లక్ష్యం చెప్పండి",
      typeInstead: "టైప్ చేయండి",
      vaultTitle: "24h కూల్-ఆఫ్ వాల్ట్",
      vaultDesc:
        "ఆపిన ఆర్డర్లు 24 గంటలు ఇక్కడ ఉంటాయి. మళ్లీ అదే కారణం చెబితే పాత కాల్స్ గుర్తుచేస్తుంది.",
      recentCalls: "ఇటీవలి కాల్స్",
      receiptChip: "రసీదు స్కాన్",
      receiptTitle: "UPI & రసీదు స్కానర్",
      receiptBullet1: "ఏదైనా UPI స్క్రీన్‌షాట్ లేదా బిల్ PDF వేయండి",
      receiptBullet2: "Sarvam Document AI స్టోర్ & ₹ మొత్తం తీస్తుంది",
      receiptBullet3: "తర్వాత కాల్‌లో 7-రోజుల ఖర్చును గుర్తుచేస్తుంది",
      receiptFlow1: "UPI వేయి",
      receiptFlow2: "స్కాన్",
      receiptFlow3: "గుర్తులో",
      receiptExtracted: "ఫుడ్ & డైనింగ్ · ₹480",
      receiptAdded: "7-రోజుల మెమొరీలో చేరింది",
      dropPrompt: "UPI స్క్రీన్‌షాట్ లేదా బిల్ PDF వేయండి",
      scanning: "Document AI స్కాన్ చేస్తోంది…",
      last7Days: "గత 7 రోజులు",
    },
    extension: {
      chip: "ఎక్స్‌టెన్షన్",
      badge: "సిద్ధం · MV3",
      title: "ఏ చెకౌట్ పేజీలోనైనా KhudSe వాడండి.",
      subtitle:
        "zip డౌన్‌లోడ్ చేసి, ఒకసారి unzip చేసి, 30 సెకన్లలో Chrome లో లోడ్ చేయండి. Amazon, Flipkart, Meesho, Zomato మరియు మరిన్నింటిలో పనిచేస్తుంది.",
      replay: "స్టెప్స్ మళ్లీ చూడండి",
      step1: "డౌన్‌లోడ్ & unzip",
      step2: "Extensions",
      step3: "Developer mode",
      step4: "Load unpacked",
      step5: "పిన్ & సిద్ధం",
      downloadBtn: "ఎక్స్‌టెన్షన్ డౌన్‌లోడ్ (.zip)",
      activeLabel: "యాక్టివ్",
      footerTagline: "కొనే ముందు ఒక్క క్షణం ఆగండి",
    },
  },
};

