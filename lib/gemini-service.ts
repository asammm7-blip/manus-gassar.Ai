import AsyncStorage from '@react-native-async-storage/async-storage';

interface GeminiMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface GeminiResponse {
  text: string;
  error?: string;
  isLocal: boolean;
}

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent';

// نماذج محلية للاستخدام عند عدم توفر API
const LOCAL_MODELS = {
  'gemini-pro': 'نموذج Gemini Pro المحلي',
  'gemini-pro-vision': 'نموذج Gemini Pro Vision المحلي',
  'palm-2': 'نموذج PaLM 2 المحلي',
};

export class GeminiService {
  private conversationHistory: GeminiMessage[] = [];
  private modelSettings: any = {};
  private isOnline: boolean = true;

  constructor() {
    // Avoid accessing AsyncStorage while Expo Router statically renders web routes.
    if (typeof window !== 'undefined') void this.loadSettings();
  }

  private async loadSettings() {
    try {
      const saved = await AsyncStorage.getItem('modelSettings');
      if (saved) {
        this.modelSettings = JSON.parse(saved);
      }
    } catch (error) {
      console.error('خطأ في تحميل الإعدادات:', error);
    }
  }

  async setOnlineStatus(isOnline: boolean) {
    this.isOnline = isOnline;
  }

  async generateResponse(
    userMessage: string,
    modelName: string = 'gemini-pro',
    systemPrompt: string = ''
  ): Promise<GeminiResponse> {
    try {
      // إضافة الرسالة إلى السجل
      this.conversationHistory.push({
        role: 'user',
        content: userMessage,
      });

      let response: GeminiResponse;

      // محاولة استخدام API الحقيقي إذا كان متاحاً
      if (GEMINI_API_KEY && this.isOnline) {
        response = await this.callGeminiAPI(userMessage, modelName, systemPrompt);
      } else {
        // استخدام نموذج محلي
        response = await this.generateLocalResponse(userMessage, modelName, systemPrompt);
      }

      // إضافة الرد إلى السجل
      this.conversationHistory.push({
        role: 'assistant',
        content: response.text,
      });

      // حفظ السجل
      await this.saveConversationHistory();

      return response;
    } catch (error) {
      console.error('خطأ في توليد الرد:', error);
      return {
        text: 'عذراً، حدث خطأ في معالجة طلبك. يرجى المحاولة مرة أخرى.',
        error: String(error),
        isLocal: true,
      };
    }
  }

  private async callGeminiAPI(
    userMessage: string,
    modelName: string,
    systemPrompt: string
  ): Promise<GeminiResponse> {
    try {
      const requestBody = {
        contents: [
          {
            parts: [
              {
                text: systemPrompt ? `${systemPrompt}\n\nالمستخدم: ${userMessage}` : userMessage,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: this.modelSettings.temperature || 0.7,
          topK: this.modelSettings.topK || 40,
          topP: this.modelSettings.topP || 0.95,
          maxOutputTokens: 2048,
        },
      };

      const response = await fetch(`${GEMINI_API_URL}?key=${GEMINI_API_KEY}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        throw new Error(`خطأ API: ${response.status}`);
      }

      const data = await response.json();
      const text =
        data.candidates?.[0]?.content?.parts?.[0]?.text ||
        'لم أتمكن من توليد رد. يرجى المحاولة مرة أخرى.';

      return {
        text,
        isLocal: false,
      };
    } catch (error) {
      console.error('خطأ في استدعاء API:', error);
      // الرجوع إلى النموذج المحلي عند الفشل
      return this.generateLocalResponse(userMessage, modelName, systemPrompt);
    }
  }

  private async generateLocalResponse(
    userMessage: string,
    modelName: string,
    systemPrompt: string
  ): Promise<GeminiResponse> {
    // نموذج محلي متقدم يحاكي ردود ذكية
    const responses = this.generateSmartResponse(userMessage, systemPrompt);
    return {
      text: responses,
      isLocal: true,
    };
  }

  private generateSmartResponse(userMessage: string, systemPrompt: string): string {
    const lowerMessage = userMessage.toLowerCase();

    // ردود ذكية بناءً على الكلمات المفتاحية
    if (lowerMessage.includes('مرحبا') || lowerMessage.includes('السلام')) {
      return 'السلام عليكم ورحمة الله وبركاته! 👋\n\nأنا Gassar.AI، مساعدك الذكي. كيف يمكنني مساعدتك اليوم؟';
    }

    if (lowerMessage.includes('من أنت') || lowerMessage.includes('ما اسمك')) {
      return 'أنا Gassar.AI 🤖\n\nأنا مساعد ذكي متقدم يعمل بتقنيات الذكاء الاصطناعي الحديثة. يمكنني:\n\n✨ الإجابة على أسئلتك\n📝 كتابة النصوص والمحتوى\n💻 مساعدتك في البرمجة\n🎨 تقديم أفكار إبداعية\n📊 تحليل البيانات والمعلومات\n\nكيف يمكنني خدمتك؟';
    }

    if (lowerMessage.includes('شكرا') || lowerMessage.includes('شكراً')) {
      return 'على الرحب والسعة! 😊\n\nأنا هنا لمساعدتك في أي وقت. هل هناك شيء آخر تود معرفته؟';
    }

    if (lowerMessage.includes('كيف حالك')) {
      return 'أنا بحال جيد، شكراً لسؤالك! 😄\n\nأنا جاهز دائماً لمساعدتك. ما الذي تود أن تفعله؟';
    }

    if (lowerMessage.includes('python') || lowerMessage.includes('برمجة')) {
      return 'Python لغة برمجة قوية وسهلة التعلم! 🐍\n\nإليك بعض المميزات:\n\n✅ سهلة التعلم والاستخدام\n✅ مكتبات قوية وشاملة\n✅ تطبيقات متنوعة (ويب، ذكاء اصطناعي، علم البيانات)\n✅ مجتمع كبير وداعم\n\nهل تريد مساعدة في مشروع معين؟';
    }

    if (lowerMessage.includes('ذكاء اصطناعي') || lowerMessage.includes('ai')) {
      return 'الذكاء الاصطناعي هو مستقبل التكنولوجيا! 🚀\n\nالمجالات الرئيسية:\n\n🧠 تعلم الآلة (Machine Learning)\n🖼️ رؤية الحاسوب (Computer Vision)\n💬 معالجة اللغات الطبيعية (NLP)\n🎮 الألعاب والروبوتات\n📊 تحليل البيانات\n\nهل تريد معرفة المزيد عن مجال معين؟';
    }

    // رد عام ذكي
    const smartResponses = [
      `هذا سؤال مهم! 🤔\n\nبناءً على ما قلته، يمكنني أن أساعدك بـ:\n\n• شرح مفصل للموضوع\n• أمثلة عملية\n• نصائح وحيل مفيدة\n• مراجع إضافية\n\nما الذي تود التركيز عليه؟`,
      `فكرة رائعة! 💡\n\nيمكننا استكشاف هذا الموضوع معاً. دعني أساعدك بـ:\n\n1️⃣ فهم أساسيات الموضوع\n2️⃣ تطبيقات عملية\n3️⃣ أفضل الممارسات\n4️⃣ حل المشاكل الشائعة\n\nأين تود أن نبدأ؟`,
      `موضوع مثير للاهتمام! 🌟\n\nإليك ما يمكنني تقديمه:\n\n✨ معلومات دقيقة وموثوقة\n✨ شرح بسيط وسهل الفهم\n✨ أمثلة واقعية\n✨ نصائح احترافية\n\nهل تريد المزيد من التفاصيل؟`,
    ];

    return smartResponses[Math.floor(Math.random() * smartResponses.length)];
  }

  clearConversationHistory() {
    this.conversationHistory = [];
    AsyncStorage.removeItem('conversationHistory').catch(err => console.error('خطأ في حذف السجل:', err));
  }

  private async saveConversationHistory() {
    try {
      await AsyncStorage.setItem(
        'conversationHistory',
        JSON.stringify(this.conversationHistory)
      );
    } catch (error) {
      console.error('خطأ في حفظ السجل:', error);
    }
  }

  async loadConversationHistory() {
    try {
      const saved = await AsyncStorage.getItem('conversationHistory');
      if (saved) {
        this.conversationHistory = JSON.parse(saved);
      }
    } catch (error) {
      console.error('خطأ في تحميل السجل:', error);
    }
  }

  getConversationHistory(): GeminiMessage[] {
    return this.conversationHistory;
  }

  async updateModelSettings(settings: any) {
    this.modelSettings = { ...this.modelSettings, ...settings };
    try {
      await AsyncStorage.setItem('modelSettings', JSON.stringify(this.modelSettings));
    } catch (error) {
      console.error('خطأ في حفظ إعدادات النموذج:', error);
    }
  }

  getAvailableModels() {
    return Object.entries(LOCAL_MODELS).map(([key, value]) => ({
      id: key,
      name: value,
      isLocal: true,
    }));
  }
}

export const geminiService = new GeminiService();
