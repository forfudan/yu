// https://vitepress.dev/guide/custom-theme
import { h } from 'vue'
import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme-without-fonts'
import { useMediumZoomProvider } from '../hooks'
import MemorialBanner from '@/shared/MemorialBanner.vue'
import './style.css'
import './fonts.css'
import './custom.css'
import './memorial.css'

export default {
  extends: DefaultTheme,

  // 悼念 朱邦復 先生。撤下來：刪掉這個 Layout 與 MemorialBanner 的 import。
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'home-hero-before': () => h(MemorialBanner),
    })
  },

  enhanceApp({ app, router, siteData }) {
    // 圖片放大
    useMediumZoomProvider(app, router)
  }
} satisfies Theme
