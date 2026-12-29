<!--
  ZigenTrain.vue — 字根練習

  同碼的字根歸為一組同時出；字根表帶 julei 欄時改按聚類分組，每個字根一個輸入框。
  排期／計分／模式切換在 useTrain + srs.ts。

  舊版的一個真缺陷：記錄按數組下標存，而「字頻序」會重排整個數組，
  切一次順序，每一條記錄就指到了另一個字根組上（還要靠 location.reload 收場）。
  現在記錄按內容索引，切順序只是換個出題次序，記錄原樣不動，也不用刷新頁面。
-->

<script setup lang="ts">
import { shallowRef, ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { fetchChaifenOptimized, fetchZigen, find8relativeChars, ChaifenMap } from './share'
import { useTrain } from './useTrain'
import TrainBoard from './TrainBoard.vue'
import SegmentedInput from './SegmentedInput.vue'

interface ZigenItem {
    font: string
    ma: string
    pinyin?: string
    code: string
}

interface ZigenGroup {
    /** 內容鍵，記錄按它索引，排序怎麼換都不變 */
    uid: string
    key: string
    julei?: string
    isJulei: boolean
    code: string
    zigens: ZigenItem[]
}

const p = defineProps<{
    name: string
    zigenUrl: string
    range?: [start: number, end: number]
    mode: 'A' | 'a' | 'both'
    rule?: string
    chaifenUrl?: string
}>()

const range = p.range
/** 頁面多半寫成 :range="[0,]"，那在 JS 裏就是 [0]，第二項是 undefined。 */
const hasRange = Array.isArray(range) && typeof range[0] === 'number' && typeof range[1] === 'number'
const deckId = `${p.name}_zigen_${p.mode}${hasRange ? `_${range![0]}_${range![1]}` : ''}`
/**
 * 舊版的存儲鍵。它對 [0,] 這種寫法拼出來的是 `_0_undefined`，這裏照抄，
 * 不然遷移讀不到。字根練習每一頁的方案名互不相同，接過來是安全的。
 */
const legacyKey = `${p.name}_zigen_grouped${range ? `_${range[0]}_${range[1]}` : ''}`

const sortKey = `zigen_sort_order_${p.name}`
const byFrequency = ref(false)
const original = shallowRef<ZigenGroup[]>([])
const groups = shallowRef<ZigenGroup[]>([])
const chaifenMap = shallowRef<ChaifenMap>()
const loading = ref(true)

const s = useTrain({ deckId, kind: 'zigen', legacyKey })

const inputs = ref<string[]>([])
const slotRefs = ref<any[]>([])
/** 打錯的那一格。輸入會立刻清空，所以錯在哪要單獨記着，直到打對。 */
const wrongSlot = ref(-1)

const width = ref(typeof window !== 'undefined' ? window.innerWidth : 1024)
const onResize = () => (width.value = window.innerWidth)

// ───────────────────────── 分組 ─────────────────────────

const getCode = (ma: string) =>
    p.mode === 'A' ? ma[0] : p.mode === 'a' ? ma[1] : ma

function item(z: { font: string; ma: string; pinyin?: string }, code: string): ZigenItem {
    return { font: z.font, ma: z.ma, pinyin: z.pinyin, code }
}

/** 內容鍵：分組鍵 ＋ 組內字根。同一個編碼在表裏不連續出現時會分成兩組，靠字根區分。 */
function uidOf(key: string, zigens: ZigenItem[]) {
    return `${key}:${zigens.map(z => z.font).join('')}`
}

/** 同碼模式：連續且編碼相同的字根歸為一組 */
function buildCodeGroups(values: Array<{ font: string; ma: string; pinyin?: string }>): ZigenGroup[] {
    const out: ZigenGroup[] = []
    for (const cur of values) {
        const code = getCode(cur.ma)?.toLowerCase()
        if (!code) continue
        const last = out[out.length - 1]
        if (last && !last.isJulei && last.code === code) last.zigens.push(item(cur, code))
        else out.push({ uid: '', key: code, isJulei: false, code, zigens: [item(cur, code)] })
    }
    for (const g of out) g.uid = uidOf(g.key, g.zigens)
    return out
}

/** 聚類模式：julei 值與大碼都相同的字根歸為一組 */
function buildJuleiGroups(values: Array<{ font: string; ma: string; pinyin?: string; julei?: string }>): ZigenGroup[] {
    const order: string[] = []
    const map = new Map<string, { julei: string; items: ZigenItem[] }>()
    for (const cur of values) {
        const code = getCode(cur.ma)?.toLowerCase()
        if (!code) continue
        const julei = (cur.julei || '').trim() || '未分類'
        const first = ((cur.ma || '').trim()[0] || '').toLowerCase()
        const key = `${first}\u0000${julei}`
        if (!map.has(key)) { map.set(key, { julei, items: [] }); order.push(key) }
        map.get(key)!.items.push(item(cur, code))
    }
    return order.map(key => {
        const g = map.get(key)!
        return { uid: uidOf(key, g.items), key, julei: g.julei, isJulei: true, code: '', zigens: g.items }
    })
}

// 高頻字根排前面、低頻排最後，中間維持原序
const HIGH = ['口', '一', '月', '丶', '日', '人', '亻', '扌', '白', '土', '丷', '二', '又', '丿', '宀', '木', '尚', '辶', '小', '冖', '厶', '心', '氵', '八', '女', '大', '艹', '𠂇', '匕', '寸', '也', '乙', '戈', '目', '讠', '不', '龰', '阝', '竹', '了', '十', '夂', '王', '刂', '儿', '力', '凵', '冂', '子', '斤', '火', '米', '丁', '彐', '纟', '文', '立', '士', '夕', '乂', '门', '卜', '自', '尤', '彳', '羊', '止', '禾', '贝', '尸', '工', '乚', '上', '囗', '至', '手', '𬺰', '艮', '车', '石', '田', '己', '几', '牛', '见', '走', '甲', '且', '彡', '犬', '巾', '西', '方', '刀', '殳', '七', '弓', '巴', '矢', '示']
const LOW = ['鳥', '烏', '魚', '馬', '風', '來', '車', '長', '門', '鬥', '齒', '飛', '見', '貝', '鹵', '僉', '咼']

function priority(g: ZigenGroup): number {
    for (const z of g.zigens) {
        const i = HIGH.indexOf(z.font)
        if (i !== -1) return i
    }
    for (const z of g.zigens) {
        const i = LOW.indexOf(z.font)
        if (i !== -1) return 10000 + i
    }
    return 5000
}

function applySort() {
    groups.value = byFrequency.value
        ? [...original.value].sort((a, b) => priority(a) - priority(b))
        : [...original.value]
}

/** 切換排序。記錄按內容走，所以不必刷新頁面，當前這一題也不會換掉。 */
function toggleSort() {
    byFrequency.value = !byFrequency.value
    try { localStorage.setItem(sortKey, JSON.stringify(byFrequency.value)) } catch { /* 存不了就只在本次生效 */ }
    applySort()
    s.reorder(groups.value.map(g => g.uid))
}

// ───────────────────────── 當前題 ─────────────────────────

const indexOf = computed(() => new Map(groups.value.map((g, i) => [g.uid, i])))
const group = computed<ZigenGroup | null>(() => {
    const k = s.currentKey.value
    if (!k) return null
    const i = indexOf.value.get(k)
    return i === undefined ? null : groups.value[i]
})

const isJulei = computed(() => group.value?.isJulei ?? false)

/** 各輸入框對應的目標編碼 */
const codes = computed<string[]>(() => {
    const g = group.value
    if (!g) return []
    return g.isJulei ? g.zigens.map(z => z.code.toLowerCase()) : [g.code.toLowerCase()]
})

const slotStatus = computed<Array<'idle' | 'correct' | 'wrong'>>(() =>
    codes.value.map((code, i) => {
        const v = (inputs.value[i] || '').toLowerCase()
        if (v === code) return 'correct'
        return i === wrongSlot.value ? 'wrong' : 'idle'
    })
)

const labels = computed(() => groups.value.map(g => g.zigens.map(z => z.font).join('')))
const index = computed(() => indexOf.value.get(s.currentKey.value ?? '') ?? 0)

/** 字根多的時候字號要降下來，用 CSS 變量驅動，不在模板裏拼 class */
const rootCount = computed(() => Math.max(group.value?.zigens.length ?? 1, 3))
/** 字根太多時不顯示例字，否則每格太寬會換行 */
const showSamples = computed(() => (group.value?.zigens.length ?? 1) <= (width.value < 768 ? 4 : 6))

function samplesFor(zigen: string): string {
    if (!chaifenMap.value) return ''
    const max = width.value < 768 ? 2 : width.value < 1024 ? 3 : 4
    return find8relativeChars(zigen, chaifenMap.value).slice(0, max)
}

const pinyinList = computed(() =>
    (group.value?.zigens ?? [])
        .filter(z => z.font?.trim() && z.pinyin?.trim() && z.pinyin !== 'Ø')
        .map(z => ({ font: z.font, pinyin: z.pinyin! }))
)

const weakest = computed(() => {
    s.stats.value
    const byUid = new Map(groups.value.map(g => [g.uid, g]))
    return (s.srs.value?.weakest(12) ?? []).map(w => ({
        label: byUid.get(w.key)?.zigens.map(z => z.font).join('') ?? w.key,
        lapses: w.rec.l,
    }))
})

// ───────────────────────── 輸入 ─────────────────────────

function setSlot(el: any, i: number) {
    if (el) slotRefs.value[i] = el
}

function focusSlot(i = 0) {
    nextTick(() => slotRefs.value[i]?.focus?.())
}

/** 回到第一個還沒打對的輸入處 */
function refocus() {
    focusSlot(Math.max(0, slotStatus.value.findIndex(x => x !== 'correct')))
}

function resetSlots() {
    inputs.value = codes.value.map(() => '')
    wrongSlot.value = -1
    focusSlot(0)
}

// 換題時重建輸入格。格數跟着字根數走，不重建的話，從兩個字根的題換到四個字根的題，
// 後兩格綁到的是空檔。
watch(() => s.currentKey.value, () => resetSlots())

function onSlotComplete(i: number) {
    const code = codes.value[i]
    const v = (inputs.value[i] || '').toLowerCase()
    if (v === code) {
        if (wrongSlot.value === i) wrongSlot.value = -1
        if (slotStatus.value.every(x => x === 'correct')) {
            s.correct()
            resetSlots()
        } else {
            const next = codes.value.findIndex((c, j) => j > i && (inputs.value[j] || '').toLowerCase() !== c)
            if (next !== -1) focusSlot(next)
        }
    } else {
        s.wrong()
        wrongSlot.value = i
        inputs.value[i] = ''
        focusSlot(i)
    }
}

// ───────────────────────── 裝載 ─────────────────────────

onMounted(async () => {
    try {
        const saved = localStorage.getItem(sortKey)
        if (saved !== null) byFrequency.value = JSON.parse(saved)
    } catch { /* 讀不到就用字典序 */ }

    if (typeof window !== 'undefined') window.addEventListener('resize', onResize)

    const base = ['joy', 'light', 'star', 'ming', 'wafel', 'ling']
    const chaifenUrl = p.chaifenUrl ?? (base.includes(p.name) ? '/chaifen.json' : `/chaifen-${p.name}.json`)
    chaifenMap.value = await fetchChaifenOptimized(chaifenUrl)

    const zigenMap = await fetchZigen(p.zigenUrl)
    let values = [...zigenMap.values()]
    if (range) values = values.slice(range[0], range[1])

    const hasJulei = values.some((z: any) => (z.julei || '').trim() !== '')
    original.value = hasJulei ? buildJuleiGroups(values as any) : buildCodeGroups(values)
    applySort()

    loading.value = false
    s.init(groups.value.map(g => g.uid))
    resetSlots()
})

onBeforeUnmount(() => {
    if (typeof window !== 'undefined') window.removeEventListener('resize', onResize)
})
</script>

<template>
    <TrainBoard :s="s" :loading="loading" unit="字根組" :items="labels" :index="index" :tuo="pinyinList"
        :weakest="weakest" sortable :by-frequency="byFrequency" @toggle-sort="toggleSort" @cleared="resetSlots"
        @focus="refocus">
        <template v-if="group">
            <div v-if="isJulei && group.julei !== '未分類'" class="tr-julei">{{ group.julei }}</div>

            <div class="tr-stage" :style="{ '--n': rootCount }">
                <div class="tr-roots">
                    <div v-for="(z, i) in group.zigens" :key="z.font + i" class="tr-root">
                        <div class="tr-root__glyph zigen-font"
                            :class="{ 'tr-root__glyph--wrong': slotStatus[isJulei ? i : 0] === 'wrong' }">{{ z.font }}</div>
                        <div v-if="showSamples" class="tr-root__sample zigen-font">{{ samplesFor(z.font) }}</div>
                        <SegmentedInput v-if="isJulei" :ref="el => setSlot(el, i)" :length="z.code.length"
                            v-model="inputs[i]" :status="slotStatus[i]" :hint="s.revealed.value ? z.code : ''"
                            @complete="onSlotComplete(i)" @prev="i > 0 && slotRefs[i - 1]?.focus?.()" />
                    </div>
                </div>
            </div>

            <div v-if="!isJulei" class="tr-input-row">
                <SegmentedInput :ref="el => setSlot(el, 0)" :length="group.code.length" v-model="inputs[0]"
                    :status="slotStatus[0]" :hint="s.revealed.value ? group.code : ''" large
                    @complete="onSlotComplete(0)" />
            </div>
        </template>
    </TrainBoard>
</template>
