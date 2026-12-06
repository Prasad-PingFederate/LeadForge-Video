import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UGC_CREATOR_PERSONAS,
  UGC_HOOK_LIBRARY,
  applyHookTemplate,
  buildBudgetPlan,
  buildCreatorImagePrompt,
  buildDeterministicUgcScript,
  buildMotionPrompt,
  buildScriptStyleVideoPrompt,
  countWords,
  estimateUgcDurationSec,
} from './ugcWorkflow';

test('UGC creator personas feature 4 consistent Indian women with candid 9:16 prompts', () => {
  assert.equal(UGC_CREATOR_PERSONAS.length, 4);
  for (const creator of UGC_CREATOR_PERSONAS) {
    const prompt = buildCreatorImagePrompt(creator);
    assert.ok(prompt.includes('Indian woman'));
    assert.ok(prompt.includes('Vertical 9:16'));
    assert.ok(prompt.includes('real skin texture'));
  }
});

test('Hook library covers all 5 categories and swaps placeholders cleanly', () => {
  const categories = new Set(UGC_HOOK_LIBRARY.map((h) => h.category));
  assert.deepEqual([...categories].sort(), ['fashion', 'fitness', 'food', 'gadgets', 'skincare']);

  const applied = applyHookTemplate('I was skeptical about [product] until day 5.', {
    product: 'Minimalist Vitamin C Serum',
  });
  assert.equal(applied, 'I was skeptical about Minimalist Vitamin C Serum until day 5.');
  assert.ok(!applied.includes('[product]'));
});

test('Deterministic UGC scripts stay concise (<20s, <=55 words) across English, Hinglish, and Hindi', () => {
  for (const lang of ['en', 'hinglish', 'hi'] as const) {
    const { script, hooks } = buildDeterministicUgcScript({
      product: 'Minimalist 10% Vitamin C Serum',
      category: 'skincare',
      language: lang,
    });
    assert.equal(hooks.length, 3);
    assert.ok(script.includes('bharatbazaro.com'), `Missing bharatbazaro.com in ${lang} script`);
    const words = countWords(script);
    assert.ok(words >= 20 && words <= 55, `Expected 20-55 words for ${lang}, got ${words}`);
    const sec = estimateUgcDurationSec(script, 1.03);
    assert.ok(sec > 5 && sec <= 21, `Expected <=21s for ${lang}, got ${sec}s`);
  }
});

test('Motion prompt, script-style video prompt, and budget plans include product & creator details', () => {
  const creator = UGC_CREATOR_PERSONAS[0];
  const motion = buildMotionPrompt('Plum Niacinamide Serum');
  assert.ok(motion.includes('Plum Niacinamide Serum'));
  assert.ok(motion.includes('Keep the face identical to the reference'));

  const scriptStyle = buildScriptStyleVideoPrompt({
    creator,
    product: 'Plum Niacinamide Serum',
    hookLine: 'I was skeptical about Plum Niacinamide Serum until day 5.',
  });
  assert.ok(scriptStyle.startsWith('SCENE:'));
  assert.ok(scriptStyle.includes('CUT TO BLACK. END OF VIDEO.'));

  const plan10 = buildBudgetPlan('budget10', 'Plum Niacinamide Serum');
  const plan20 = buildBudgetPlan('budget20', 'Plum Niacinamide Serum');
  assert.ok(plan10.copyPrompt.includes('$10'));
  assert.ok(plan20.copyPrompt.includes('$20'));
});
