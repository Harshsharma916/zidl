import { theme, type ThemeConfig } from 'antd'
import { RADIUS, RADIUS_LG } from '@/utils/designTokens'
import { readSlice, writeSlice } from '@/utils/store'

export type ThemeMode = 'dark' | 'light'

// Defaults to light; only an explicit stored 'dark' opts into dark.
export function readThemeMode(): ThemeMode {
  return readSlice('theme', (raw) => (raw === 'dark' ? 'dark' : 'light'))
}

export function writeThemeMode(mode: ThemeMode): void {
  writeSlice('theme', mode)
}

// antd theme aligned with the Zidl design tokens (see styles/global.css),
// switched by mode so it matches the panel's CSS-variable surfaces in both themes.
export function getDevscribeTheme(mode: ThemeMode): ThemeConfig {
  const dark = mode === 'dark'
  return {
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      // Dark grey rather than a saturated accent. Zidl overlays somebody else's
      // product, so a primary that reads as "our brand colour" competes with
      // theirs; a neutral one reads as chrome. It drives every antd primary
      // button, focus ring and active state.
      colorPrimary: '#3a3a40',
      // The primary is a SURFACE colour — fine filling a button, wrong filling a
      // row. antd derives controlItemBgActive (the selected row in a select,
      // dropdown, menu, table, tree…) from colorPrimary, so a dark grey primary
      // turned every selected option into a heavy slab. Pinned to a neutral
      // highlight instead: selection is emphasis on a row, not a new surface.
      // Matches --control-bg / --control-hover in styles/global.css.
      controlItemBgActive: dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
      controlItemBgActiveHover: dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.09)',
      // Link buttons ("View more", "Open route") read as ink, not as an accent —
      // they sit inside body copy, so a coloured link pulls the eye off the text
      // it belongs to. Black on the light panel; its equivalent, white, on the
      // dark one, where black would simply vanish into the surface.
      colorLink: dark ? '#ffffff' : '#000000',
      colorLinkHover: dark ? '#c9c9cf' : '#404046',
      colorLinkActive: dark ? '#ffffff' : '#000000',
      colorBgContainer: dark ? '#25262b' : '#ffffff',
      colorBgElevated: dark ? '#2b2d33' : '#ffffff',
      // Rounded UI — driven by the central design tokens (see designTokens.ts):
      // a base radius for controls and a larger one for surfaces (modal, cards).
      borderRadius: RADIUS,
      borderRadiusLG: RADIUS_LG,
      fontFamily:
        "'Geist Variable', Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      fontSize: 13,
      // Popups (modal, selects, image preview) must clear the overlay layers,
      // which sit just under INT_MAX (see DevScribeOverlay.module.css). antd
      // derives nested popup z-indexes from this base, bumping upward.
      zIndexPopupBase: 2147480100,
    },
    components: {
      // The Segmented thumb otherwise uses antd's derived small radius, leaving
      // the selected pill under-rounded inside the 2px-padded track. Round it
      // concentrically with the track: RADIUS − trackPadding.
      Segmented: { borderRadiusSM: RADIUS - 2 },
    },
  }
}
