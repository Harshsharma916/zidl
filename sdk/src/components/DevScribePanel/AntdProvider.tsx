import type { ReactNode } from 'react'
import { StyleProvider } from '@ant-design/cssinjs'
import { ConfigProvider } from 'antd'
import { getDevscribeTheme, type ThemeMode } from './utils/theme'

// antd uses CSS-in-JS (injected into <head>) and portals popups to document.body
// by default — both break inside our shadow root. StyleProvider.container routes
// the generated styles into the shadow tree, and getPopupContainer keeps
// dropdowns/selects/modals mounted within the overlay so they inherit the theme.
export default function AntdProvider({
  shadowRoot,
  container,
  mode,
  children,
}: {
  shadowRoot: ShadowRoot
  container: HTMLElement
  mode: ThemeMode
  children: ReactNode
}) {
  return (
    <StyleProvider container={shadowRoot} hashPriority="high">
      <ConfigProvider theme={getDevscribeTheme(mode)} getPopupContainer={() => container}>
        {children}
      </ConfigProvider>
    </StyleProvider>
  )
}
