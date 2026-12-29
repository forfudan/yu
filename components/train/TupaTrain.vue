<!--
  TupaTrain.vue — 中古漢語拼音練習

  每次出一個漢字，打出它的任意一個切韻拼音。
  排期／計分／模式切換在 useTrain + srs.ts，與字根、單字兩個練習同一套。

  資料：https://github.com/nk2028/rime-tupa
-->

<script setup lang="ts">
import { shallowRef, ref, computed, watch, nextTick, onMounted } from 'vue'
import { useTrain } from './useTrain'
import TrainBoard from './TrainBoard.vue'

interface TupaEntry {
    char: string
    pinyins: Array<{ pinyin: string; freq: number }>
}

const p = defineProps<{
    /** 訓練字數 */
    charCount: number
}>()

const deckId = `tupa_${p.charCount}`
const legacyKey = `tupa_train_${p.charCount}`

const entries = shallowRef<TupaEntry[]>([])
const loading = ref(true)
const loadError = ref('')
const input = ref('')
const inputEl = ref<HTMLInputElement>()

const s = useTrain({ deckId, kind: 'char', legacyKey })

const indexOf = computed(() => new Map(entries.value.map((e, i) => [e.char, i])))
const entry = computed<TupaEntry | null>(() => {
    const k = s.currentKey.value
    if (!k) return null
    const i = indexOf.value.get(k)
    return i === undefined ? null : entries.value[i]
})

/** 標準答案：頻率最高的那一個讀音 */
const answer = computed(() => entry.value?.pinyins[0]?.pinyin ?? '')
/** 其餘讀音，揭示答案時一併列出 */
const others = computed(() => entry.value?.pinyins.slice(1) ?? [])

const labels = computed(() => entries.value.map(e => e.char))
const index = computed(() => indexOf.value.get(s.currentKey.value ?? '') ?? 0)

function focus() {
    nextTick(() => inputEl.value?.focus())
}

/** 全部讀音都算對。頁面上寫的就是「輸入任意一個正確的拼音即可」。 */
const accepted = computed(() => (entry.value?.pinyins ?? []).map(x => x.pinyin.toLowerCase()))

watch(input, val => {
    if (!accepted.value.length) return
    const typed = val.trim().toLowerCase()
    if (!typed) return
    if (accepted.value.includes(typed)) {
        input.value = ''
        s.correct()
        focus()
        return
    }
    // 打夠了最長那個讀音的長度還對不上纔算錯，免得中途每敲一個字母就判一次
    const longest = Math.max(...accepted.value.map(x => x.length))
    if (typed.length >= longest) {
        s.wrong()
        input.value = ''
        focus()
    }
})

watch(() => s.currentKey.value, () => {
    input.value = ''
    focus()
})

async function load() {
    try {
        const res = await fetch('/mabiao-tupa.txt')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const lines = (await res.text()).trim().split('\n')
        const map = new Map<string, TupaEntry>()
        const order: string[] = []
        for (const line of lines) {
            const [char, pinyin, freqStr] = line.split('\t')
            if (!char || !pinyin) continue
            if (!map.has(char)) {
                map.set(char, { char, pinyins: [] })
                order.push(char)
            }
            // 沒寫頻率的當作唯一讀音
            const freq = freqStr?.includes('%') ? parseFloat(freqStr.replace('%', '')) : 100
            map.get(char)!.pinyins.push({ pinyin, freq })
        }
        const out: TupaEntry[] = []
        for (const char of order) {
            const e = map.get(char)!
            e.pinyins.sort((a, b) => b.freq - a.freq)
            out.push(e)
            if (out.length >= p.charCount) break
        }
        entries.value = out
    } catch (err) {
        loadError.value = `中古拼音資料載入失敗：${err}`
    }
}

onMounted(async () => {
    await load()
    loading.value = false
    if (entries.value.length) {
        s.init(entries.value.map(e => e.char))
        focus()
    }
})

const weakest = computed(() => {
    s.stats.value
    return (s.srs.value?.weakest(12) ?? []).map(w => ({ label: w.key, lapses: w.rec.l }))
})
</script>

<template>
    <TrainBoard :s="s" :loading="loading" :error="loadError" unit="字" :items="labels" :index="index"
        :weakest="weakest" @cleared="input = ''" @focus="focus">
        <template v-if="entry">
            <div class="tr-stage">
                <div class="tr-glyph zigen-font" :class="{ 'tr-glyph--wrong': s.missed.value }">{{ entry.char }}</div>
            </div>

            <div class="tr-input-row">
                <input ref="inputEl" v-model="input" class="tr-input" :class="{ 'tr-input--wrong': s.missed.value }"
                    type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
                    placeholder="拼音" aria-label="輸入中古拼音" />
            </div>

            <div class="tr-answer">
                <template v-if="s.revealed.value">
                    <span class="tr-code">{{ answer }}</span>
                    <span v-if="others.length">又讀 {{ others.map(o => o.pinyin).join('、') }}</span>
                </template>
            </div>
        </template>
    </TrainBoard>
</template>
