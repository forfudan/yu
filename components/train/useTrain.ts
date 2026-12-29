/**
 * useTrain.ts — 三個練習組件共用的會話邏輯
 *
 * 組件只管「題面長什麼樣、輸入怎麼比對」，一輪制／長期複習／加練的切換、
 * 計分、計時、記錄都在這裏。
 */

import { ref, shallowRef, computed, onBeforeUnmount } from 'vue'
import { Srs, dailyCap, type DeckKind, type Stats } from './srs'

export type Phase = 'loading' | 'drill' | 'roundDone' | 'dayDone'

const EMPTY: Stats = {
    total: 0, seen: 0, mastered: 0, graduated: 0, pending: 0,
    doneToday: 0, lapsesToday: 0, dueToday: 0, backlog: 0,
    avgIvl: 0, nextDueInDays: null,
}

/** 速度評級。留着，但按作者的意思收小，不佔主視覺。 */
export function speedOf(ms: number): { label: string; pts: number } | null {
    if (ms <= 0) return null
    if (ms < 700) return { label: '極速', pts: 10 }
    if (ms < 1200) return { label: '高速', pts: 8 }
    if (ms < 2000) return { label: '快', pts: 6 }
    if (ms < 3200) return { label: '穩', pts: 4 }
    return { label: '慢', pts: 2 }
}

function multiplierOf(combo: number): number {
    if (combo >= 100) return 5
    if (combo >= 50) return 4
    if (combo >= 30) return 3
    if (combo >= 20) return 2.5
    if (combo >= 10) return 2
    if (combo >= 5) return 1.5
    return 1
}

export function useTrain(opts: { deckId: string; kind: DeckKind; legacyKey?: string }) {
    const srs = shallowRef<Srs | null>(null)
    const phase = ref<Phase>('loading')
    const currentKey = ref<string | null>(null)
    /** 答案是否已揭示（第一次見到這題，或按了 Esc） */
    const revealed = ref(false)
    /** 本題是否已經打錯過 */
    const missed = ref(false)
    /** 本題打錯的次數，只用來顯示 */
    const wrongCount = ref(0)
    /** 是否在加練 */
    const extra = ref(false)
    /** 加練裏這一題算不算真複習（上限之外仍到期的題算） */
    const extraCounts = ref(false)
    const stats = ref<Stats>(EMPTY)
    const ephemeral = ref(false)
    const migrated = ref(false)

    const score = ref(0)
    const combo = ref(0)
    const bestCombo = ref(0)
    const speed = ref<{ label: string; pts: number } | null>(null)
    const multiplier = computed(() => multiplierOf(combo.value))

    let startedAt = 0
    let order: string[] = []

    // Srs 是普通對象，改了自己的模式與輪次不會觸發更新；每次切換都會換掉 stats，借它當依賴。
    const mode = computed(() => (stats.value, srs.value?.mode ?? 'sprint'))
    const round = computed(() => (stats.value, srs.value?.round ?? 1))
    const cap = computed(() => dailyCap(order.length))

    function refresh() {
        if (srs.value) stats.value = srs.value.stats()
    }

    /** 組件拿到牌組之後調用一次。order 是當前展示順序下的內容鍵。 */
    function init(keys: string[]) {
        order = keys
        const s = new Srs(opts.deckId, opts.kind)
        s.setDeck(keys)
        if (opts.legacyKey) migrated.value = s.migrateFrom(opts.legacyKey)
        srs.value = s
        ephemeral.value = s.ephemeral
        refresh()
        advance()
    }

    /** 牌組順序變了（字頻序／字典序切換）。記錄按內容走，所以只要換順序。 */
    function reorder(keys: string[]) {
        order = keys
        srs.value?.setDeck(keys)
        refresh()
    }

    function resetQuestion(key: string | null) {
        currentKey.value = key
        missed.value = false
        wrongCount.value = 0
        revealed.value = key !== null && (srs.value?.isNew(key) ?? false)
        startedAt = Date.now()
    }

    function advance() {
        const s = srs.value
        if (!s) return
        if (extra.value) {
            const nx = s.nextExtra()
            if (!nx) {
                extra.value = false
                phase.value = 'dayDone'
                resetQuestion(null)
                return
            }
            extraCounts.value = nx.counts
            phase.value = 'drill'
            resetQuestion(nx.key)
            return
        }
        const k = s.next()
        if (k === null) {
            phase.value = s.mode === 'sprint' ? 'roundDone' : 'dayDone'
            resetQuestion(null)
            refresh()
            return
        }
        phase.value = 'drill'
        resetQuestion(k)
    }

    /** 本題最終答對。評級由「有沒有錯過、有沒有揭示過答案、用了多久」推出。 */
    function correct() {
        const s = srs.value
        const k = currentKey.value
        if (!s || !k) return
        const ms = Date.now() - startedAt
        const g = Srs.grade({ wrong: missed.value, revealed: revealed.value, ms })

        if (missed.value) {
            combo.value = 0
            speed.value = null
        } else {
            combo.value++
            bestCombo.value = Math.max(bestCombo.value, combo.value)
            const sp = speedOf(ms)
            speed.value = sp
            if (sp) score.value += Math.floor(sp.pts * multiplierOf(combo.value))
        }

        if (extra.value && !extraCounts.value) s.answerExtra(k, g)
        else s.answer(k, g)

        refresh()
        advance()
    }

    /** 本題打錯了一次。不換題，揭示答案讓人重打。 */
    function wrong() {
        if (!currentKey.value) return
        missed.value = true
        wrongCount.value++
        revealed.value = true
        combo.value = 0
        speed.value = null
    }

    /** 主動看答案（Esc）。算進評級，所以不是白看的。 */
    function reveal() {
        revealed.value = true
    }

    // ── 模式切換 ──

    function startNewRound() {
        srs.value?.startNewRound()
        extra.value = false
        score.value = 0
        combo.value = 0
        bestCombo.value = 0
        refresh()
        advance()
    }

    function enterReview() {
        srs.value?.enterReview()
        extra.value = false
        refresh()
        advance()
    }

    function backToSprint() {
        srs.value?.backToSprint()
        extra.value = false
        refresh()
        advance()
    }

    function startExtra() {
        extra.value = true
        advance()
    }

    function stopExtra() {
        extra.value = false
        phase.value = 'dayDone'
        resetQuestion(null)
        refresh()
    }

    function reset() {
        srs.value?.reset()
        extra.value = false
        score.value = 0
        combo.value = 0
        bestCombo.value = 0
        refresh()
        advance()
    }

    onBeforeUnmount(() => srs.value?.dispose())

    return {
        srs, phase, currentKey, revealed, missed, wrongCount, extra, extraCounts,
        stats, ephemeral, migrated, score, combo, bestCombo, speed, multiplier,
        mode, round, cap,
        init, reorder, advance, correct, wrong, reveal,
        startNewRound, enterReview, backToSprint, startExtra, stopExtra, reset, refresh,
    }
}

export type TrainSession = ReturnType<typeof useTrain>
