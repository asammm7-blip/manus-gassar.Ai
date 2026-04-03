export type Language = 'ar' | 'en';

export const translations = {
  ar: {
    // Home Screen
    welcome: 'مرحباً، المستخدم',
    askGassar: 'كيف يمكنني مساعدتك اليوم؟',
    explainAI: 'اشرح لي مفهوم الذكاء الاصطناعي',
    writePython: 'اكتب كود Python بسيط',
    translateText: 'ترجم هذا النص للإنجليزية',
    writeEmail: 'ساعدني في كتابة رسالة',
    calculateEquation: 'احسب لي هذه المعادلة',
    searchInfo: 'ابحث عن معلومات حول',
    
    // Chat Screen
    askGassarAI: 'اسأل Gassar.AI...',
    newChat: 'محادثة جديدة',
    recentChats: 'المحادثات الأخيرة',
    deleteConversation: 'حذف المحادثة',
    clearHistory: 'مسح السجل',
    areYouSure: 'هل أنت متأكد؟',
    delete: 'حذف',
    cancel: 'إلغاء',
    
    // Settings
    settings: 'الإعدادات',
    appearance: 'المظهر',
    light: 'فاتح',
    dark: 'داكن',
    system: 'النظام',
    language: 'اللغة',
    arabic: 'العربية',
    english: 'الإنجليزية',
    connectionMode: 'وضع الاتصال',
    offline: 'وضع أوفلاين',
    online: 'وضع أونلاين',
    auto: 'تلقائي',
    clearAllData: 'مسح جميع البيانات',
    about: 'حول التطبيق',
    
    // Models
    models: 'النماذج',
    installedModels: 'النماذج المثبتة',
    cloudModels: 'النماذج السحابية',
    availableModels: 'النماذج المتاحة',
    download: 'تحميل',
    downloading: 'جاري التحميل...',
    installed: 'مثبت',
    selectModel: 'اختر نموذج',
    modelSettings: 'إعدادات النموذج',
    
    // Voice
    voiceChat: 'المحادثة الصوتية',
    pressToSpeak: 'اضغط للتحدث',
    listening: 'جاري الاستماع...',
    processing: 'جاري المعالجة...',
    speaking: 'Gassar.AI يتحدث...',
    voiceTips: 'نصائح للمحادثة الصوتية',
    speakClearly: 'تحدث بوضوح وببطء مناسب',
    oneQuestion: 'اطرح سؤالاً واحداً في كل مرة',
    sendToChat: 'يمكنك إرسال المحادثة إلى الدردشة النصية',
    workOfflineOnline: 'يعمل في الوضع الأوفلاين والأونلاين',
    
    // Model Settings
    systemInstructions: 'تعليمات النظام',
    temperature: 'درجة الحرارة',
    topK: 'Top K',
    topP: 'Top P',
    minP: 'Min P',
    xtcThreshold: 'XTC Threshold',
    typicalP: 'Typical P',
    penaltyRepeat: 'Penalty Repeat',
    penaltyLastN: 'Penalty Last N',
    nPredict: 'N Predict',
    save: 'حفظ',
    reset: 'إعادة تعيين',
    resetSettings: 'إعادة تعيين الإعدادات',
    resetConfirm: 'هل تريد إعادة تعيين الإعدادات إلى القيم الافتراضية؟',
    saved: 'تم الحفظ',
    settingsSaved: 'تم حفظ الإعدادات بنجاح!',
    error: 'خطأ',
    failedToSave: 'فشل في حفظ الإعدادات',
    
    // Attachments
    attachments: 'المرفقات',
    camera: 'الكاميرا',
    image: 'صورة',
    file: 'ملف',
    link: 'رابط',
    
    // Messages
    sent: 'تم الإرسال',
    voiceMessageSent: 'تم إرسال الرسالة الصوتية بنجاح',
    warning: 'تنبيه',
    speakFirst: 'يرجى التحدث أولاً',
    typing: 'يكتب...',
    you: 'أنت',
  },
  en: {
    // Home Screen
    welcome: 'Hello, User',
    askGassar: 'How can I help you today?',
    explainAI: 'Explain the concept of artificial intelligence',
    writePython: 'Write a simple Python code',
    translateText: 'Translate this text to English',
    writeEmail: 'Help me write an email',
    calculateEquation: 'Calculate this equation for me',
    searchInfo: 'Search for information about',
    
    // Chat Screen
    askGassarAI: 'Ask Gassar.AI...',
    newChat: 'New Chat',
    recentChats: 'Recent Chats',
    deleteConversation: 'Delete Conversation',
    clearHistory: 'Clear History',
    areYouSure: 'Are you sure?',
    delete: 'Delete',
    cancel: 'Cancel',
    
    // Settings
    settings: 'Settings',
    appearance: 'Appearance',
    light: 'Light',
    dark: 'Dark',
    system: 'System',
    language: 'Language',
    arabic: 'Arabic',
    english: 'English',
    connectionMode: 'Connection Mode',
    offline: 'Offline Mode',
    online: 'Online Mode',
    auto: 'Auto',
    clearAllData: 'Clear All Data',
    about: 'About App',
    
    // Models
    models: 'Models',
    installedModels: 'Installed Models',
    cloudModels: 'Cloud Models',
    availableModels: 'Available Models',
    download: 'Download',
    downloading: 'Downloading...',
    installed: 'Installed',
    selectModel: 'Select Model',
    modelSettings: 'Model Settings',
    
    // Voice
    voiceChat: 'Voice Chat',
    pressToSpeak: 'Press to Speak',
    listening: 'Listening...',
    processing: 'Processing...',
    speaking: 'Gassar.AI is speaking...',
    voiceTips: 'Voice Chat Tips',
    speakClearly: 'Speak clearly and at a suitable pace',
    oneQuestion: 'Ask one question at a time',
    sendToChat: 'You can send the conversation to text chat',
    workOfflineOnline: 'Works in offline and online modes',
    
    // Model Settings
    systemInstructions: 'System Instructions',
    temperature: 'Temperature',
    topK: 'Top K',
    topP: 'Top P',
    minP: 'Min P',
    xtcThreshold: 'XTC Threshold',
    typicalP: 'Typical P',
    penaltyRepeat: 'Penalty Repeat',
    penaltyLastN: 'Penalty Last N',
    nPredict: 'N Predict',
    save: 'Save',
    reset: 'Reset',
    resetSettings: 'Reset Settings',
    resetConfirm: 'Are you sure you want to reset the settings to default values?',
    saved: 'Saved',
    settingsSaved: 'Settings saved successfully!',
    error: 'Error',
    failedToSave: 'Failed to save settings',
    
    // Attachments
    attachments: 'Attachments',
    camera: 'Camera',
    image: 'Image',
    file: 'File',
    link: 'Link',
    
    // Messages
    sent: 'Sent',
    voiceMessageSent: 'Voice message sent successfully',
    warning: 'Warning',
    speakFirst: 'Please speak first',
    typing: 'typing...',
    you: 'You',
  },
};

export function getTranslation(lang: Language, key: keyof typeof translations.ar): string {
  return translations[lang][key] || translations.ar[key];
}
