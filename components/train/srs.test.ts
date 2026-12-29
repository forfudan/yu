/**
 * srs.test.ts — 調度器的回歸測試
 *
 * 直接跑：`node components/train/srs.test.ts`（Node 自帶類型擦除，不用編譯）。
 * 倉裏沒有測試框架，所以這支自己帶一個最小的斷言器，退出碼非 0 即為失敗。
 *
 * 這裏盯的是三個真出過事的地方：字頻序一切換記錄就錯位、兩個頁面共用一個
 * 存儲鍵、以及長期複習會不會走到沒題可出。
 */

import { Srs, dayIndex } from './srs.ts'
const store = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}
let NOW = Date.UTC(2027, 0, 1, 10, 0, 0)
;(Date as any).now = () => NOW
const addDays = (n: number) => { NOW += n * 86400000 }
let fails = 0
const ok = (c: boolean, m: string) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++ }

console.log('\n— 排序切換不應動到記錄 —')
store.clear()
const A = ['甲','乙','丙','丁','戊']
let s = new Srs('t_sort', 'zigen'); s.setDeck(A)
s.answer('丙', 'good'); s.answer('丙', 'good'); s.answer('丙', 'good')
s.flush()
const before = JSON.stringify(s.rec('丙'))
s = new Srs('t_sort', 'zigen'); s.setDeck(['戊','丁','丙','乙','甲'])   // 字頻序
ok(JSON.stringify(s.rec('丙')) === before, '字頻序重排後「丙」的記錄原樣還在')
ok(s.rec('甲')!.r === 0, '「甲」沒有繼承到別人的記錄')

console.log('\n— 兩個同名牌組不該互相覆蓋 —')
store.clear()
const d1 = new Srs('ling_char_chaifen_0_500', 'char'); d1.setDeck(['的','一','是'])
const d2 = new Srs('ling_char_chaifen-zhu_0_500', 'char'); d2.setDeck(['龘','靐','齉'])
d1.answer('的', 'good'); d1.flush()
ok(d2.rec('龘')!.r === 0, '另一個牌組不受影響')
ok(store.size === 2, `兩個獨立的存儲鍵（實得 ${store.size}）`)

console.log('\n— 從舊 advanced_schedule_* 遷移 —')
store.clear()
store.set('advanced_schedule_ling_zigen_grouped', JSON.stringify({
  items: [[0,{index:0,consecutiveCorrect:3,totalReviews:5,isCompleted:true,nextReviewAt:9e15,currentInterval:5,lastPracticedAt:40}],
          [1,{index:1,consecutiveCorrect:1,totalReviews:2,isCompleted:false,nextReviewAt:12,currentInterval:2,lastPracticedAt:10}],
          [2,{index:2,consecutiveCorrect:0,totalReviews:0,isCompleted:false,nextReviewAt:0,currentInterval:0,lastPracticedAt:0}]],
  currentLearningIndex: 2, practiceCounter: 44, totalGroups: 3 }))
const m = new Srs('ling_zigen_grouped', 'zigen'); m.setDeck(['甲','乙','丙'])
ok(m.migrateFrom('ling_zigen_grouped'), '遷移成功')
ok(m.rec('甲')!.q === 2 && m.rec('甲')!.r === 5, '已完成的題 → 複習隊列，次數保留')
ok(m.rec('乙')!.q === 1 && m.rec('乙')!.r === 2, '學到一半的題 → 學習隊列')
ok(m.rec('丙')!.q === 0 && m.rec('丙')!.r === 0, '沒碰過的題仍是生題')
ok(store.has('advanced_schedule_ling_zigen_grouped'), '舊鍵沒有被刪，可回滾')

console.log('\n— 條數對不上就不遷移，寧可從頭 —')
store.clear()
store.set('advanced_schedule_x', JSON.stringify({ items: [[0,{totalReviews:9,isCompleted:true}]], totalGroups: 1 }))
const m2 = new Srs('x', 'zigen'); m2.setDeck(['甲','乙','丙'])
ok(!m2.migrateFrom('x'), '條數不符，拒絕遷移')

console.log('\n— 長期複習沒有終點 —')
store.clear()
const r = new Srs('t_rev', 'char'); const deck = Array.from({length: 60}, (_, i) => 'c' + i)
r.setDeck(deck)
let g = 0; while (!r.isRoundComplete() && g++ < 9000) { const k = r.next(); if (!k) break; r.answer(k, 'good') }
ok(r.isRoundComplete(), '一輪制會結束')
r.enterReview()
ok(!r.isRoundComplete(), '進長期複習後 isRoundComplete 永遠為假')
ok(r.next() === null, '剛打完一輪，當天不再補題')
const r0 = new Srs('t_rev0', 'char'); r0.setDeck(deck); r0.enterReview()
ok(r0.next() !== null, '一題沒練就進長期複習，當天有題可做')
let emptyDays = 0
for (let d = 0; d < 400; d++) {
  addDays(1); r.setDeck(deck)
  let n = 0, g2 = 0
  while (g2++ < 500) { const k = r.next(); if (!k) break; r.answer(k, 'good'); n++ }
  if (n === 0) emptyDays++
}
const ex = r.nextExtra()
ok(ex !== null, '沒到期的日子也還有加練可做')
console.log(`  （400 天裏有 ${emptyDays} 天是空的，那些日子按「今日完成」處理）`)

console.log('\n— 存儲壞掉不應讓練習崩掉 —')
store.clear(); store.set('yu_srs_v2_t_bad', '{{{壞的')
const b = new Srs('t_bad', 'char'); b.setDeck(['甲'])
ok(b.next() === '甲', '壞存儲當成沒有，照常出題')
;(globalThis as any).localStorage = { getItem(){ throw new Error('blocked') }, setItem(){ throw new Error('blocked') }, removeItem(){ throw new Error('blocked') } }
const e = new Srs('t_eph', 'char'); e.setDeck(['甲','乙'])
ok(e.ephemeral, '存儲不可用時 ephemeral 為真')
e.answer('甲', 'good')
ok(e.rec('甲')!.r === 1, '無痕模式下仍在內存裏正常記分')

console.log(fails === 0 ? '\n全部通過' : `\n${fails} 條未通過`)
process.exit(fails === 0 ? 0 : 1)
