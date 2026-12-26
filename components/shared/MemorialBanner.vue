<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'

const { lang } = useData()
const tc = computed(() => lang.value.startsWith('zh-Hant'))

const band = computed(() =>
  tc.value
    ? ['沉痛悼念漢字輸入法的偉大先驅', '朱公邦復先生']
    : ['沉痛悼念汉字输入法的伟大先驱', '朱公邦复先生']
)
// 挽聯一律用傳統漢字，簡化版頁面也不轉；只有上方那條玄帶跟着語言走
const first = '日月金木水火土　五五根部　描繪古今百萬字　有道是復'
const second = '商周秦漢唐宋明　七七春秋　賡續上下三千年　其邦惟新'
const sign = '後學朱宇浩　丙午年十一月十八日　敬輓'
</script>

<template>
  <section class="memorial-screen" :class="tc ? 'is-tw' : 'is-cn'">
  <div class="memorial">
    <p class="memorial__text">
      <span>{{ band[0] }}</span>　<span>{{ band[1] }}</span>
    </p>
  </div>

  <div class="couplet">
    <div class="couplet__cols">
      <p class="couplet__line">{{ first }}</p>
      <p class="couplet__line">{{ second }}</p>
      <p class="couplet__sign">{{ sign }}</p>
    </div>
  </div>
  </section>
</template>

<style scoped>
/* 悼念區佔滿首屏：玄帶在上，挽聯居中，往下捲纔是首頁本體。
 * 挽聯一行 25 格（22 字 ＋ 3 個全角空格），字距 0.08em，
 * 所以整列高 27em —— 字號由可用高度除以 27 算出，列就不會折行。 */
.memorial-screen {
  --couplet-size: clamp(0.68rem, calc((100vh - var(--vp-nav-height) - 150px) / 27), 1.5rem);
  --couplet-size: clamp(0.68rem, calc((100dvh - var(--vp-nav-height) - 150px) / 27), 1.5rem);
  min-height: calc(100vh - var(--vp-nav-height));
  min-height: calc(100dvh - var(--vp-nav-height));
  display: flex;
  flex-direction: column;
}

/* 挽聯一律是傳統漢字，字形則跟頁面走：
 * 傳統版用 Noto Serif TC（臺標字形），簡化版用 Noto Serif SC（陸標字形）。
 * 兩支都收全了傳統漢字，差的是字形，例如「道」的辶臺標兩點、陸標一點。 */
.memorial-screen.is-tw {
  font-family: 'Noto Serif TC', 'Source Han Serif TC', 'Noto Serif SC', PMingLiU, MingLiU, serif;
}

.memorial-screen.is-cn {
  font-family: 'Noto Serif SC', 'Source Han Serif SC', 'Noto Serif TC', STSong, SimSun, serif;
}

/* 玄帶 */
.memorial {
  flex: 0 0 auto;
  background: #1c1c1e;
  padding: 17px 24px;
  text-align: center;
}

.dark .memorial {
  background: #000;
  border-top: 1px solid rgba(255, 255, 255, 0.16);
  border-bottom: 1px solid rgba(255, 255, 255, 0.16);
}

.memorial__text {
  margin: 0;
  line-height: 1.9;
  font-size: 1.05rem;
  letter-spacing: 0.14em;
  color: #f2f2f2;
}

/* 換行只許落在兩句之間，名諱不拆 */
.memorial__text span {
  display: inline-block;
}

/* 挽聯：豎排，右上聯、左下聯，落款在最左且起筆偏低 */
.couplet {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.couplet__cols {
  display: flex;
  flex-direction: row-reverse;
  justify-content: center;
  align-items: flex-start;
  gap: 1.9em;
  font-size: var(--couplet-size);
}

.couplet__line,
.couplet__sign {
  margin: 0;
  writing-mode: vertical-rl;
  line-height: 1.1;
  letter-spacing: 0.08em;
  /* 寧可溢出也不折成第二列 */
  white-space: nowrap;
}

.couplet__line {
  font-size: 1em;
  color: var(--vp-c-text-1);
}

.couplet__sign {
  margin-top: 3.4em;
  margin-right: 0.3em;
  font-size: 0.78em;
  color: var(--vp-c-text-2);
}

@media (max-width: 640px) {
  .memorial__text {
    font-size: 0.9rem;
    letter-spacing: 0.04em;
  }

  .couplet {
    padding: 16px;
  }
}

/* 橫放的手機：玄帶與留白都收窄，挽聯纔不必長出一屏之外 */
@media (max-height: 520px) {
  .memorial-screen {
    --couplet-size: clamp(0.6rem, calc((100vh - var(--vp-nav-height) - 80px) / 27), 1.5rem);
    --couplet-size: clamp(0.6rem, calc((100dvh - var(--vp-nav-height) - 80px) / 27), 1.5rem);
  }

  .memorial {
    padding: 8px 16px;
  }

  .memorial__text {
    font-size: 0.85rem;
    letter-spacing: 0.04em;
    line-height: 1.6;
  }

  .couplet {
    padding: 10px 16px;
  }
}
</style>
