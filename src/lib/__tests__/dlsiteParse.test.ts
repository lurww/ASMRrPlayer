import { describe, it, expect } from 'vitest';
import { buildDlsiteSearchUrl, parseDlsiteSearchHtml } from '@shared/dlsiteParse';

// 取自 DLsite 搜索结果页的真实片段（已压缩换行，保留关键节点）
const SAMPLE = `
<ul id="search_result_img_box" class="n_worklist">
  <li
  data-list_item_product_id="RJ01722501"      data-rec-impression="true"
  class="search_result_img_box_inner type_exclusive_01 "
>
<dl class="work_img_main"><dt class="search_img work_thumb"><div class="work_thumb_inner" data-vue-component="thumb-img-popup"><thumb-with-ng-filter-block ref="popup_img" link="https://www.dlsite.com/maniax/work/=/product_id/RJ01722501.html" :thumb-candidates="['//img.dlsite.jp/resize/images2/work/doujin/RJ01723000/RJ01722501_img_main_240x240.webp','//img.dlsite.jp/resize/images2/work/doujin/RJ01723000/RJ01722501_img_main_240x240.jpg']" alt="友達でちんぽ勃ててんじゃねぇよ笑 [裏坂ひくめ]"></thumb-with-ng-filter-block></div></dt><dd class="work_category_free_sample"><div class="work_category type_SOU"><a href="https://www.dlsite.com/maniax/fsr/=/work_type/SOU">ボイス・ASMR</a></div></dd><dd class="work_name"><div class="icon_wrap"></div><div class="multiline_truncate"><a href="https://www.dlsite.com/maniax/work/=/product_id/RJ01722501.html" title="友達でちんぽ勃ててんじゃねぇよ笑">友達でちんぽ勃ててんじゃねぇよ笑</a></div></dd><dd class="maker_name"><a href="https://www.dlsite.com/maniax/circle/profile/=/maker_id/RG01078504.html">裏坂ひくめ</a><span class="separator">/</span><span class="author"><a href="#">裏坂ひくめ</a></span></dd><dd class="work_price_wrap"><span class="work_price  "><span class="work_price_parts"><span class="work_price_prefix"></span><span class="work_price_base">1,540</span><span class="work_price_suffix">円</span></span></span></dd><dd class="work_genre"></dd><dd class="work_dl">販売数:&nbsp;<span class="_dl_count_RJ01722501">9,737</span></dd><dd class="work_rating"><div class="star_rating star_50 mini">(264)</div></dd></dl>
</li>
  <li
  data-list_item_product_id="RJ01697941"      data-rec-impression="true"
  class="search_result_img_box_inner"
>
<dl class="work_img_main"><dt class="search_img work_thumb"><thumb-with-ng-filter-block link="https://www.dlsite.com/maniax/work/=/product_id/RJ01697941.html" :thumb-candidates="['//img.dlsite.jp/resize/images2/work/doujin/RJ01698000/RJ01697941_img_main_240x240.jpg']"></thumb-with-ng-filter-block></dt><dd class="work_category type_SOU"><a href="#">ボイス・ASMR</a></dd><dd class="work_name"><a href="https://www.dlsite.com/maniax/work/=/product_id/RJ01697941.html">おまけ付き&amp;ギャル作品</a></dd><dd class="maker_name"><a href="#">猫麦</a></dd><dd class="work_dl">販売数:&nbsp;<span class="_dl_count_RJ01697941">0</span></dd></dl>
</li>
</ul>`;

describe('parseDlsiteSearchHtml', () => {
  it('解析标题 / 社团 / 声优 / 封面 / 价格 / 销量 / 评分', () => {
    const works = parseDlsiteSearchHtml(SAMPLE);
    expect(works).toHaveLength(2);

    const first = works[0];
    expect(first.code).toBe('RJ01722501');
    expect(first.title).toBe('友達でちんぽ勃ててんじゃねぇよ笑');
    expect(first.circle).toBe('裏坂ひくめ');
    expect(first.vas).toEqual(['裏坂ひくめ']);
    expect(first.coverUrl).toBe('https://img.dlsite.jp/resize/images2/work/doujin/RJ01723000/RJ01722501_img_main_240x240.jpg');
    expect(first.url).toBe('https://www.dlsite.com/maniax/work/=/product_id/RJ01722501.html');
    expect(first.price).toBe(1540);
    expect(first.dlCount).toBe(9737);
    expect(first.ratingCount).toBe(264);
    expect(first.workType).toBe('ボイス・ASMR');
  });

  it('反转义 HTML 实体，且 0 销量不会被当成缺失', () => {
    const second = parseDlsiteSearchHtml(SAMPLE)[1];
    expect(second.code).toBe('RJ01697941');
    expect(second.title).toBe('おまけ付き&ギャル作品');
    expect(second.price).toBeUndefined();
    expect(second.dlCount).toBeUndefined(); // 0 视为无有效值
  });

  it('无结果 / 结构变动时返回空数组，不抛错', () => {
    expect(parseDlsiteSearchHtml('')).toEqual([]);
    expect(parseDlsiteSearchHtml('<html><body>没有结果</body></html>')).toEqual([]);
  });

  it('免费作品解析为 price = 0（0 円不能当成缺失）', () => {
    const free = `
      <li data-list_item_product_id="RJ00000001">
        <dd class="work_name"><a title="免费作品">免费作品</a></dd>
        <dd class="work_price_wrap"><span class="work_price_base">0</span></dd>
      </li>`;
    const works = parseDlsiteSearchHtml(free);
    expect(works).toHaveLength(1);
    expect(works[0].price).toBe(0);
  });
});

describe('buildDlsiteSearchUrl', () => {
  it('无关键字时不带 keyword 段（浏览全部作品）', () => {
    const url = buildDlsiteSearchUrl('', 1, 'trend');
    expect(url).not.toContain('/keyword/');
    expect(url).toBe(
      'https://www.dlsite.com/maniax/fsr/=/language/jp/work_type/SOU/order%5B0%5D/trend/per_page/30/page/1',
    );
  });

  it('有关键字时附加 keyword 段并编码', () => {
    const url = buildDlsiteSearchUrl('耳舐め', 2, 'release_date');
    expect(url).toContain(`/keyword/${encodeURIComponent('耳舐め')}`);
    expect(url).toContain('/order%5B0%5D/release_date');
    expect(url).toContain('/page/2');
  });

  it('三种排序都原样保留，未知值回退 trend', () => {
    expect(buildDlsiteSearchUrl('', 1, 'price')).toContain('/order%5B0%5D/price');
    expect(buildDlsiteSearchUrl('', 1, 'release_date')).toContain('/order%5B0%5D/release_date');
    // @ts-expect-error 故意传非法值验证兜底
    expect(buildDlsiteSearchUrl('', 1, 'unknown')).toContain('/order%5B0%5D/trend');
  });

  it('页码非法时回退第 1 页', () => {
    expect(buildDlsiteSearchUrl('', 0, 'trend')).toContain('/page/1');
    expect(buildDlsiteSearchUrl('', Number.NaN, 'trend')).toContain('/page/1');
  });
});
