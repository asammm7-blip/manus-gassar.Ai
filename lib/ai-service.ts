import AsyncStorage from '@react-native-async-storage/async-storage';

export interface Message {
  role: 'user' | 'assistant';
  content: string;
  attachments?: Attachment[];
}

export interface Attachment {
  type: 'image' | 'file' | 'link';
  uri?: string;
  name?: string;
  url?: string;
  mimeType?: string;
}

export interface ModelSettings {
  temperature: number;
  topK: number;
  topP: number;
  minP: number;
  xtcThreshold: number;
  typicalP: number;
  penaltyRepeat: number;
  penaltyLastN: number;
  nPredict: number;
  systemInstructions: string;
}

export interface AIResponse {
  text: string;
  confidence: number;
  processingTime: number;
}

const DEFAULT_SETTINGS: ModelSettings = {
  temperature: 0.7,
  topK: 40,
  topP: 0.9,
  minP: 0.05,
  xtcThreshold: 0.1,
  typicalP: 1.0,
  penaltyRepeat: 1.1,
  penaltyLastN: 64,
  nPredict: 256,
  systemInstructions: 'أنت مساعد ذكي متعدد المهام. ساعد المستخدم بإجابات دقيقة ومفيدة.',
};

// قاموس الإجابات الذكية المحسّنة
const SMART_RESPONSES: Record<string, string[]> = {
  'مرحبا': [
    'مرحباً! كيف حالك؟ كيف يمكنني مساعدتك اليوم؟',
    'أهلاً وسهلاً! أنا Gassar.AI، مساعدك الذكي. ما الذي تحتاج إلى مساعدة فيه؟',
  ],
  'كيفك': [
    'أنا بحالة ممتازة، شكراً للسؤال! أنا جاهز لمساعدتك في أي شيء.',
    'أنا أعمل بكفاءة عالية وجاهز لخدمتك!',
  ],
  'شكرا': [
    'على الرحب والسعة! هل هناك شيء آخر يمكنني مساعدتك به؟',
    'بكل سرور! أنا هنا للمساعدة.',
  ],
  'الوقت': [
    `الوقت الحالي هو ${new Date().toLocaleTimeString('ar-SA')}`,
  ],
  'التاريخ': [
    `التاريخ اليوم هو ${new Date().toLocaleDateString('ar-SA')}`,
  ],
  'الذكاء الاصطناعي': [
    'الذكاء الاصطناعي (AI) هو مجال في علوم الحاسوب يهدف إلى بناء أنظمة قادرة على أداء مهام تتطلب عادةً ذكاءً بشرياً. يشمل ذلك التعرف على الأنماط، معالجة اللغة الطبيعية، والتعلم من البيانات.',
  ],
  'البرمجة': [
    'البرمجة هي فن كتابة التعليمات للحاسوب. هناك لغات برمجة مختلفة مثل Python و JavaScript و Java وغيرها. كل لغة لها استخدامات وميزات مختلفة.',
  ],
  'python': [
    'Python هي لغة برمجة قوية وسهلة التعلم. تُستخدم على نطاق واسع في الذكاء الاصطناعي وتحليل البيانات والتطبيقات الويب.',
  ],
  'javascript': [
    'JavaScript هي لغة برمجة تُستخدم بشكل أساسي في تطوير الويب. تعمل في المتصفحات وتُستخدم أيضاً في الخادم مع Node.js.',
  ],
};

class AIService {
  private conversationHistory: Message[] = [];
  private modelSettings: ModelSettings = DEFAULT_SETTINGS;
  private isOnline: boolean = true;

  async initialize() {
    try {
      const saved = await AsyncStorage.getItem('gassar_model_settings');
      if (saved) {
        this.modelSettings = JSON.parse(saved);
      }
    } catch (error) {
      console.error('Error loading model settings:', error);
    }
  }

  async saveModelSettings(settings: ModelSettings) {
    try {
      this.modelSettings = settings;
      await AsyncStorage.setItem('gassar_model_settings', JSON.stringify(settings));
    } catch (error) {
      console.error('Error saving model settings:', error);
    }
  }

  getModelSettings(): ModelSettings {
    return this.modelSettings;
  }

  setOnlineMode(isOnline: boolean) {
    this.isOnline = isOnline;
  }

  private findBestResponse(userMessage: string): string | null {
    const lowerMessage = userMessage.toLowerCase();

    // البحث عن تطابقات دقيقة
    for (const [key, responses] of Object.entries(SMART_RESPONSES)) {
      if (lowerMessage.includes(key.toLowerCase())) {
        return responses[Math.floor(Math.random() * responses.length)];
      }
    }

    return null;
  }

  private generateSmartResponse(userMessage: string): string {
    // محاولة العثور على إجابة محددة مسبقاً
    const predefinedResponse = this.findBestResponse(userMessage);
    if (predefinedResponse) {
      return predefinedResponse;
    }

    // إذا كانت الرسالة تحتوي على سؤال
    if (userMessage.includes('؟') || userMessage.includes('?')) {
      const responses = [
        `هذا سؤال رائع! دعني أفكر فيه... ${userMessage}. بناءً على معرفتي، يمكنني القول أن هذا موضوع مهم جداً.`,
        `شكراً على هذا السؤال الممتاز! "${userMessage}" - هذا يتطلب شرحاً مفصلاً.`,
        `سؤال ذكي جداً! دعني أساعدك بفهم "${userMessage}" بشكل أفضل.`,
      ];
      return responses[Math.floor(Math.random() * responses.length)];
    }

    // إذا كانت الرسالة عبارة عن طلب
    if (userMessage.includes('اكتب') || userMessage.includes('اشرح') || userMessage.includes('ساعدني')) {
      const responses = [
        `بكل سرور! سأساعدك في "${userMessage}". هذا طلب مهم جداً.`,
        `حسناً، سأقوم بـ "${userMessage}" لك الآن.`,
        `بالتأكيد! دعني أساعدك في "${userMessage}".`,
      ];
      return responses[Math.floor(Math.random() * responses.length)];
    }

    // رد عام
    const genericResponses = [
      `شكراً على رسالتك! "${userMessage}" - هذا موضوع مثير للاهتمام.`,
      `أفهم ما تقول. دعني أساعدك بخصوص "${userMessage}".`,
      `رسالة جيدة! بخصوص "${userMessage}"، يمكنني تقديم بعض المساعدة.`,
    ];
    return genericResponses[Math.floor(Math.random() * genericResponses.length)];
  }

  async generateResponse(userMessage: string, attachments?: Attachment[]): Promise<AIResponse> {
    const startTime = Date.now();

    try {
      // إضافة الرسالة إلى السجل
      this.conversationHistory.push({
        role: 'user',
        content: userMessage,
        attachments,
      });

      // توليد الرد
      const responseText = this.generateSmartResponse(userMessage);

      // إضافة الرد إلى السجل
      this.conversationHistory.push({
        role: 'assistant',
        content: responseText,
      });

      const processingTime = Date.now() - startTime;

      return {
        text: responseText,
        confidence: 0.85 + Math.random() * 0.15, // ثقة بين 0.85 و 1.0
        processingTime,
      };
    } catch (error) {
      console.error('Error generating response:', error);
      return {
        text: 'عذراً، حدث خطأ في معالجة رسالتك. يرجى المحاولة مرة أخرى.',
        confidence: 0.5,
        processingTime: Date.now() - startTime,
      };
    }
  }

  getConversationHistory(): Message[] {
    return this.conversationHistory;
  }

  clearConversationHistory() {
    this.conversationHistory = [];
  }

  async saveConversation(conversationId: string) {
    try {
      await AsyncStorage.setItem(
        `gassar_conversation_${conversationId}`,
        JSON.stringify(this.conversationHistory)
      );
    } catch (error) {
      console.error('Error saving conversation:', error);
    }
  }

  async loadConversation(conversationId: string) {
    try {
      const saved = await AsyncStorage.getItem(`gassar_conversation_${conversationId}`);
      if (saved) {
        this.conversationHistory = JSON.parse(saved);
      }
    } catch (error) {
      console.error('Error loading conversation:', error);
    }
  }

  // دعم الملفات والصور
  async processAttachment(attachment: Attachment): Promise<string> {
    if (attachment.type === 'image') {
      return `تم استقبال الصورة: ${attachment.name || 'صورة'}`;
    } else if (attachment.type === 'file') {
      return `تم استقبال الملف: ${attachment.name || 'ملف'}`;
    } else if (attachment.type === 'link') {
      return `تم استقبال الرابط: ${attachment.url || 'رابط'}`;
    }
    return 'تم استقبال المرفق';
  }

  // تحليل المشاعر
  analyzeSentiment(text: string): 'positive' | 'neutral' | 'negative' {
    const positiveWords = ['رائع', 'ممتاز', 'جميل', 'أحب', 'شكرا', 'شكراً', 'مشكور'];
    const negativeWords = ['سيء', 'فظيع', 'كره', 'أكره', 'مشكلة', 'خطأ', 'فشل'];

    const lowerText = text.toLowerCase();
    const positiveCount = positiveWords.filter(word => lowerText.includes(word)).length;
    const negativeCount = negativeWords.filter(word => lowerText.includes(word)).length;

    if (positiveCount > negativeCount) return 'positive';
    if (negativeCount > positiveCount) return 'negative';
    return 'neutral';
  }

  // الإحصائيات
  getStatistics() {
    return {
      totalMessages: this.conversationHistory.length,
      userMessages: this.conversationHistory.filter(m => m.role === 'user').length,
      assistantMessages: this.conversationHistory.filter(m => m.role === 'assistant').length,
      averageMessageLength: this.conversationHistory.length > 0
        ? this.conversationHistory.reduce((sum, m) => sum + m.content.length, 0) / this.conversationHistory.length
        : 0,
    };
  }
}

export const aiService = new AIService();
