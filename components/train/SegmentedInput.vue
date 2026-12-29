<!--
    SegmentedInput.vue - 分段編碼輸入框

    將編碼按字母拆成一格一格輸入，
    - 每格一個字母，輸入後自動前進，退格自動回退。
    - 支援貼上整串編碼。
    - 透過 status 控制配色（idle / correct / wrong）。
    - 暴露 focus() 供父組件協調跨輸入框的焦點。

    參考：
    https://zigen-trainer.hch12907.dev/ (https://github.com/hch12907/zigen-trainer)
-->
<script setup lang="ts">
import { ref, computed } from "vue";

const p = withDefaults(defineProps<{
    /** 編碼長度（格子數） */
    length: number;
    /** 當前輸入值 */
    modelValue: string;
    /** 狀態：idle 預設、correct 正確、wrong 錯誤 */
    status?: 'idle' | 'correct' | 'wrong';
    /** 是否禁用 */
    disabled?: boolean;
    /** 大格子，整組只有一個輸入框時用 */
    large?: boolean;
    /** 揭示的答案，淡淡地寫在還沒填的格子裏 */
    hint?: string;
}>(), {
    status: 'idle',
    disabled: false,
    large: false,
    hint: '',
});

const emit = defineEmits<{
    (e: 'update:modelValue', value: string): void;
    /** 所有格子填滿時觸發 */
    (e: 'complete'): void;
    /** 在第一格按下退格且爲空時觸發（供父組件回退到上一個輸入框） */
    (e: 'prev'): void;
}>();

const cellRefs = ref<(HTMLInputElement | null)[]>([]);

// 將 modelValue 拆成字元陣列，補齊到 length
const chars = computed(() => {
    // modelValue 可能是 undefined：父組件換到一道字根更多的題時，inputs 陣列
    // 還沒補齊，第 n 格綁到的就是空檔。Array.from(undefined) 會直接拋，
    // 而且是在渲染中拋，整張卡片都畫不出來。
    const arr = Array.from(p.modelValue ?? '');
    while (arr.length < p.length) arr.push('');
    return arr.slice(0, p.length);
});

function setChars(arr: string[]) {
    const value = arr.join('').slice(0, p.length);
    emit('update:modelValue', value);
    if (value.length === p.length && arr.every(c => c !== '')) {
        emit('complete');
    }
}

function focusCell(i: number) {
    const el = cellRefs.value[i];
    if (el) {
        el.focus();
        el.select?.();
    }
}

/** 聚焦第一個空格，否則最後一格 */
function focus() {
    const arr = chars.value;
    let target = arr.findIndex(c => c === '');
    if (target === -1) target = p.length - 1;
    focusCell(target);
}

defineExpose({ focus });

function onInput(e: Event, i: number) {
    const el = e.target as HTMLInputElement;
    const raw = el.value;
    // 取最後一個輸入字元，只接受英文字母並轉小寫
    const ch = raw.slice(-1).toLowerCase();
    const arr = chars.value.slice();

    if (!/[a-z]/.test(ch)) {
        // 非法字元，還原顯示
        el.value = arr[i];
        return;
    }

    arr[i] = ch;
    setChars(arr);

    // 前進到下一格
    if (i < p.length - 1) {
        focusCell(i + 1);
    }
}

function onKeydown(e: KeyboardEvent, i: number) {
    const arr = chars.value.slice();
    if (e.key === 'Backspace') {
        e.preventDefault();
        if (arr[i]) {
            arr[i] = '';
            setChars(arr);
        } else if (i > 0) {
            arr[i - 1] = '';
            setChars(arr);
            focusCell(i - 1);
        } else {
            emit('prev');
        }
    } else if (e.key === 'ArrowLeft' && i > 0) {
        e.preventDefault();
        focusCell(i - 1);
    } else if (e.key === 'ArrowRight' && i < p.length - 1) {
        e.preventDefault();
        focusCell(i + 1);
    }
}

function onPaste(e: ClipboardEvent, i: number) {
    e.preventDefault();
    const text = (e.clipboardData?.getData('text') || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!text) return;
    const arr = chars.value.slice();
    let pos = i;
    for (const ch of text) {
        if (pos >= p.length) break;
        arr[pos] = ch;
        pos++;
    }
    setChars(arr);
    focusCell(Math.min(pos, p.length - 1));
}

</script>

<template>
    <div class="tr-cells" :class="[`tr-cells--${status}`, { 'tr-cells--lg': large }]">
        <input v-for="(ch, i) in chars" :key="i" ref="cellRefs" type="text" inputmode="text" class="tr-cell"
            autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" :value="ch"
            :placeholder="hint[i] ?? ''" :aria-label="`編碼第 ${i + 1} 碼`" :disabled="disabled"
            @input="onInput($event, i)" @keydown="onKeydown($event, i)" @paste="onPaste($event, i)" />
    </div>
</template>
