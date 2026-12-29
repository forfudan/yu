<!--
  TrainBoard.vue — 三個練習共用的那一塊板

  全頁只有這一個框。從上到下：狀態、進度線、走馬燈、題面（插槽）、音托、提示、操作。
  練習統計與提醒在板外，純文字。
  組件只負責題面怎麼畫、輸入怎麼比對，其餘都在這裏。
-->

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { TrainSession } from './useTrain'
import TrainBar from './TrainBar.vue'
import TrainDone from './TrainDone.vue'
import TrainTools from './TrainTools.vue'
import './trainTheme.css'

const p = defineProps<{
    s: TrainSession
    loading: boolean
    error?: string
    /** 題目的量詞，如「字根組」「單字」 */
    unit: string
    /** 按展示順序排好的全部題面，走馬燈從裏面取一段 */
    items: string[]
    /** 當前題在 items 裏的位置 */
    index: number
    /** 音托：字根與它的讀音註解 */
    tuo?: Array<{ font: string; pinyin: string }>
    weakest: Array<{ label: string; lapses: number }>
    sortable?: boolean
    byFrequency?: boolean
}>()

const emit = defineEmits<{
    (e: 'toggleSort'): void
    /** 進度剛清空，組件該清掉自己的輸入 */
    (e: 'cleared'): void
    /** 按完按鈕，焦點該回到輸入處 */
    (e: 'focus'): void
}>()

const SIDE = 5
const before = computed(() => p.items.slice(Math.max(0, p.index - SIDE), p.index))
const after = computed(() => p.items.slice(p.index + 1, p.index + 1 + SIDE))

const done = computed(() => {
    const ph = p.s.phase.value
    return ph === 'roundDone' || ph === 'dayDone' ? ph : null
})

function run(action: () => void) {
    action()
    emit('focus')
}

// ───────────────────────── 清除進度 ─────────────────────────

const confirming = ref(false)
const cancelEl = ref<HTMLButtonElement>()

function askReset() {
    confirming.value = true
    nextTick(() => cancelEl.value?.focus())
}

function cancelReset() {
    confirming.value = false
    emit('focus')
}

function doReset() {
    confirming.value = false
    p.s.reset()
    emit('cleared')
    emit('focus')
}

function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return
    if (confirming.value) {
        cancelReset()
    } else if (p.s.phase.value === 'drill' && !p.s.revealed.value) {
        p.s.reveal()
        e.preventDefault()
    }
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
    <div class="tr">
        <div class="tr-board">
            <div v-if="loading" class="tr-status">下載數據中……</div>
            <div v-else-if="error" class="tr-status tr-status--error">{{ error }}</div>

            <template v-else>
                <TrainBar :mode="s.mode.value" :round="s.round.value" :stats="s.stats.value" :cap="s.cap.value"
                    :score="s.score.value" :combo="s.combo.value" :speed="s.speed.value" :extra="s.extra.value" />

                <TrainDone v-if="done" :phase="done" :stats="s.stats.value" :score="s.score.value"
                    :best-combo="s.bestCombo.value" :unit="unit" @new-round="run(s.startNewRound)"
                    @review="run(s.enterReview)" @extra="run(s.startExtra)" @sprint="run(s.backToSprint)" />

                <template v-else>
                    <!-- 三欄網格：兩側等寬，當前題不論幾個字都在正中 -->
                    <div class="tr-reel zigen-font" aria-hidden="true">
                        <div class="tr-reel__side tr-reel__side--before">
                            <span v-for="(t, i) in before" :key="i">{{ t }}</span>
                        </div>
                        <div class="tr-reel__now">{{ items[index] }}</div>
                        <div class="tr-reel__side">
                            <span v-for="(t, i) in after" :key="i">{{ t }}</span>
                        </div>
                    </div>

                    <slot />

                    <div v-if="tuo?.length" class="tr-tuo">
                        <span v-for="(it, i) in tuo" :key="`${it.font}-${i}`" class="tr-tuo__item">
                            <span class="tr-tuo__zi zigen-font">{{ it.font }}</span>{{ it.pinyin }}
                        </span>
                    </div>

                    <div class="tr-hint">
                        <span v-if="s.wrongCount.value > 0" class="tr-hint__wrong">本題錯 {{ s.wrongCount.value }} 次</span>
                        <span v-if="s.revealed.value">照着打一遍就過</span>
                        <span v-else>打完自動判斷，按 Esc 看答案</span>
                    </div>

                    <TrainTools :mode="s.mode.value" :extra="s.extra.value" :sortable="sortable"
                        :by-frequency="byFrequency" @toggle-sort="run(() => emit('toggleSort'))"
                        @sprint="run(s.backToSprint)" @review="run(s.enterReview)" @stop-extra="s.stopExtra"
                        @reset="askReset" />
                </template>
            </template>
        </div>

        <template v-if="!loading && !error">
            <div v-if="s.ephemeral.value" class="tr-note">
                這個瀏覽器不讓網頁存數據（無痕窗口或關掉了站點數據），本次進度不會保存。
            </div>
            <div v-else-if="s.migrated.value" class="tr-note">已把舊版的練習記錄接過來了。</div>

            <div class="tr-sum">
                <div class="tr-sum__row">
                    <span>練過 <b>{{ s.stats.value.seen }}</b> / {{ s.stats.value.total }}</span>
                    <span>已掌握 <b>{{ s.stats.value.mastered }}</b></span>
                    <span v-if="s.mode.value === 'review' && s.stats.value.pending > 0"
                        title="還沒放進複習循環的題，每天放一批">待放 <b>{{ s.stats.value.pending }}</b></span>
                    <span v-if="s.stats.value.avgIvl >= 1">平均間隔 <b>{{ Math.round(s.stats.value.avgIvl) }}</b> 天</span>
                </div>
                <div v-if="weakest.length" class="tr-sum__row">
                    <span>最常打錯</span>
                    <span v-for="(w, i) in weakest" :key="i">
                        <span class="tr-sum__zi zigen-font">{{ w.label }}</span> {{ w.lapses }}
                    </span>
                </div>
            </div>
        </template>

        <div v-if="confirming" class="tr-dialog" @click="cancelReset">
            <div class="tr-dialog__box" role="alertdialog" aria-modal="true" aria-labelledby="tr-dialog-t" @click.stop>
                <div id="tr-dialog-t" class="tr-dialog__t">清除這一頁的練習進度？</div>
                <div class="tr-dialog__d">練習次數、錯題記錄、複習排期都會清掉，沒法恢復。</div>
                <div class="tr-dialog__row">
                    <button ref="cancelEl" type="button" class="tr-act" @click="cancelReset">取消</button>
                    <button type="button" class="tr-act tr-act--danger" @click="doReset">清除</button>
                </div>
            </div>
        </div>
    </div>
</template>
