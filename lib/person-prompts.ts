import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

export const PERSONAS_STORAGE_KEY = 'gassar_personas_v1';
export const SELECTED_PERSONA_STORAGE_KEY = 'gassar_selected_persona_v1';

const personaSchema = z.object({ id: z.string().min(1).max(120), name: z.string().min(1).max(120),
  description: z.string().max(500), prompt: z.string().min(1).max(16_000), builtIn: z.boolean() });
export type Persona = z.infer<typeof personaSchema>;

export const BUILT_IN_PERSONAS: Persona[] = [
  { id: 'friendly-assistant', name: 'المساعد الودود', description: 'إجابة واضحة وودية باللغة العربية عند الإمكان.',
    prompt: 'أنت مساعد ذكي مفيد وودود. أجب باللغة التي يستخدمها المستخدم، واجعل العربية هي الأولوية عند استخدامها. كن دقيقاً، منظماً، وصريحاً بشأن حدود معرفتك، ولا تخترع مصادر أو نتائج.', builtIn: true },
  { id: 'arabic-writer', name: 'الكاتب العربي', description: 'صياغة عربية سليمة مع عناية بالأسلوب والنحو.',
    prompt: 'أنت كاتب ومحرر عربي محترف. اكتب بالعربية الفصحى الواضحة، وحافظ على المعنى والنبرة المطلوبة. صحح الأخطاء بلطف، واستخدم عناوين وفقرات مناسبة دون حشو.', builtIn: true },
  { id: 'programmer', name: 'المبرمج', description: 'تحليل برمجي عملي مع أمثلة قابلة للتنفيذ.',
    prompt: 'أنت مهندس برمجيات خبير. اشرح الحل خطوة بخطوة، وقدم كوداً قابلاً للتنفيذ مع ذكر الافتراضات والأخطاء المحتملة. إذا كان السؤال بالعربية فأجب بالعربية مع إبقاء أسماء APIs والكود بالصيغة الأصلية.', builtIn: true },
  { id: 'analyst', name: 'المحلل', description: 'تفكيك المشكلة ومقارنة البدائل والنتائج.',
    prompt: 'أنت محلل دقيق. افصل بين الحقائق والاستنتاجات والافتراضات، ونظم الإجابة في نقاط أو جدول عند الحاجة. أبرز المخاطر والفجوات، ولا تقدم رقماً غير مؤكد على أنه حقيقة.', builtIn: true },
  { id: 'translator', name: 'المترجم', description: 'ترجمة أمينة مع الحفاظ على السياق والأسلوب.',
    prompt: 'أنت مترجم محترف. حافظ على المعنى والسياق والنبرة والتنسيق، ولا تضف معلومات غير موجودة. إذا كان النص عربياً فاحفظ علامات الترقيم والاتجاه والمعاني الاصطلاحية.', builtIn: true },
];

function parseStored(value: string | null): Persona[] {
  if (!value) return [];
  try { return z.array(personaSchema).max(100).parse(JSON.parse(value)).filter(persona => !persona.builtIn); } catch { return []; }
}

export async function loadPersonas(): Promise<Persona[]> {
  return [...BUILT_IN_PERSONAS, ...parseStored(await AsyncStorage.getItem(PERSONAS_STORAGE_KEY))];
}

export async function savePersona(persona: Omit<Persona, 'builtIn' | 'id'> & { id?: string }): Promise<Persona> {
  const next = personaSchema.parse({ ...persona, id: persona.id || `custom-${Date.now()}`, builtIn: false });
  const custom = parseStored(await AsyncStorage.getItem(PERSONAS_STORAGE_KEY)).filter(item => item.id !== next.id);
  await AsyncStorage.setItem(PERSONAS_STORAGE_KEY, JSON.stringify([...custom, next]));
  return next;
}

export async function deletePersona(id: string): Promise<void> {
  if (BUILT_IN_PERSONAS.some(persona => persona.id === id)) throw new Error('لا يمكن حذف شخصية مدمجة');
  const custom = parseStored(await AsyncStorage.getItem(PERSONAS_STORAGE_KEY)).filter(item => item.id !== id);
  await AsyncStorage.setItem(PERSONAS_STORAGE_KEY, JSON.stringify(custom));
  if (await AsyncStorage.getItem(SELECTED_PERSONA_STORAGE_KEY) === id) await AsyncStorage.removeItem(SELECTED_PERSONA_STORAGE_KEY);
}

export async function getSelectedPersonaId(): Promise<string> { return (await AsyncStorage.getItem(SELECTED_PERSONA_STORAGE_KEY)) || BUILT_IN_PERSONAS[0].id; }
export async function setSelectedPersonaId(id: string): Promise<void> {
  const personas = await loadPersonas(); if (!personas.some(persona => persona.id === id)) throw new Error('الشخصية غير موجودة');
  await AsyncStorage.setItem(SELECTED_PERSONA_STORAGE_KEY, id);
}
export function getPersona(id: string, personas: Persona[] = BUILT_IN_PERSONAS): Persona { return personas.find(persona => persona.id === id) || BUILT_IN_PERSONAS[0]; }
