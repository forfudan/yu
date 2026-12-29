<!--
  TrainBar.vue — 板頂那條狀態，連同它底下的進度線

  一輪制看「過關多少」，長期複習看「今日做完沒有」，兩種模式的進度不是一回事。
  左邊只放模式與主進度，右邊是分數一類的小字；其餘數字在板外的統計裏。
-->

<script setup lang="ts">
import { computed } from 'vue'
import type { Stats } from './srs'

const p = defineProps<{
    mode: 'sprint' | 'review'
    round: number
    stats: Stats
    cap: number
    score: number
    combo: number
    speed: { label: string; pts: number } | null
    extra: boolean
}>()

/** 今日能做到的題數上限，用來算進度 */
const target = computed(() => Math.max(1, p.stats.doneToday + p.stats.dueToday))

const percent = computed(() => {
    if (p.mode === 'sprint') {
        return p.stats.total ? (p.stats.graduated / p.stats.total) * 100 : 0
    }
    return p.stats.dueToday === 0 ? 100 : Math.min(100, (p.stats.doneToday / target.value) * 100)
})

const finished = computed(() => p.mode === 'review' && p.stats.dueToday === 0)
</script>

<template>
    <div class="tr-bar">
        <span class="tr-bar__mode">
            <template v-if="extra">加練</template>
            <template v-else-if="mode === 'review'">長期複習</template>
            <template v-else>第 {{ round }} 輪</template>
        </span>
        <span v-if="mode === 'sprint'">過關 <b>{{ stats.graduated }}</b> / {{ stats.total }}</span>
        <span v-else-if="finished">今日 <b>{{ stats.doneToday }}</b></span>
        <span v-else>今日 <b>{{ stats.doneToday }}</b> / {{ target }}</span>
        <span v-if="mode === 'review' && stats.backlog > 0" :title="`超出今日上限 ${cap} 題的部分，順延到之後幾天`">
            積壓 <b>{{ stats.backlog }}</b>
        </span>

        <span class="tr-bar__right">
            <span v-if="speed" class="tr-bar__speed">{{ speed.label }}</span>
            <span v-if="combo >= 5">連擊 <b>{{ combo }}</b></span>
            <span>分 <b>{{ score }}</b></span>
        </span>
    </div>

    <div class="tr-track" role="progressbar" :aria-label="mode === 'sprint' ? '本輪進度' : '今日進度'" aria-valuemin="0"
        aria-valuemax="100" :aria-valuenow="Math.round(percent)">
        <div class="tr-track__fill" :class="{ 'tr-track__fill--done': finished }" :style="{ width: percent + '%' }">
        </div>
    </div>
</template>
