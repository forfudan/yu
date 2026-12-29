<!--
  CharTrain.vue — 單字練習

  題面與比對邏輯留在這裏，排期／計分／模式切換在 useTrain + srs.ts。
  版面一律用 CSS 做響應式（trainTheme.css），不再在模板裏掛 windowWidth 的三元式。
-->

<script setup lang="ts">
import { shallowRef, ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { Card, cache, fetchChaifenOptimized, fetchZigen, makeCodesFromDivision, ChaifenMap } from './share'
import { useTrain } from './useTrain'
import TrainBoard from './TrainBoard.vue'
import MultiCharPlot from '../plot/MultiCharPlot.vue'

const p = defineProps<{
    /** 方案的名字 */
    name: string
    /** 拆分的 csv 文件 URL */
    chaifenUrl: string
    /** 字根映射的 csv 文件 URL */
    zigenUrl: string
    /** 練習的範圍，從第幾條到第幾條 */
    range?: [start: number, end: number]
    rule: string
    /** 碼表文件 URL（可選） */
    mabiaoUrl?: string
    /** popLevel：大於 0 為前綴碼方案 */
    popLevel?: number
    /**
     * 舊版進度的存儲鍵，給得出來纔會遷移。
     * 舊版的鍵只含方案名與範圍，不含拆分來源，所以靈明／日月的兩個單字頁
     * 本來就在互相覆蓋——那兩對頁面分不出記錄歸誰，一律不遷移。
     */
    legacy?: string
}>()

const range = p.range ?? [0, 500]
/** 拆分來源也進牌組 id，否則「簡化漢字高頻字」和「作品高頻字」會共用一份進度。 */
const sourceTag = (p.chaifenUrl.split('/').pop() ?? 'chaifen').replace(/\.[^.]+$/, '')
const deckId = `${p.name}_char_${sourceTag}_${range[0]}_${range[1]}`
const cacheKey = deckId

const cards = shallowRef<Card[]>(cache[cacheKey] as Card[])
const chaifenMap = shallowRef<ChaifenMap>()
const zigenMap = shallowRef<Map<string, { font: string; ma: string; pinyin?: string }>>()
const shortCodeMap = shallowRef<Map<string, string>>(new Map())
const loading = ref(true)

const s = useTrain({ deckId, kind: 'char', legacyKey: p.legacy })

const input = ref('')
const inputEl = ref<HTMLInputElement>()

/** 字 → 在牌組裏的位置，走馬燈要用 */
const indexOf = computed(() => new Map((cards.value ?? []).map((c, i) => [c.name, i])))
const card = computed<Card | null>(() => {
    const k = s.currentKey.value
    if (!k || !cards.value) return null
    const i = indexOf.value.get(k)
    return i === undefined ? null : cards.value[i]
})

const labels = computed(() => (cards.value ?? []).map(c => c.name))
const index = computed(() => indexOf.value.get(s.currentKey.value ?? '') ?? 0)

const width = ref(typeof window !== 'undefined' ? window.innerWidth : 1024)
const onResize = () => (width.value = window.innerWidth)

// ───────────────────────── 數據 ─────────────────────────

/** 前綴碼方案的簡碼表：碼長 ≤ popLevel 且以 aeiou 收尾的單字條目。 */
async function loadShortCodes() {
    const popLevel = p.popLevel ?? 0
    if (!p.mabiaoUrl || popLevel === 0) return
    const vowels = new Set(['a', 'e', 'i', 'o', 'u'])
    const map = new Map<string, string>()
    try {
        const text = await (await fetch(p.mabiaoUrl)).text()
        for (const line of text.split('\n')) {
            const t = line.trim()
            if (!t) continue
            const [code, chars] = t.split('\t')
            if (!code || !chars || chars.length !== 1) continue
            const lower = code.toLowerCase()
            if (lower.length > popLevel || !vowels.has(lower[lower.length - 1])) continue
            const got = map.get(chars)
            if (!got || code.length < got.length) map.set(chars, code)
        }
        shortCodeMap.value = map
    } catch (e) {
        console.warn('碼表讀取失敗', e)
    }
}

onMounted(async () => {
    if (typeof window !== 'undefined') window.addEventListener('resize', onResize)

    await loadShortCodes()

    if (!cards.value) {
        chaifenMap.value = await fetchChaifenOptimized(p.chaifenUrl)
        const zm = await fetchZigen(p.zigenUrl)
        zigenMap.value = zm
        const values = [...chaifenMap.value.values()].slice(range[0], range[1])
        cards.value = values.map(cf => ({
            name: cf.char,
            key: makeCodesFromDivision(cf.division, zm, p.rule),
        }))
        cache[cacheKey] = cards.value
    } else if (!chaifenMap.value) {
        chaifenMap.value = await fetchChaifenOptimized(p.chaifenUrl)
        zigenMap.value = await fetchZigen(p.zigenUrl)
    }

    loading.value = false
    s.init(cards.value.map(c => c.name))
    focus()
})

onBeforeUnmount(() => {
    if (typeof window !== 'undefined') window.removeEventListener('resize', onResize)
})

function focus() {
    nextTick(() => inputEl.value?.focus())
}

// ───────────────────────── 比對 ─────────────────────────

const shortCode = computed(() => {
    const c = card.value
    if (!c) return null
    const sc = shortCodeMap.value.get(c.name)
    if (!sc) return null
    const full = c.key.toLowerCase()
    if (sc.toLowerCase() === full || sc.length === c.key.length) return null
    return sc
})

watch(input, val => {
    const c = card.value
    if (!c) return
    const typed = val.trim().toLowerCase()
    if (!typed) return
    const full = c.key.toLowerCase()
    const short = shortCode.value?.toLowerCase()

    // 什麼時候算「打完了」：前綴碼方案見到 aeiou 就可能已經結束，
    // 其餘方案湊夠全碼或簡碼的長度。
    const popLevel = p.popLevel ?? 0
    const ready = popLevel > 0
        ? typed.length >= full.length || /[aeiou]/.test(typed)
        : typed.length >= full.length || (!!short && typed.length >= short.length)
    if (!ready) return

    if (typed === full || (short && typed === short)) {
        input.value = ''
        s.correct()
        focus()
    } else {
        s.wrong()
        input.value = ''
        focus()
    }
})

watch(() => s.currentKey.value, () => {
    input.value = ''
    focus()
})

// ───────────────────────── 附屬面板 ─────────────────────────

const pinyinList = computed(() => {
    const c = card.value
    if (!c || !chaifenMap.value || !zigenMap.value) return []
    const division = chaifenMap.value.get(c.name)?.division
    if (!division) return []
    return Array.from(division)
        .map(z => ({ font: z, pinyin: zigenMap.value?.get(z)?.pinyin ?? '' }))
        .filter(x => x.pinyin && x.pinyin.trim() !== '' && x.pinyin !== 'Ø')
})

const weakest = computed(() => {
    s.stats.value
    return (s.srs.value?.weakest(12) ?? []).map(w => ({ label: w.key, lapses: w.rec.l }))
})
</script>

<template>
    <TrainBoard :s="s" :loading="loading" unit="單字" :items="labels" :index="index" :tuo="pinyinList"
        :weakest="weakest" @cleared="input = ''" @focus="focus">
        <template v-if="card">
            <div class="tr-stage">
                <div class="tr-glyph zigen-font" :class="{ 'tr-glyph--wrong': s.missed.value }">{{ card.name }}</div>
                <MultiCharPlot :chars="card.name" :size="width < 480 ? 84 : 110" :key="card.name" loc="" />
            </div>

            <div class="tr-input-row">
                <input ref="inputEl" v-model="input" class="tr-input" :class="{ 'tr-input--wrong': s.missed.value }"
                    type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
                    placeholder="編碼" aria-label="輸入編碼" />
            </div>

            <div class="tr-answer">
                <template v-if="s.revealed.value">
                    <span>全碼 <span class="tr-code">{{ card.key }}</span></span>
                    <span v-if="shortCode">簡碼 <span class="tr-code">{{ shortCode }}</span></span>
                </template>
            </div>
        </template>
    </TrainBoard>
</template>
