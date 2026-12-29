<!--
  TrainTools.vue — 板底那條操作

  都是動作，用文字按鈕；會丟數據的「清除進度」單獨靠右。
-->

<script setup lang="ts">
defineProps<{
    mode: 'sprint' | 'review'
    extra: boolean
    /** 字根練習才有的字頻序開關 */
    sortable?: boolean
    byFrequency?: boolean
}>()

const emit = defineEmits<{
    (e: 'sprint'): void
    (e: 'review'): void
    (e: 'stopExtra'): void
    (e: 'reset'): void
    (e: 'toggleSort'): void
}>()
</script>

<template>
    <div class="tr-foot">
        <button v-if="extra" type="button" class="tr-act" @click="emit('stopExtra')">結束加練</button>
        <button v-else-if="mode === 'sprint'" type="button" class="tr-act" title="按遺忘曲線排期，沒有終點"
            @click="emit('review')">進入長期複習</button>
        <button v-else type="button" class="tr-act" title="從頭按順序過一遍" @click="emit('sprint')">回到一輪制</button>

        <button v-if="sortable" type="button" class="tr-act" @click="emit('toggleSort')">
            {{ byFrequency ? '改按字典序' : '改按字頻序' }}
        </button>

        <button type="button" class="tr-act tr-act--danger tr-act--end" @click="emit('reset')">清除進度</button>
    </div>
</template>
