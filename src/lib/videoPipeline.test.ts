import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aspectToResolution,
  buildDeterministicScript,
  buildDeterministicSocialMetadata,
  buildStoryboardScenes,
  buildSubtitles,
  computeDuckedBgmVolume,
  computeSubtitleAnimationFrame,
  computeTransitionTransform,
  DEFAULT_BRAND_DOMAIN,
  DEFAULT_VIDEO_PARAMS,
  estimateVoiceoverDuration,
  extractDeterministicTerms,
  formatSrtTimestamp,
  getVisualFxTheme,
  isTaskBusy,
  normalizeBrandWatermark,
  parseSettingsPreset,
  splitScriptSentences,
  validateVideoParams,
} from './videoPipeline';
import { TASK_STATE_COMPLETE, TASK_STATE_FAILED, TASK_STATE_PROCESSING } from './types';

test('aspectToResolution returns exact HD dimensions for all aspects', () => {
  assert.deepEqual(aspectToResolution('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(aspectToResolution('16:9'), { width: 1920, height: 1080 });
  assert.deepEqual(aspectToResolution('1:1'), { width: 1080, height: 1080 });
});

test('validateVideoParams rejects empty subject+script and flags matching subtitle colors', () => {
  const emptyRes = validateVideoParams({
    ...DEFAULT_VIDEO_PARAMS,
    video_subject: '   ',
    video_script: '',
  });
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.errors.some((e) => e.includes('cannot both be empty')));

  const contrastRes = validateVideoParams({
    ...DEFAULT_VIDEO_PARAMS,
    video_subject: 'AI workflow tips',
    subtitle_enabled: true,
    subtitle_background_enabled: true,
    text_fore_color: '#FFFFFF',
    text_background_color: '#ffffff',
  });
  assert.equal(contrastRes.valid, true);
  assert.equal(contrastRes.warnings.length, 1);
});

test('splitScriptSentences strips pause tags, preserves decimals/domains, and splits English and CJK punctuation', () => {
  const sentences = splitScriptSentences('Hello world! [pause: 2s] Grab 1.8 Litre kettle rated 4.1 stars on bharatbazaro.com today. 这是测试。下一句！');
  assert.equal(sentences.length, 4);
  assert.equal(sentences[0], 'Hello world!');
  assert.equal(sentences[1], 'Grab 1.8 Litre kettle rated 4.1 stars on bharatbazaro.com today.');
  assert.equal(sentences[2], '这是测试。');
  assert.equal(sentences[3], '下一句！');
});

test('formatSrtTimestamp formats millisecond precision timestamps accurately', () => {
  assert.equal(formatSrtTimestamp(0), '00:00:00,000');
  assert.equal(formatSrtTimestamp(65.432), '00:01:05,432');
  assert.equal(formatSrtTimestamp(3661.5), '01:01:01,500');
});

test('buildSubtitles produces valid SRT in sentence and word_by_word modes', () => {
  const sentenceResult = buildSubtitles('First sentence here. Second sentence follows.', 1.0, 'sentence');
  assert.equal(sentenceResult.cues.length, 2);
  assert.ok(sentenceResult.srt.includes('-->'));
  assert.ok(sentenceResult.durationSec > 0);

  const wordResult = buildSubtitles('One two three', 1.0, 'word_by_word');
  assert.equal(wordResult.cues.length, 3);
  assert.equal(wordResult.cues[1].text, 'two');
});

test('estimateVoiceoverDuration scales inversely with speech rate', () => {
  const normal = estimateVoiceoverDuration('Artificial intelligence transforms modern daily routines across cities and homes.', 1.0);
  const fast = estimateVoiceoverDuration('Artificial intelligence transforms modern daily routines across cities and homes.', 1.5);
  assert.ok(normal.estimatedSec >= fast.estimatedSec);
});

test('deterministic script, keywords, and storyboard generation stay bounded and non-empty', () => {
  const script = buildDeterministicScript('How solar energy works', 'en', 2);
  assert.equal(script.split('\n\n').length, 2);

  const terms = extractDeterministicTerms('Solar energy roof panels', script, 5);
  assert.equal(terms.length, 5);
  assert.ok(terms.includes('solar'));

  const subs = buildSubtitles(script, 1.0, 'sentence');
  const scenes = buildStoryboardScenes(terms, subs.cues, subs.durationSec, 3, 'sequential');
  assert.ok(scenes.length >= 2);
  assert.equal(scenes[0].startSec, 0);
});

test('task busy guard and settings preset validation work safely', () => {
  assert.equal(isTaskBusy({ state: TASK_STATE_PROCESSING }), true);
  assert.equal(isTaskBusy({ state: TASK_STATE_COMPLETE }), false);
  assert.equal(isTaskBusy({ state: TASK_STATE_FAILED }), false);

  const validPreset = parseSettingsPreset(JSON.stringify({ video_aspect: '16:9', font_size: 72, unknown_key: 'ignored' }));
  assert.deepEqual(validPreset, { video_aspect: '16:9', font_size: 72 });
  assert.equal(parseSettingsPreset('not-json'), null);
  assert.equal(parseSettingsPreset(JSON.stringify({ unrelated: true })), null);
});

test('bharatbazaro.com branding defaults and social metadata are properly normalized', () => {
  assert.equal(DEFAULT_VIDEO_PARAMS.brand_watermark_enabled, true);
  assert.equal(DEFAULT_VIDEO_PARAMS.brand_watermark_text, DEFAULT_BRAND_DOMAIN);
  assert.equal(normalizeBrandWatermark('   '), 'bharatbazaro.com');
  assert.equal(normalizeBrandWatermark('bharatbazaro.com'), 'bharatbazaro.com');

  const meta = buildDeterministicSocialMetadata('Best Kitchen Deal', 'youtube');
  assert.ok(meta.caption.includes('bharatbazaro.com'));
  assert.ok(meta.hashtags.includes('#bharatbazaro'));
});

test('visual FX transitions, kinetic subtitle animation, and BGM auto-ducking compute cleanly', () => {
  const slideStart = computeTransitionTransform('SlideIn', 1, 0, 3, 360, 640);
  const slideMid = computeTransitionTransform('SlideIn', 1, 0.5, 3, 360, 640);
  assert.ok(slideStart.translateX > slideMid.translateX);
  assert.equal(slideMid.translateX, 0);

  const shuffle1 = computeTransitionTransform('Shuffle', 1, 0.1, 3, 360, 640);
  const shuffle2 = computeTransitionTransform('Shuffle', 2, 0.1, 3, 360, 640);
  assert.notEqual(shuffle1.effectiveMode, shuffle2.effectiveMode);

  const karaoke = computeSubtitleAnimationFrame('karaoke_glow', 0.55, 'Shop smart on bharatbazaro.com');
  assert.equal(karaoke.highlightWordIndex, 2);

  const springStart = computeSubtitleAnimationFrame('pop_spring', 0.05, 'Hello world');
  const springSettled = computeSubtitleAnimationFrame('pop_spring', 0.6, 'Hello world');
  assert.ok(springStart.scale < springSettled.scale);
  assert.equal(springSettled.scale, 1);

  assert.equal(computeDuckedBgmVolume(0.4, true, true), 0.14);
  assert.equal(computeDuckedBgmVolume(0.4, false, true), 0.4);
  assert.equal(computeDuckedBgmVolume(0.4, true, false), 0.4);

  const dealTheme = getVisualFxTheme('vibrant_deal');
  assert.ok(dealTheme.badgeAccent.startsWith('#'));
});
