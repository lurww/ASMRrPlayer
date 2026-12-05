import { describe, it, expect } from 'vitest';
import {
  buildSystemPrompt,
  buildUserPrompt,
  chunkLyrics,
  isTranslationComplete,
  parseTranslatedLines,
  translationCacheKey,
  TRANSLATE_BATCH_SIZE,
} from '@shared/translate';

describe('chunkLyrics', () => {
  it('按批大小切开并保留原始行号', () => {
    const lines = Array.from({ length: 65 }, (_, i) => `line ${i}`);
    const batches = chunkLyrics(lines, 30);
    expect(batches).toHaveLength(3);
    expect(batches[0]).toMatchObject({ offset: 0 });
    expect(batches[1]).toMatchObject({ offset: 30 });
    expect(batches[2].offset).toBe(60);
    expect(batches[2].lines).toHaveLength(5);
    expect(batches[1].lines[0]).toBe('line 30');
  });

  it('默认批大小是 30，空输入返回空数组', () => {
    expect(TRANSLATE_BATCH_SIZE).toBe(30);
    expect(chunkLyrics([])).toEqual([]);
  });
});

describe('parseTranslatedLines', () => {
  const src = ['こんばんは', '', 'あぁ'];

  it('解析纯 JSON 数组', () => {
    expect(parseTranslatedLines('["晚上好","","啊~"]', src)).toEqual(['晚上好', '', '啊~']);
  });

  it('兼容 Markdown 代码块与前后说明文字', () => {
    const raw = '好的，结果如下：\n```json\n["晚上好","","啊~"]\n```';
    expect(parseTranslatedLines(raw, src)).toEqual(['晚上好', '', '啊~']);
  });

  it('原文为空时强制译文为空（模型多写内容也不采用）', () => {
    expect(parseTranslatedLines('["晚上好","多余内容","啊~"]', src)).toEqual(['晚上好', '', '啊~']);
  });

  it('数量不足时补空串，非法输出全部为空', () => {
    expect(parseTranslatedLines('["晚上好"]', src)).toEqual(['晚上好', '', '']);
    expect(parseTranslatedLines('不是 JSON', src)).toEqual(['', '', '']);
  });

  it('数组元素非字符串时按字符串兜底', () => {
    expect(parseTranslatedLines('[1,"x","y"]', src)[0]).toBe('1');
  });
});

describe('isTranslationComplete', () => {
  it('原文非空处都必须有译文', () => {
    expect(isTranslationComplete(['a', '', 'c'], ['あ', '', 'う'])).toBe(true);
    expect(isTranslationComplete(['a', '', ''], ['あ', '', 'う'])).toBe(false);
    expect(isTranslationComplete(['a'], ['あ', 'い'])).toBe(false);
  });
});

describe('translationCacheKey', () => {
  it('同语言同文本稳定，文本或语言变化则不同', () => {
    const a = translationCacheKey(['あ', 'い'], 'zh');
    expect(translationCacheKey(['あ', 'い'], 'zh')).toBe(a);
    expect(translationCacheKey(['あ', 'う'], 'zh')).not.toBe(a);
    expect(translationCacheKey(['あ', 'い'], 'en')).not.toBe(a);
  });
});

describe('prompt', () => {
  it('系统提示包含目标语言与逐行要求', () => {
    const zh = buildSystemPrompt('zh');
    expect(zh).toContain('简体中文');
    expect(zh).toContain('逐行对应');
    expect(buildSystemPrompt('en')).toContain('English');
  });

  it('用户消息是 JSON 数组，避免行号混入正文', () => {
    expect(buildUserPrompt(['あ', 'い'])).toBe('["あ","い"]');
  });
});
