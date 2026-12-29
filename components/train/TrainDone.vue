<!--
  TrainDone.vue — 兩個結束頁，畫在同一塊板裏

  roundDone  一輪走完。給兩條出路：進長期複習，或者再來一輪。
  dayDone    長期複習今天做完了。長期複習沒有完成那一天，所以不叫「完成練習」。
-->

<script setup lang="ts">
import { computed } from 'vue'
import type { Stats } from './srs'

const p = defineProps<{
    phase: 'roundDone' | 'dayDone'
    stats: Stats
    score: number
    bestCombo: number
    unit: string
}>()

const emit = defineEmits<{
    (e: 'newRound'): void
    (e: 'review'): void
    (e: 'extra'): void
    (e: 'sprint'): void
}>()

const nextDue = computed(() => {
    const d = p.stats.nextDueInDays
    if (d === null) return null
    if (d <= 0) return '今天'
    if (d === 1) return '明天'
    return `${d} 天後`
})
</script>

<template>
    <div v-if="phase === 'roundDone'" class="tr-done">
        <div class="tr-done__title" role="heading" aria-level="2">這一輪走完了</div>
        <div class="tr-done__nums">
            <span><b>{{ stats.total }}</b> 個{{ unit }}</span>
            <span>分數 <b>{{ score }}</b></span>
            <span>最高連擊 <b>{{ bestCombo }}</b></span>
        </div>
        <div class="tr-done__text">
            <div>長期複習沒有終點，隔幾天回來接着練，錯得多的、久沒碰的排在前面。</div>
            <div>再來一輪是從頭按順序過一遍，錯題記錄會留着。</div>
        </div>
    </div>

    <div v-else class="tr-done">
        <div class="tr-done__title" role="heading" aria-level="2">今日複習做完了</div>
        <div class="tr-done__nums">
            <span>今日 <b>{{ stats.doneToday }}</b> 題</span>
            <span>答錯 <b>{{ stats.lapsesToday }}</b></span>
            <span v-if="nextDue">下一批 <b>{{ nextDue }}</b></span>
        </div>
        <div class="tr-done__text">
            <div v-if="stats.backlog > 0">還有 {{ stats.backlog }} 題超出今日上限，已順延，按加練可以先做掉。</div>
            <div v-else>想接着練就按加練，不會打亂排期。</div>
            <div v-if="stats.pending > 0">還有 {{ stats.pending }} 個{{ unit }}沒放進複習，每天會放一批。</div>
        </div>
    </div>

    <div class="tr-foot tr-foot--done">
        <template v-if="phase === 'roundDone'">
            <button type="button" class="tr-act tr-act--primary" @click="emit('review')">進入長期複習</button>
            <button type="button" class="tr-act" @click="emit('newRound')">再來一輪</button>
        </template>
        <template v-else>
            <button type="button" class="tr-act tr-act--primary" @click="emit('extra')">加練</button>
            <button type="button" class="tr-act" @click="emit('sprint')">回到一輪制</button>
        </template>
    </div>
</template>
