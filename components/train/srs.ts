/**
 * srs.ts — 練習調度器
 *
 * 字根、單字、中古拼音三個練習共用。
 *
 * 兩種模式：
 *   sprint  一輪制。按順序過一遍牌組，每題連對 GRAD_STEPS 次算過關，全部過關即結束。
 *   review  長期複習。以「天」為單位的間隔重複，沒有終點。
 *
 * 與舊調度器的三處實質差別：
 *   1. 記錄按內容索引（字根組的 key、漢字本身），不按數組下標。字頻序一切換，
 *      舊調度器的每一條記錄就指向了另一個字根組。
 *   2. 有真實時鐘。舊調度器只有一個「答題計數器」，隔兩天打開和多答兩題在存儲裏
 *      完全一樣，所以「過兩天來複習」根本表達不出來。
 *   3. 沒有終止態。舊調度器連對三次即 nextReviewAt = MAX_SAFE_INTEGER，此後永不再現。
 *
 * 算法取 SM-2 的 Anki 方言（學習步 → 畢業間隔 → 間隔 × ease → 失誤進重學），
 * 不取 FSRS：FSRS 的十七個參數要有複習日誌去擬合才有意義，而這裏沒有服務端，
 * 擬合不了，只會拿到 FSRS 的複雜度和 SM-2 的準確度。
 */

/** 牌組類別，決定參數組。 */
export type DeckKind = 'zigen' | 'char'

/** 0 新 / 1 學習 / 2 複習 / 3 重學 */
export type Queue = 0 | 1 | 2 | 3

/** 評級。由答題過程推出，使用者看不到也按不到。 */
export type Grade = 'again' | 'hard' | 'good' | 'easy'

export type Mode = 'sprint' | 'review'

/** 一題的狀態。字段名取單字母，這整個對象每答一題寫一次 localStorage。 */
export interface Rec {
    /** reps：累計練習次數（對錯都算） */
    r: number
    /** lapses：累計答錯次數 */
    l: number
    /** 當前連對次數 */
    c: number
    /** 當前間隔（天） */
    i: number
    /** ease × 100，鉗在 EASE_MIN..EASE_MAX */
    e: number
    /** 到期日（本地日序號） */
    d: number
    /** 隊列 */
    q: Queue
    /** 到期答題數（僅 q ∈ {1,3} 有意義） */
    a: number
    /** 最近一次練習的日序號 */
    s: number
}

interface DeckState {
    v: 2
    mode: Mode
    /** 全局答題計數器，學習步以它為單位 */
    counter: number
    /** sprint 模式下新題遊標 */
    newCursor: number
    /** 上次活動的日序號 */
    lastDay: number
    /** 今日額度 */
    today: { day: number; done: number; lapses: number; fresh: number }
    /** 已經打過幾輪 */
    round: number
    recs: Record<string, Rec>
}

/** 一組參數。字根要成為反射，單字的編碼可以由字根推出來，兩者該不同。 */
interface Params {
    /** 學習步，單位是「答題數」 */
    steps: number[]
    /** 畢業間隔（天） */
    grad: number
    /** 起始 ease × 100 */
    ease0: number
    /** 間隔上限（天） */
    maxIvl: number
    /** 多少次答錯算頑固題 */
    leech: number
}

const P: Record<DeckKind, Params> = {
    // 字根要打成反射，所以早期密集重複；間隔上限兩個月——一個生疏的字根會污染幾百個字。
    zigen: { steps: [1, 4, 10], grad: 1, ease0: 250, maxIvl: 60, leech: 6 },
    // 單字的編碼由字根推得，有腳手架，所以起始 ease 高一點、間隔上限放寬；
    // 一個生疏的字只污染它自己。學習步仍是三步，一輪制的手感和舊調度器一樣。
    char: { steps: [1, 5, 12], grad: 2, ease0: 270, maxIvl: 180, leech: 10 },
}

const EASE_MIN = 130
const EASE_MAX = 350
const EASE_HARD = -15
const EASE_EASY = +15
const EASE_LAPSE = -20
/** 失誤後的新間隔係數。Anki 預設是 0，這裏給 0.5：這些題重新推導的成本很低。 */
const LAPSE_MULT = 0.5
/** 嚴重逾期時的減記。Anki 給的是逾期加成；對肌肉記憶類的練習，長時間不碰是真的衰退。 */
const OVERDUE_HAIRCUT = 0.6
/** 間隔 ≥ 此值算「已掌握」 */
export const MASTERED_IVL = 21
/** 頑固題的間隔硬上限（天） */
const LEECH_IVL = 7
/** 久未練習的門檻（天）：超過就做一次回歸處理 */
const REENTRY_GAP = 90

const DAY_MS = 86400000

/** 本地日序號。用本地午夜切日，所以夏令時與旅行最多只差一天。 */
export function dayIndex(t: number = Date.now()): number {
    return Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / DAY_MS)
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

function freshRec(day: number, ease0: number): Rec {
    return { r: 0, l: 0, c: 0, i: 0, e: ease0, d: day, q: 0, a: 0, s: 0 }
}

/** 今日題量上限。牌組越大上限越高，但穩態下永遠碰不到它，只在補積壓時起作用。 */
export function dailyCap(deckSize: number): number {
    return clamp(Math.round(deckSize / 20), 20, 60)
}

/** 今日新題上限。 */
function newCap(cap: number): number {
    return Math.max(5, Math.round(cap / 2))
}

export interface Stats {
    /** 牌組總題數 */
    total: number
    /** 練過的題數 */
    seen: number
    /** 間隔 ≥ MASTERED_IVL 的題數 */
    mastered: number
    /** 今日已答 */
    doneToday: number
    /** 今日答錯 */
    lapsesToday: number
    /** 今日還欠多少（已扣掉上限） */
    dueToday: number
    /** 今日上限之外還積壓多少 */
    backlog: number
    /** 平均間隔（天），只算已進複習隊列的 */
    avgIvl: number
    /** 距下一批到期還有幾天；沒有下一批時為 null */
    nextDueInDays: number | null
    /** sprint 模式下的過關題數 */
    graduated: number
    /** 長期複習裏還沒放進循環的題數 */
    pending: number
}

export class Srs {
    private key: string
    private kind: DeckKind
    private p: Params
    private st: DeckState
    /** 當前牌組的 key 順序，由組件在每次裝載時給出 */
    private order: string[] = []
    private orderIdx: Map<string, number> = new Map()
    private lastServed: string | null = null
    /** 加練模式下已服務過的 key，避免一輪裏重複 */
    private extraSeen: Set<string> = new Set()
    private dirty = false
    private flushTimer: ReturnType<typeof setTimeout> | null = null

    /** 存儲不可用時為 true，此時一切只在內存裏。 */
    readonly ephemeral: boolean

    private onHide = () => this.flush()

    constructor(deckId: string, kind: DeckKind) {
        this.key = `yu_srs_v2_${deckId}`
        this.kind = kind
        this.p = P[kind]
        const loaded = this.load()
        this.st = loaded.state
        this.ephemeral = loaded.ephemeral
        // 寫是攢着的，所以關頁、切後臺都要把攢下的吐出去，
        // 不能指望組件記得調 flush()。pagehide 在手機上比 unload 可靠。
        if (typeof window !== 'undefined') {
            window.addEventListener('pagehide', this.onHide)
            document.addEventListener('visibilitychange', this.onHide)
        }
    }

    /** 組件卸載時調用：吐出攢下的寫，並摘掉監聽。 */
    dispose(): void {
        this.flush()
        if (typeof window !== 'undefined') {
            window.removeEventListener('pagehide', this.onHide)
            document.removeEventListener('visibilitychange', this.onHide)
        }
    }

    // ───────────────────────────── 裝載與遷移 ─────────────────────────────

    private load(): { state: DeckState; ephemeral: boolean } {
        const today = dayIndex()
        const blank: DeckState = {
            v: 2, mode: 'sprint', counter: 0, newCursor: 0, lastDay: today,
            today: { day: today, done: 0, lapses: 0, fresh: 0 }, round: 1, recs: {},
        }
        let raw: string | null = null
        try {
            raw = localStorage.getItem(this.key)
        } catch {
            return { state: blank, ephemeral: true }
        }
        if (!raw) return { state: blank, ephemeral: false }
        try {
            const d = JSON.parse(raw) as DeckState
            if (d && d.v === 2 && d.recs) {
                if (!d.today || d.today.day !== today) d.today = { day: today, done: 0, lapses: 0, fresh: 0 }
                if (typeof d.round !== 'number') d.round = 1
                return { state: d, ephemeral: false }
            }
        } catch {
            /* 壞掉的存儲當成沒有，不要讓一條壞記錄擋住整個練習 */
        }
        return { state: blank, ephemeral: false }
    }

    /**
     * 從舊的 advanced_schedule_* 遷移。
     *
     * 舊記錄按下標存，所以要靠調用方給出的 order 把下標翻譯成內容鍵；
     * 條數對不上就整個放棄遷移（寧可從頭來，也不要把記錄接到別的題上）。
     * 舊鍵本身不刪，回滾時還能用。
     */
    migrateFrom(legacyKey: string): boolean {
        // 判準是「這個牌組還沒有任何真實進度」，不是「還沒有記錄」——
        // setDeck 會先給每一題建一條空記錄，按條數判會讓遷移永遠不發生。
        if (this.order.some(k => (this.st.recs[k]?.r ?? 0) > 0)) return false
        let raw: string | null = null
        try {
            raw = localStorage.getItem(`advanced_schedule_${legacyKey}`)
        } catch {
            return false
        }
        if (!raw) return false
        let old: any
        try {
            old = JSON.parse(raw)
        } catch {
            return false
        }
        const entries: Array<[number, any]> = old?.items ?? []
        if (!Array.isArray(entries) || entries.length === 0) return false
        if (typeof old.totalGroups === 'number' && old.totalGroups !== this.order.length) return false

        const today = dayIndex()
        let moved = 0
        for (const [idx, it] of entries) {
            const k = this.order[idx]
            if (k === undefined || !it) continue
            const r = Number(it.totalReviews) || 0
            const rec = freshRec(today, this.p.ease0)
            rec.r = r
            // 舊結構從不記答錯次數，所以 l 只能從 0 開始。加練排序頭一輪因此
            // 只靠「最近一次練」和「練過幾次」，一個週期之後自己就校準了。
            rec.l = 0
            rec.c = clamp(Number(it.consecutiveCorrect) || 0, 0, 3)
            // 舊結構沒有時鐘，lastPracticedAt 是答題數，翻譯不成日期。
            rec.s = r > 0 ? today : 0
            if (it.isCompleted) {
                // 連對三次 ≈ 剛畢業。給明天一次輕的複習，不要今天砌一堵牆。
                rec.q = 2
                rec.i = this.p.grad
                rec.d = today + this.p.grad
            } else if (r > 0) {
                rec.q = 1
                rec.a = 0
            }
            this.st.recs[k] = rec
            moved++
        }
        if (moved === 0) return false
        this.st.counter = Number(old.practiceCounter) || 0
        this.st.newCursor = clamp(Number(old.currentLearningIndex) || 0, 0, this.order.length)
        this.st.lastDay = today
        this.save()
        return true
    }

    // ───────────────────────────── 生命週期 ─────────────────────────────

    /**
     * 每次裝載牌組時調用。order 是當前展示順序下的內容鍵列表。
     * 順序可以變（字頻序／字典序），記錄跟着內容走，不跟着下標走。
     */
    setDeck(order: string[]): void {
        this.order = order
        this.orderIdx = new Map(order.map((k, i) => [k, i]))
        const today = dayIndex()
        for (const k of order) {
            if (!this.st.recs[k]) this.st.recs[k] = freshRec(today, this.p.ease0)
        }
        this.rollover(today)
        this.save()
    }

    /** 跨日處理。每天第一次打開時跑一次。 */
    private rollover(today: number): void {
        const gap = today - this.st.lastDay

        // 系統時鐘被往回調了：信存儲，不做任何批量處理。
        if (gap < 0) {
            this.st.lastDay = today
            this.st.today = { day: today, done: 0, lapses: 0, fresh: 0 }
            return
        }
        if (this.st.today.day !== today) this.st.today = { day: today, done: 0, lapses: 0, fresh: 0 }
        if (gap === 0) return

        // 昨天沒做完的學習／重學題，今天一開始就算到期。
        for (const rec of Object.values(this.st.recs)) {
            if (rec.q === 1 || rec.q === 3) {
                rec.a = this.st.counter
                rec.c = 0
            }
        }

        // 久未練習：真的忘了，不要假裝還記得九十天的間隔。
        // 注意一條都不退回 q = 0 —— 「新」的意思是從沒見過，
        // 而對一個六月份就會了的字根重新揭示答案是不對的。
        if (gap > REENTRY_GAP) {
            for (const rec of Object.values(this.st.recs)) {
                if (rec.q !== 2) continue
                rec.i = rec.i >= MASTERED_IVL ? Math.min(rec.i, 10) : 1
                rec.d = today
                rec.c = 0
            }
        }
        this.st.lastDay = today
    }

    // ───────────────────────────── 記分 ─────────────────────────────

    /**
     * 由答題過程推出評級。這個練習只有「打對」和「打錯」兩種信號，
     * 不要給它加四個自評按鈕 —— 把編碼打出來本身就是答案。
     */
    static grade(opts: { wrong: boolean; revealed: boolean; ms: number }): Grade {
        if (opts.wrong) return 'again'
        if (opts.revealed || opts.ms > 4000) return 'hard'
        if (opts.ms < 1200) return 'easy'
        return 'good'
    }

    answer(k: string, g: Grade): void {
        const rec = this.st.recs[k]
        if (!rec) return
        const today = dayIndex()
        const wasNew = rec.q === 0
        this.st.counter++
        this.st.today.done++
        if (wasNew) this.st.today.fresh++
        rec.r++
        rec.s = today

        if (g === 'again') {
            rec.l++
            rec.c = 0
            this.st.today.lapses++
            if (rec.q === 0 || rec.q === 1) {
                rec.q = 1
                rec.a = this.st.counter + this.p.steps[0]
            } else {
                // 間隔先不動，等重學步過了再算。
                rec.q = 3
                rec.e = clamp(rec.e + EASE_LAPSE, EASE_MIN, EASE_MAX)
                rec.a = this.st.counter + 1
            }
            this.markDirty()
            return
        }

        rec.c++
        if (rec.q === 0 || rec.q === 1) {
            if (wasNew && rec.r > 1 && this.st.mode === 'review') {
                // 長期複習放出一條一輪制早就打過的題。它不是生題，
                // 不必再走一遍學習步，直接回複習隊列。
                rec.q = 2
                rec.i = rec.i > 0 ? rec.i : this.p.grad
                rec.d = today + rec.i
            } else if (rec.c < this.p.steps.length) {
                rec.q = 1
                rec.a = this.st.counter + this.p.steps[rec.c]
            } else {
                rec.q = 2
                rec.i = this.p.grad
                rec.d = today + rec.i
            }
        } else if (rec.q === 3) {
            rec.q = 2
            rec.i = Math.max(1, Math.round(rec.i * LAPSE_MULT))
            rec.d = today + rec.i
        } else {
            if (g === 'hard') rec.e = clamp(rec.e + EASE_HARD, EASE_MIN, EASE_MAX)
            if (g === 'easy') rec.e = clamp(rec.e + EASE_EASY, EASE_MIN, EASE_MAX)
            const base = rec.i || this.p.grad
            const mult = g === 'hard' ? 1.2 : rec.e / 100
            const bonus = g === 'easy' ? 1.15 : 1
            // ±5% 的抖動，免得兩百題同一天畢業、以後就永遠同一天到期。
            const fuzz = 0.95 + Math.random() * 0.1
            let next = base * mult * bonus * fuzz
            // 只在真的擱了很久時減記。隊列排不過來造成的幾天逾期不算 ——
            // 拿它來砍間隔會讓間隔再也長不起來，積壓就永遠清不掉。
            if (today - rec.d > Math.max(3 * base, 21)) next *= OVERDUE_HAIRCUT
            rec.i = clamp(Math.round(next), base + 1, this.p.maxIvl)
            if (rec.l >= this.p.leech) rec.i = Math.min(rec.i, LEECH_IVL)
            rec.d = today + rec.i
        }
        this.markDirty()
    }

    /** 加練裏答對一題：只記錄，不改排期。不然刷題就能把間隔刷上去。 */
    answerExtra(k: string, g: Grade): void {
        const rec = this.st.recs[k]
        if (!rec) return
        if (g === 'again') {
            // 忘了就是忘了，在哪個模式下都算。
            this.answer(k, g)
            return
        }
        this.st.counter++
        this.st.today.done++
        rec.r++
        rec.s = dayIndex()
        this.markDirty()
    }

    // ───────────────────────────── 選題 ─────────────────────────────

    private isDue(rec: Rec, today: number): boolean {
        if (rec.q === 2) return rec.d <= today
        if (rec.q === 1 || rec.q === 3) return this.st.counter >= rec.a
        return false
    }

    /** 全部到期的題，按優先級排好。 */
    private dueList(today: number): string[] {
        const out: Array<{ k: string; rec: Rec }> = []
        for (const k of this.order) {
            const rec = this.st.recs[k]
            if (rec && rec.q !== 0 && this.isDue(rec, today)) out.push({ k, rec })
        }
        out.sort((x, y) => {
            // 剛答錯的先回來
            const px = x.rec.q === 3 ? 0 : x.rec.q === 1 ? 1 : 2
            const py = y.rec.q === 3 ? 0 : y.rec.q === 1 ? 1 : 2
            if (px !== py) return px - py
            // 相對逾期：一條兩天的題逾期三天，比一條六十天的題逾期三天要急
            const ox = (today - x.rec.d + 1) / Math.max(x.rec.i, 1)
            const oy = (today - y.rec.d + 1) / Math.max(y.rec.i, 1)
            if (ox !== oy) return oy - ox
            if (x.rec.l !== y.rec.l) return y.rec.l - x.rec.l
            if (x.rec.s !== y.rec.s) return x.rec.s - y.rec.s
            return x.k < y.k ? -1 : 1
        })
        return out.map(o => o.k)
    }

    /**
     * 加練排序。使用者說的三個信號都在這裏：錯題次數、最近一次練是什麼時候、練了多少次。
     */
    private weakness(rec: Rec, today: number): number {
        return (
            // 錯得多的優先。取對數，免得錯十二次比錯一次重十二倍。
            3 * Math.log2(1 + rec.l) +
            // 最近一次練有多久了，按「本該撐多久」折算。
            // 一條兩天間隔的題三天沒碰是餓着的；同一條九十天間隔的題三天沒碰不算。
            2 * (today - rec.s) / (rec.i + 1) -
            // 練得多的往後沉
            1 * Math.log2(1 + rec.r) +
            // ease 本來就在，順手當個難度項
            (250 - rec.e) / 100
        )
    }

    /** 下一題。null 表示這個模式下沒有題了（sprint 走完，或今日複習做完）。 */
    next(): string | null {
        const today = dayIndex()
        const cap = dailyCap(this.order.length)

        if (this.st.mode === 'sprint') {
            const due = this.dueList(today).filter(k => k !== this.lastServed)
            if (due.length) return (this.lastServed = due[0])
            while (this.st.newCursor < this.order.length) {
                const k = this.order[this.st.newCursor++]
                const rec = this.st.recs[k]
                if (rec && rec.q !== 2) return (this.lastServed = k)
            }
            // 遊標走完了，再撿一遍漏網的
            const left = this.order.filter(k => this.st.recs[k]?.q !== 2)
            if (left.length) return (this.lastServed = left[0])
            this.lastServed = null
            return null
        }

        // review 模式
        if (this.st.today.done >= cap) {
            this.lastServed = null
            return null
        }
        const due = this.dueList(today)
        // 新題按日放量。這是整個模型能不能成立的關鍵：五百條題不可能同時以
        // 兩天的間隔維持（那是每天兩百五十題），只能一批一批放進來，等前面的
        // 間隔長起來，後面的纔放得下。手上有積壓時一條都不放。
        if (newCap(cap) - this.st.today.fresh > 0 && due.length <= cap) {
            for (const k of this.order) {
                if (this.st.recs[k]?.q === 0) {
                    due.push(k)
                    break
                }
            }
        }
        const pick = due.find(k => k !== this.lastServed) ?? due[0]
        if (pick === undefined) {
            this.lastServed = null
            return null
        }
        return (this.lastServed = pick)
    }

    /**
     * 加練的下一題。
     *
     * 先把今日上限之外還到期的題發完 —— 那些是真的複習，照常改排期（第二個返回值為 true）；
     * 都發完了再按弱項順序發沒到期的題，那些只記錄不改排期。
     */
    nextExtra(): { key: string; counts: boolean } | null {
        const today = dayIndex()
        const due = this.dueList(today).filter(k => k !== this.lastServed)
        if (due.length) {
            this.lastServed = due[0]
            return { key: due[0], counts: true }
        }
        const pool = this.order
            .filter(k => {
                const rec = this.st.recs[k]
                return rec && rec.r > 0 && k !== this.lastServed && !this.extraSeen.has(k)
            })
            .sort((x, y) => this.weakness(this.st.recs[y], today) - this.weakness(this.st.recs[x], today))
        if (!pool.length) {
            // 一圈發完了就重新開始，加練是沒有終點的
            this.extraSeen.clear()
            const again = this.order.filter(k => this.st.recs[k]?.r > 0 && k !== this.lastServed)
            if (!again.length) return null
            this.lastServed = again[0]
            return { key: again[0], counts: false }
        }
        this.extraSeen.add(pool[0])
        this.lastServed = pool[0]
        return { key: pool[0], counts: false }
    }

    /** 第一次見到這一題，組件據此決定要不要直接揭示答案。 */
    isNew(k: string): boolean {
        return (this.st.recs[k]?.r ?? 0) === 0
    }

    /** sprint 模式下整個牌組是否走完。review 模式永遠是 false。 */
    isRoundComplete(): boolean {
        if (this.st.mode !== 'sprint') return false
        if (this.order.length === 0) return false
        return this.order.every(k => this.st.recs[k]?.q === 2)
    }

    get mode(): Mode {
        return this.st.mode
    }

    get round(): number {
        return this.st.round
    }

    // ───────────────────────────── 模式切換 ─────────────────────────────

    /**
     * 再來一輪。鍵盤上的感覺和現在一樣：按順序過一遍，連對幾次算過關。
     * 但 r / l / i / e / s 這些一輩子的記錄留着 —— 打過幾輪之後再選長期複習，
     * 不該從零開始。真要清空另有「清除進度」。
     */
    startNewRound(): void {
        this.st.mode = 'sprint'
        this.st.round++
        this.st.newCursor = 0
        this.extraSeen.clear()
        this.lastServed = null
        for (const k of this.order) {
            const rec = this.st.recs[k]
            if (!rec) continue
            rec.c = 0
            rec.q = rec.r > 0 ? 1 : 0
            rec.a = this.st.counter + (this.orderIdx.get(k) ?? 0)
        }
        this.save()
    }

    /**
     * 進入長期複習。
     *
     * 不把整個牌組一次倒進複習池 —— 剛打完一輪的五百條題間隔都只有一兩天，
     * 全放進去就是每天兩百多題，什麼上限都扛不住，間隔也就永遠長不起來。
     * 只留前三天的量在池子裏，其餘退回「待放」，由每日新題額度一批批放出。
     * r / l / e 全部留着，放出來時直接進複習隊列，不會再被當成生題揭一次答案。
     */
    enterReview(): void {
        this.st.mode = 'review'
        const today = dayIndex()
        const keep = newCap(dailyCap(this.order.length)) * 3
        let kept = 0
        for (const k of this.order) {
            const rec = this.st.recs[k]
            if (!rec) continue
            rec.c = 0
            if (kept < keep && rec.r > 0) {
                rec.q = 2
                if (rec.i <= 0) rec.i = this.p.grad
                rec.d = today + 1 + (kept % 3)
                kept++
            } else {
                rec.q = 0
                rec.a = 0
            }
        }
        // 今天練過幾條，就從今日的新題額度裏扣幾條：剛打完一整輪的不必再補一批，
        // 一題沒練就進來的照樣有題可做。
        const doneToday = this.order.filter(k => {
            const rec = this.st.recs[k]
            return rec && rec.r > 0 && rec.s === today
        }).length
        this.st.today.fresh = Math.max(this.st.today.fresh, doneToday)
        this.lastServed = null
        this.save()
    }

    /** 回到一輪制。兩個方向都保留全部記錄，所以這個開關是可逆的。 */
    backToSprint(): void {
        this.startNewRound()
    }

    /** 唯一會清空記錄的入口。 */
    reset(): void {
        const today = dayIndex()
        this.st = {
            v: 2, mode: 'sprint', counter: 0, newCursor: 0, lastDay: today,
            today: { day: today, done: 0, lapses: 0, fresh: 0 }, round: 1, recs: {},
        }
        for (const k of this.order) this.st.recs[k] = freshRec(today, this.p.ease0)
        this.extraSeen.clear()
        this.lastServed = null
        try {
            localStorage.removeItem(this.key)
        } catch {
            /* 存不了就算了，內存裏已經清了 */
        }
        this.save()
    }

    // ───────────────────────────── 統計 ─────────────────────────────

    stats(): Stats {
        const today = dayIndex()
        const cap = dailyCap(this.order.length)
        let seen = 0, mastered = 0, graduated = 0, ivlSum = 0, ivlN = 0, due = 0, pending = 0
        let nextDue: number | null = null
        for (const k of this.order) {
            const rec = this.st.recs[k]
            if (!rec) continue
            if (rec.r > 0) seen++
            if (rec.q === 0) pending++
            if (rec.q === 2) {
                graduated++
                ivlSum += rec.i
                ivlN++
                if (rec.i >= MASTERED_IVL) mastered++
                if (rec.d > today && (nextDue === null || rec.d < nextDue)) nextDue = rec.d
            }
            if (rec.q !== 0 && this.isDue(rec, today)) due++
        }
        const room = Math.max(0, cap - this.st.today.done)
        return {
            total: this.order.length,
            seen,
            mastered,
            graduated,
            pending,
            doneToday: this.st.today.done,
            lapsesToday: this.st.today.lapses,
            dueToday: Math.min(due, room),
            backlog: Math.max(0, due - room),
            avgIvl: ivlN ? ivlSum / ivlN : 0,
            nextDueInDays: nextDue === null ? null : nextDue - today,
        }
    }

    /** 最弱的 n 題，給統計面板用。 */
    weakest(n: number): Array<{ key: string; rec: Rec }> {
        const today = dayIndex()
        return this.order
            .map(k => ({ key: k, rec: this.st.recs[k] }))
            .filter(o => o.rec && o.rec.l > 0)
            .sort((x, y) => this.weakness(y.rec, today) - this.weakness(x.rec, today))
            .slice(0, n)
    }

    rec(k: string): Rec | undefined {
        return this.st.recs[k]
    }

    // ───────────────────────────── 存儲 ─────────────────────────────

    /** 答一題寫一次整個 Map 太貴，攢一下再寫。 */
    private markDirty(): void {
        this.dirty = true
        if (this.flushTimer) return
        this.flushTimer = setTimeout(() => {
            this.flushTimer = null
            this.save()
        }, 400)
    }

    save(): void {
        this.dirty = false
        try {
            localStorage.setItem(this.key, JSON.stringify(this.st))
        } catch {
            /* 無痕窗口、存儲被禁、配額滿：練習照常走，只是不留痕 */
        }
    }

    /** 組件卸載前調用，把攢着的寫出去。 */
    flush(): void {
        if (this.flushTimer) {
            clearTimeout(this.flushTimer)
            this.flushTimer = null
        }
        if (this.dirty) this.save()
    }
}
