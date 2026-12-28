const describe = (item) => `${item.kind === 'structure' ? 'Sentence structure' : 'Expression'}: "${item.text}" (Korean meaning: ${item.meaning || '-'}; nuance: ${item.nuance || '-'})`;

export const SITUATION_SCHEMA = { type: 'object', properties: { situation: { type: 'string' } }, required: ['situation'], additionalProperties: false };

export function buildSituationPrompt(item) {
  return `You coach a Korean intermediate English learner.
${describe(item)}
Write ONE everyday situation in Korean (1-2 sentences) where a native speaker would naturally use this. Example style: "팀장님께 회의를 내일로 미루자고 정중하게 말해보세요." Vary settings (work, friends, travel, shopping, family). Do not include the English answer.`;
}

export const CHECK_SCHEMA = {
  type: 'object',
  properties: {
    correct: { type: 'boolean' }, usedItem: { type: 'boolean' },
    errors: { type: 'array', items: { type: 'string' } },
    corrected: { type: 'string' }, native: { type: 'string' },
  },
  required: ['correct', 'usedItem', 'errors', 'corrected', 'native'],
  additionalProperties: false,
};

export function buildCheckPrompt(item, { mode, situation = '', answer }) {
  return `You coach a Korean intermediate English learner. Grade their sentence.
${describe(item)}
${mode === 'situation' ? `Situation (Korean): ${situation}\n` : 'Task: free sentence using the target.\n'}Learner's sentence: ${answer}

Return:
- "correct": true if grammatical and natural enough that a native would say it${mode === 'situation' ? ' and it fits the situation' : ''}.
- "usedItem": true if the target ${item.kind === 'structure' ? 'structure (slots filled)' : 'expression (any natural inflection)'} is used.
- "errors": short Korean explanations of each problem (empty if none).
- "corrected": the learner's sentence minimally fixed (same as input if already correct).
- "native": how a native speaker would most naturally say it.`;
}

export function parseCheck(obj) {
  const ok = obj && typeof obj.correct === 'boolean' && typeof obj.usedItem === 'boolean' && Array.isArray(obj.errors)
    && typeof obj.corrected === 'string' && typeof obj.native === 'string';
  if (!ok) throw new Error('AI 채점 응답 형식이 잘못됐어요.');
  return { correct: obj.correct, usedItem: obj.usedItem, errors: obj.errors.map(String), corrected: obj.corrected, native: obj.native };
}

export const isPass = (c) => !!(c.correct && c.usedItem);
